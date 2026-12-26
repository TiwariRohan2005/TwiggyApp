import crypto from 'node:crypto';
import express from 'express';
import Conversation from '../models/Conversation.js';
import { requireAuth } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import { runGenieTurn } from '../agent/agentLoop.js';

const router = express.Router();
const MAX_MESSAGE_LENGTH = 1000;
const chatLimiter = createRateLimiter({
  windowMs: 60_000,
  max: 30,
  message: 'Too many Genie chat messages. Please slow down.',
});

router.use(requireAuth);

function sanitizeConversation(conv) {
  const pending = conv.pendingConfirmation
    ? {
        total: conv.pendingConfirmation.total,
        restaurantId: conv.pendingConfirmation.restaurantId,
        restaurantName: conv.pendingConfirmation.restaurantName,
        deliveryAddress: conv.pendingConfirmation.deliveryAddress,
        requiresSecondConfirmation: conv.pendingConfirmation.requiresSecondConfirmation,
        expiresAt: conv.pendingConfirmation.expiresAt,
        consentCount: conv.pendingConfirmation.consentCount,
      }
    : null;

  return {
    conversationId: conv.conversationId,
    confirmationState: conv.confirmationState,
    pendingConfirmation: pending,
    messages: conv.messages,
    createdAt: conv.createdAt,
    updatedAt: conv.updatedAt,
  };
}

function sendSseEvent(res, event, data) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

// POST /api/genie/chat (SSE streaming)
router.post('/chat', chatLimiter, async (req, res, next) => {
  try {
    const { message, conversationId } = req.body || {};

    if (!message || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ message: 'A non-empty message string is required' });
    }
    if (message.length > MAX_MESSAGE_LENGTH) {
      return res.status(400).json({
        message: `Message cannot exceed ${MAX_MESSAGE_LENGTH} characters`,
      });
    }

    const authHeader = req.headers.authorization || '';
    const bearerToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : '';

    let conversation;
    if (conversationId) {
      conversation = await Conversation.findOne({ conversationId });
      if (!conversation) {
        return res.status(404).json({ message: 'Conversation not found' });
      }
      if (conversation.userId.toString() !== req.user._id.toString()) {
        return res.status(403).json({ message: 'You do not have access to this conversation' });
      }
    } else {
      conversation = await Conversation.create({
        userId: req.user._id,
        conversationId: `CNV-${crypto.randomUUID()}`,
        messages: [],
        confirmationState: 'IDLE',
        pendingConfirmation: null,
        turnCount: 0,
      });
    }

    // Set SSE headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const abortController = new AbortController();
    req.on('close', () => {
      abortController.abort();
    });

    sendSseEvent(res, 'conversation', {
      conversationId: conversation.conversationId,
      confirmationState: conversation.confirmationState,
    });

    await runGenieTurn({
      user: req.user,
      bearerToken,
      message: message.trim(),
      conversation,
      abortSignal: abortController.signal,
      emitEvent: (event, data) => sendSseEvent(res, event, data),
    });

    if (!res.writableEnded) {
      res.end();
    }
  } catch (error) {
    if (!res.headersSent) {
      return next(error);
    }
    sendSseEvent(res, 'error', { code: 'STREAM_ERROR', message: 'Stream terminated unexpectedly' });
    res.end();
  }
});

// GET /api/genie/conversations
router.get('/conversations', async (req, res, next) => {
  try {
    const convs = await Conversation.find({ userId: req.user._id })
      .sort({ updatedAt: -1 })
      .limit(50)
      .select('conversationId confirmationState messages createdAt updatedAt')
      .lean();

    const items = convs.map((c) => ({
      conversationId: c.conversationId,
      confirmationState: c.confirmationState,
      messageCount: (c.messages || []).length,
      lastMessage: (c.messages || []).at(-1)?.text?.slice(0, 100) || '',
      createdAt: c.createdAt,
      updatedAt: c.updatedAt,
    }));

    res.status(200).json({ conversations: items });
  } catch (error) {
    next(error);
  }
});

// GET /api/genie/conversations/:conversationId
router.get('/conversations/:conversationId', async (req, res, next) => {
  try {
    const conv = await Conversation.findOne({
      conversationId: req.params.conversationId,
    });
    if (!conv) {
      return res.status(404).json({ message: 'Conversation not found' });
    }
    if (conv.userId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'You do not have access to this conversation' });
    }
    res.status(200).json({ conversation: sanitizeConversation(conv) });
  } catch (error) {
    next(error);
  }
});

// DELETE /api/genie/conversations/:conversationId
router.delete('/conversations/:conversationId', async (req, res, next) => {
  try {
    const conv = await Conversation.findOne({
      conversationId: req.params.conversationId,
    });
    if (!conv) {
      return res.status(404).json({ message: 'Conversation not found' });
    }
    if (conv.userId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ message: 'You do not have access to this conversation' });
    }
    await conv.deleteOne();
    res.status(200).json({ deleted: true, conversationId: conv.conversationId });
  } catch (error) {
    next(error);
  }
});

export default router;
