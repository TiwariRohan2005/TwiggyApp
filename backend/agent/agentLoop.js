import Order from '../models/Order.js';
import {
  createGeminiClient,
  getGeminiModel,
  MAX_HISTORY_MESSAGES,
  MAX_TOOL_ROUNDS,
} from './geminiConfig.js';
import {
  connectAgentMcpClient,
  mcpToolsToGeminiDeclarations,
  parseMcpToolOutput,
} from './mcpClient.js';
import { buildSystemInstruction } from './systemPrompt.js';
import {
  authorizePlaceOrder,
  clearPendingConfirmation,
  processConsentTurn,
  sanitizePreviewForModel,
} from './confirmationState.js';

function buildHistoryContents(messages = []) {
  const recent = messages.slice(-MAX_HISTORY_MESSAGES);
  return recent.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.text || '' }],
  }));
}

async function getRecentOrderSummary(userId) {
  const orders = await Order.find({ userId })
    .sort({ createdAt: -1 })
    .limit(3)
    .lean();

  return orders.map((o) => {
    const names = (o.items || []).map((i) => i.name).slice(0, 3).join(', ');
    return `${o.restaurantId}: ${names} (₹${o.total})`;
  });
}

function summarizeArgs(args = {}) {
  const copy = { ...args };
  delete copy.highValueConfirmationId;
  return copy;
}

/**
 * Runs one conversational turn of the Twiggy Genie agent.
 * Uses real Gemini streaming (`generateContentStream`) and executes all tools
 * strictly through the official MCP client against /mcp.
 *
 * `geminiClient` and `mcpFactory` can be injected for deterministic tests.
 */
export async function runGenieTurn({
  user,
  bearerToken,
  message,
  conversation,
  emitEvent = () => {},
  geminiClient = null,
  mcpFactory = null,
  abortSignal = null,
  maxToolRounds = MAX_TOOL_ROUNDS,
}) {
  const startTime = Date.now();
  const metrics = {
    conversationId: conversation.conversationId,
    toolCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    latencyMs: 0,
    errorStatus: null,
  };

  // Increment turn index and persist the incoming user message
  conversation.turnCount += 1;
  conversation.messages.push({
    role: 'user',
    text: message,
    toolCalls: [],
    createdAt: new Date(),
  });

  // Advance deterministic consent state machine before calling Gemini
  const consentTurn = processConsentTurn(conversation, message);
  if (consentTurn.status === 'CANCELLED') {
    emitEvent('confirmation_required', {
      state: 'IDLE',
      message: 'Pending order confirmation was cancelled.',
    });
  } else if (consentTurn.status === 'FIRST_CONSENT_RECORDED') {
    emitEvent('confirmation_required', {
      state: 'AWAITING_HIGH_VALUE_CONFIRMATION',
      message: 'First confirmation recorded. Orders above ₹2000 require one more explicit confirmation.',
    });
  }

  let mcpConn = null;
  let assistantText = '';
  const sanitizedToolTrace = [];

  try {
    const ai = geminiClient || createGeminiClient();
    const model = getGeminiModel();

    mcpConn = mcpFactory
      ? await mcpFactory(bearerToken)
      : await connectAgentMcpClient(bearerToken);

    const { tools: mcpTools } = await mcpConn.client.listTools();
    const functionDeclarations = mcpToolsToGeminiDeclarations(mcpTools);

    const recentOrdersSummary = await getRecentOrderSummary(user._id);
    const systemInstruction = buildSystemInstruction(user, recentOrdersSummary);

    const contents = buildHistoryContents(conversation.messages);

    for (let round = 0; round < maxToolRounds; round += 1) {
      if (abortSignal?.aborted) {
        break;
      }

      // Bounded retry only for transient Gemini 429/503 errors before stream reading starts.
      // Never replays completed cart mutations or order placements.
      let stream;
      for (let attempt = 0; attempt <= 2; attempt += 1) {
        try {
          stream = await ai.models.generateContentStream({
            model,
            contents,
            config: {
              systemInstruction,
              tools: [{ functionDeclarations }],
            },
          });
          break;
        } catch (err) {
          const transient = err?.status === 503 || err?.status === 429;
          if (!transient || attempt === 2 || abortSignal?.aborted) {
            throw err;
          }
          await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
        }
      }

      const collectedFunctionCalls = [];
      let roundModelParts = [];
      let lastUsage = null;

      for await (const chunk of stream) {
        if (abortSignal?.aborted) break;

        if (chunk.usageMetadata) {
          lastUsage = chunk.usageMetadata;
        }

        const candidate = chunk.candidates?.[0];
        const parts = candidate?.content?.parts || [];
        for (const part of parts) {
          if (part.text) {
            assistantText += part.text;
            emitEvent('text_delta', { text: part.text });
          }
          if (part.functionCall) {
            collectedFunctionCalls.push(part.functionCall);
          }
          roundModelParts.push(part);
        }
      }

      if (lastUsage) {
        metrics.inputTokens += lastUsage.promptTokenCount || 0;
        metrics.outputTokens += lastUsage.candidatesTokenCount || 0;
      }

      // If Gemini finished without requesting any tools, we are done
      if (collectedFunctionCalls.length === 0) {
        break;
      }

      // Preserve exact model turn parts (including any functionCall metadata/thought signatures)
      contents.push({
        role: 'model',
        parts: roundModelParts,
      });

      const responseParts = [];
      for (const call of collectedFunctionCalls) {
        const toolName = call.name;
        const toolArgs = call.args || {};

        metrics.toolCalls += 1;
        emitEvent('tool_start', { name: toolName, args: summarizeArgs(toolArgs) });

        let modelPayload;
        let isError = false;

        // Deterministic gate: never allow unauthorized place_order even if Gemini calls it
        if (toolName === 'place_order') {
          const authz = authorizePlaceOrder(conversation);
          if (!authz.allowed) {
            isError = true;
            modelPayload = {
              error: 'CONFIRMATION_REQUIRED',
              message: authz.reason,
            };
          } else {
            // Inject server-stored confirmation credentials (never trust model-supplied ones)
            const mcpRes = await mcpConn.client.callTool({
              name: 'place_order',
              arguments: authz.credentials,
            });
            modelPayload = parseMcpToolOutput(mcpRes);
            isError = Boolean(mcpRes.isError);

            if (!isError && modelPayload?.order) {
              clearPendingConfirmation(conversation);
              conversation.confirmationState = 'ORDER_PLACED';
              emitEvent('order_placed', { order: modelPayload.order });
              emitEvent('cart_updated', {
                cart: { items: [], total: 0, restaurantId: null },
              });
            }
          }
        } else {
          const mcpRes = await mcpConn.client.callTool({
            name: toolName,
            arguments: toolArgs,
          });
          modelPayload = parseMcpToolOutput(mcpRes);
          isError = Boolean(mcpRes.isError);

          if (!isError && toolName === 'add_to_cart' && modelPayload?.cart) {
            clearPendingConfirmation(conversation);
            emitEvent('cart_updated', { cart: modelPayload.cart });
          }

          if (!isError && toolName === 'preview_order' && modelPayload?.confirmationId) {
            conversation.pendingConfirmation = {
              confirmationId: modelPayload.confirmationId,
              highValueConfirmationId: modelPayload.highValueConfirmationId || null,
              requiresSecondConfirmation: Boolean(modelPayload.requiresSecondConfirmation),
              total: modelPayload.total,
              restaurantId: modelPayload.restaurantId,
              restaurantName: modelPayload.restaurantName,
              deliveryAddress: modelPayload.deliveryAddress,
              expiresAt: new Date(modelPayload.expiresAt),
              previewTurnIndex: conversation.turnCount,
              firstConsentTurnIndex: null,
              consentCount: 0,
            };
            conversation.confirmationState = modelPayload.requiresSecondConfirmation
              ? 'AWAITING_HIGH_VALUE_CONFIRMATION'
              : 'AWAITING_CONFIRMATION';

            const safePreview = sanitizePreviewForModel(modelPayload);
            emitEvent('order_preview', safePreview);
            emitEvent('confirmation_required', {
              state: conversation.confirmationState,
              requiresSecondConfirmation: Boolean(modelPayload.requiresSecondConfirmation),
              total: modelPayload.total,
              expiresAt: modelPayload.expiresAt,
            });
            // Strip highValueConfirmationId before passing back to Gemini
            modelPayload = safePreview;
          }
        }

        sanitizedToolTrace.push({
          name: toolName,
          args: summarizeArgs(toolArgs),
          isError,
        });

        emitEvent('tool_result', {
          name: toolName,
          isError,
          summary: isError ? modelPayload : { ok: true },
        });

        responseParts.push({
          functionResponse: {
            name: toolName,
            response: modelPayload,
          },
        });
      }

      contents.push({
        role: 'user',
        parts: responseParts,
      });

      if (round === maxToolRounds - 1) {
        const limitMsg =
          '\n(Reached maximum tool-call limit for this request. Please clarify or continue in your next message.)';
        assistantText += limitMsg;
        emitEvent('text_delta', { text: limitMsg });
      }
    }

    if (!assistantText.trim()) {
      assistantText = 'I processed your request. How else can I help?';
      emitEvent('text_delta', { text: assistantText });
    }

    conversation.messages.push({
      role: 'assistant',
      text: assistantText,
      toolCalls: sanitizedToolTrace,
      createdAt: new Date(),
    });

    await conversation.save();
  } catch (error) {
    metrics.errorStatus = error?.status || 'AGENT_ERROR';
    const safeMsg =
      error?.status === 429
        ? 'Gemini API rate limit reached. Please wait a moment and try again.'
        : 'I ran into an issue while handling your request. Please try again.';

    emitEvent('error', {
      code: metrics.errorStatus,
      message: safeMsg,
    });

    if (!assistantText.trim()) {
      assistantText = safeMsg;
    }

    conversation.messages.push({
      role: 'assistant',
      text: assistantText,
      toolCalls: sanitizedToolTrace,
      createdAt: new Date(),
    });
    await conversation.save().catch(() => {});
  } finally {
    if (mcpConn) {
      await mcpConn.close().catch(() => {});
    }
    metrics.latencyMs = Date.now() - startTime;
    emitEvent('done', {
      conversationId: conversation.conversationId,
      confirmationState: conversation.confirmationState,
      metrics,
    });
  }

  return {
    text: assistantText,
    confirmationState: conversation.confirmationState,
    toolCalls: sanitizedToolTrace,
    metrics,
  };
}
