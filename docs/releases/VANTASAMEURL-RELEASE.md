# 2.0.6-vantasameurl.1

Activated on the Mac Studio on November 5, 2026 at 6:55 p.m. Central. The bridge listens on `127.0.0.1:3100`.

An authenticated legacy SSE probe can open a stream at the existing `/mcp` URL. The probe must explicitly accept SSE and must not carry modern session or resume headers. Streamable HTTP POST and the separate `/sse` endpoint remain available.

All 31 tests passed. A live SSE stream at `/mcp` completed initialization, tool discovery, ping, and a fresh Chrome inspection. Stream cleanup, access denials, and existing routing were verified. Vanta's saved transport still needs verification on the phone.

## Rollback

Confirm that the process listening on `127.0.0.1:3100` runs from this release directory. Send it SIGTERM and wait for port 3100 to clear. Start `ollamachat-mcp-bridge-2.0.6-vantasse.1` with `~/.local/node/bin/node server.js` from that release's directory. Verify the listener and private tool catalog.
