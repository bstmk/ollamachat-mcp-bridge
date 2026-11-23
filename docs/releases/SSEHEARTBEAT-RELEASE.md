# 2.0.6-sseheartbeat.1

Activated on the Mac Studio on November 5, 2026 at 8:19 p.m. Central. The private bridge listens on `127.0.0.1:3100`.

SSE sends a keepalive comment every five seconds. Several Vanta connections had closed before the previous 30-second interval elapsed. The client-side cause remains unverified.

All 32 tests passed. A live authenticated SSE connection inspected Chrome, received seven heartbeats, and accepted a request after 34.7 seconds. Tool discovery, access denials, and private routing were verified. The phone app still needs a live test.

## Rollback

Confirm that the listener on `127.0.0.1:3100` runs from this release directory. Send it SIGTERM and wait for the port to clear. Start `ollamachat-mcp-bridge-2.0.6-directchoice.1` with `~/.local/node/bin/node server.js` from that release's directory. Verify the listener and private tool catalog.
