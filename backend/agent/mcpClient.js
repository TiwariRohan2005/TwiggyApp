import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

function getMcpEndpointUrl() {
  const port = process.env.PORT || 5000;
  return process.env.MCP_URL?.trim() || `http://localhost:${port}/mcp`;
}

/**
 * Connects to the existing authenticated /mcp endpoint using the official MCP SDK.
 * Always forwards the caller's Bearer JWT so the MCP server enforces user identity.
 */
export async function connectAgentMcpClient(bearerToken) {
  const mcpUrl = getMcpEndpointUrl();
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${bearerToken}`,
      },
    },
  });

  const client = new Client({
    name: 'twiggy-genie-agent',
    version: '1.0.0',
  });

  await client.connect(transport);
  return {
    client,
    transport,
    async close() {
      await client.close().catch(() => {});
      await transport.close().catch(() => {});
    },
  };
}

/**
 * Converts MCP tool definitions (JSON Schema) into Gemini function declarations.
 */
export function mcpToolsToGeminiDeclarations(mcpTools = []) {
  return mcpTools.map((tool) => {
    const schema = tool.inputSchema
      ? JSON.parse(JSON.stringify(tool.inputSchema))
      : { type: 'object', properties: {} };

    // Remove $schema key if present to keep Gemini JSON schema clean
    delete schema.$schema;

    return {
      name: tool.name,
      description: tool.description || tool.name,
      parametersJsonSchema: schema,
    };
  });
}

export function parseMcpToolOutput(result) {
  if (result?.structuredContent && !result.isError) {
    return result.structuredContent;
  }
  const text = result?.content?.[0]?.text || '';
  try {
    return JSON.parse(text);
  } catch {
    return { text };
  }
}
