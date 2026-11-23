'use strict';

/**
 * sse-handler.js
 * MCP-over-SSE transport for the bridge server.
 *
 * Implements the standard MCP SSE protocol:
 *   GET  /sse        — opens SSE stream, returns endpoint event
 *   POST /messages   — JSON-RPC 2.0 requests, responses streamed via SSE
 *
 * JSON-RPC methods supported:
 *   initialize     — handshake
 *   tools/list     — returns all tools (MCP + Osaurus + builtin)
 *   tools/call     — executes a tool by name
 */

const crypto = require('crypto');

function createSessionId() {
  return crypto.randomUUID();
}

function sendSSE(res, event, data) {
  if (event) res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function sendJSONRPCResponse(res, id, result) {
  sendSSE(res, 'message', { jsonrpc: '2.0', id, result });
}

function sendJSONRPCError(res, id, code, message) {
  sendSSE(res, 'message', { jsonrpc: '2.0', id, error: { code, message } });
}

function toolToMCPFormat(tool) {
  return {
    name: tool.name,
    description: tool.description || '',
    inputSchema: tool.inputSchema || { type: 'object', properties: {} },
  };
}

function toolResultToMCPFormat(result) {
  // result from callTool is { content: [{ type: 'text', text: '...' }], isError }
  if (result.isError) {
    return {
      content: result.content || [{ type: 'text', text: 'Tool call failed' }],
      isError: true,
    };
  }
  return {
    content: result.content || [{ type: 'text', text: JSON.stringify(result) }],
  };
}

/**
 * Create the SSE + messages route handlers.
 * @param {object} manager — McpManager instance (has getTools() and callTool())
 */
function createSSEHandler(manager, log = () => {}) {
  const sessions = new Map();
  let streamNumber = 0;

  /**
   * GET /sse — opens SSE connection, sends endpoint event with session-scoped messages URL.
   */
  function handleSSE(req, res) {
    const sessionId = createSessionId();
    const stream = ++streamNumber;
    const openedAt = Date.now();

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    // Relative endpoint. Clients resolve it against the URL they already used
    // (the Tailscale Serve URL). Do not reflect Host or X-Forwarded-* here.
    res.write(`event: endpoint\ndata: /messages?sessionId=${sessionId}\n\n`);

    sessions.set(sessionId, res);
    log(`MCP SSE stream ${stream} opened on ${req.path === '/mcp' ? '/mcp' : '/sse'}`);

    // Send data before short client or proxy idle timeouts can close the stream.
    const pingInterval = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch (_) {
        clearInterval(pingInterval);
      }
    }, 5_000);
    if (typeof pingInterval.unref === 'function') pingInterval.unref();

    res.once('close', () => {
      clearInterval(pingInterval);
      sessions.delete(sessionId);
      log(`MCP SSE stream ${stream} closed after ${Date.now() - openedAt} ms`);
    });
  }

  /**
   * POST /messages — handles JSON-RPC requests.
   * Expects query param ?sessionId=... matching an active SSE session.
   */
  async function handleMessages(req, res) {
    const sessionId = req.query?.sessionId;
    if (!sessionId) {
      return res.status(400).json({ error: 'Missing sessionId query parameter' });
    }

    const stream = sessions.get(sessionId);
    if (!stream) {
      return res.status(404).json({ error: 'Session not found or expired' });
    }

    const body = req.body;
    if (!body || typeof body !== 'object') {
      sendJSONRPCError(stream, null, -32600, 'Invalid Request');
      return res.status(202).end();
    }

    const { method, params, id } = body;

    try {
      if (method === 'initialize') {
        sendJSONRPCResponse(stream, id, {
          protocolVersion: '2024-11-05',
          capabilities: { tools: {} },
          serverInfo: {
            name: 'olla-mcp-bridge',
            version: '1.0.0',
          },
        });
      } else if (method === 'ping') {
        sendJSONRPCResponse(stream, id, {});
      } else if (method === 'tools/list') {
        const tools = await manager.getTools();
        sendJSONRPCResponse(stream, id, {
          tools: tools.map(toolToMCPFormat),
        });
      } else if (method === 'tools/call') {
        const toolName = params?.name;
        const toolArgs = params?.arguments || {};

        if (!toolName) {
          sendJSONRPCError(stream, id, -32602, 'Missing tool name');
          return res.status(202).end();
        }

        const result = await manager.callTool(toolName, toolArgs);
        sendJSONRPCResponse(stream, id, toolResultToMCPFormat(result));
      } else if (method === 'notifications/initialized') {
        // Client confirms initialization — no response needed per spec
        // Just acknowledge with HTTP 202
        res.status(202).json({});
      } else {
        sendJSONRPCError(stream, id, -32601, `Method not found: ${method}`);
      }
    } catch (err) {
      sendJSONRPCError(stream, id, -32603, err.message);
    }

    // Always close the HTTP response for /messages — responses go via SSE
    if (!res.headersSent) {
      res.status(202).json({});
    }
  }

  return { handleSSE, handleMessages };
}

module.exports = { createSSEHandler };
