# 2.0.6-vantasse.1

Activated on the Mac Studio on November 5, 2026 at 6:35 p.m. Central. The bridge listens on `127.0.0.1:3100`.

The SSE endpoint keeps a session for the lifetime of its connection and removes it when the stream closes. It answers MCP ping requests and acknowledges malformed messages after returning the corresponding JSON-RPC error over the stream. The existing Streamable HTTP endpoint remains available.

All 30 tests passed, including a simulated six-minute SSE session. The live bridge completed initialization, discovery, ping, and a fresh Chrome inspection on one SSE stream. Session cleanup, private access checks, and existing routing were verified. Vanta's handling of the SSE connection still needs a phone-app test.

## Rollback

Confirm that the process listening on `127.0.0.1:3100` runs from this release directory. Send it SIGTERM and wait for port 3100 to clear. Start `ollamachat-mcp-bridge-2.0.6-chromescreen.1` with `~/.local/node/bin/node server.js` from that release's directory. Verify the listener and private tool catalog.
