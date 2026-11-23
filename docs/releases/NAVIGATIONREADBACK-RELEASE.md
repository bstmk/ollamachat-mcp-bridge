# 2.0.6-navigationreadback.1

Activated on the Mac Studio on November 5, 2026 at 7:13 p.m. Central. The bridge listens on `127.0.0.1:3100`.

If the initial fresh read after an unconfirmed Next, Continue, Begin, or Start click is inconclusive, the bridge waits 750 ms and checks the same Chrome window once more. The tool sends one click.

All 31 tests passed. The regression fixture reproduced a delayed change from Data Privacy to Surveys | Swagbucks after one Continue click. A live SSE inspection verified the existing Swagbucks survey page. The bridge logged a separate later Vanta turn whose tool requests did not reach the Mac.

## Rollback

Confirm that the process listening on `127.0.0.1:3100` runs from this release directory. Send it SIGTERM and wait for port 3100 to clear. Start `ollamachat-mcp-bridge-2.0.6-surveyredirect.1` with `~/.local/node/bin/node server.js` from that release's directory. Verify the listener and private tool catalog.
