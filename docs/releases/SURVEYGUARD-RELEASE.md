# 2.0.6-surveyguard.1

Activated on the Mac Studio on November 5, 2026 at 9:09 p.m. Central. The private bridge listens on `127.0.0.1:3100`.

The generic Chrome click tool declines clicks on the Swagbucks survey page. Advancing requires a separate explicit Continue message through the guarded chat path. A short reply can start with “OK” when it follows the bridge’s question and still matches a unique choice on the current page.

All 33 tests passed. The test suite verified that generic Continue was declined before dispatch. A live probe with a nonexistent control hit the same guard. The private routes and access checks passed. A new live click was not part of verification.

## Rollback

Confirm that the listener on `127.0.0.1:3100` runs from this release directory. Send it SIGTERM and wait for the port to clear. Start `ollamachat-mcp-bridge-2.0.6-selectionreply.1` with `~/.local/node/bin/node server.js` from that release's directory. Verify the listener and private tool catalog.
