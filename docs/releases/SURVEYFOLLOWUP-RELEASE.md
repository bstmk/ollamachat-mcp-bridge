# 2.0.6-surveyfollowup.1

Activated on the Mac Studio on November 5, 2026 at 8:56 p.m. Central. The private bridge listens on `127.0.0.1:3100`.

Swagbucks question requests in Qwen chat return the current visible question and available radio choices, then ask which option the user wants. After an explicit Continue click, the bridge reads the page again and presents the next question when it can verify that it changed.

All 32 tests passed. The exact reported prompt returned the question, eight choices, and a follow-up on the live bridge. The post-click flow passed a fixture test. A new live submission was not part of verification. The existing tool catalog, access denials, and private routes passed.

## Rollback

Confirm that the listener on `127.0.0.1:3100` runs from this release directory. Send it SIGTERM and wait for the port to clear. Start `ollamachat-mcp-bridge-2.0.6-scrollcontinue.1` with `~/.local/node/bin/node server.js` from that release's directory. Verify the listener and private tool catalog.
