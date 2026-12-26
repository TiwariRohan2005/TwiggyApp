import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerTwiggyTools } from './tools.js';

/**
 * Creates a fresh MCP server instance bound strictly to one authenticated user.
 * This prevents identity leakage across concurrent requests.
 */
export function createMcpServer(user) {
  const server = new McpServer({
    name: 'twiggy-genie-mcp',
    version: '1.0.0',
  });

  registerTwiggyTools(server, user);
  return server;
}
