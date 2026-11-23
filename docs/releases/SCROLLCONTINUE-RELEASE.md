# 2.0.6-scrollcontinue.1

Activated on the Mac Studio on November 5, 2026 at 8:45 p.m. Central. The private bridge listens on `127.0.0.1:3100`.

The existing guarded Swagbucks Continue action accepts explicit scroll-and-click phrasing and the observed “Confinue” typo. A request to find the button remains separate from an instruction to click it.

All 32 tests passed. Simulated off-screen clicks and duplicate requests were verified. A live read-only chat confirmed Continue was enabled. A live submission was not part of verification. The existing private routes and access checks passed.

## Rollback

Confirm that the listener on `127.0.0.1:3100` runs from this release directory. Send it SIGTERM and wait for the port to clear. Start `ollamachat-mcp-bridge-2.0.6-directcontinue.1` with `~/.local/node/bin/node server.js` from that release's directory. Verify the listener and private tool catalog.
