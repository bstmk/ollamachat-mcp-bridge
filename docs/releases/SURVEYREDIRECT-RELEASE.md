# 2.0.6-surveyredirect.1

Activated on the Mac Studio on November 5, 2026 at 7:07 p.m. Central. The bridge listens on `127.0.0.1:3100`.

After an unconfirmed AttaPoll survey-card click, the private Chrome click tool waits five seconds before the single readback of the same window. The observed Prodege redirect took about 4.4 seconds to finish loading. The tool sends one click.

All 31 tests passed. The delayed-navigation regression test returned the new page title after one simulated click. A live read over SSE verified that the existing Prodege Data Privacy page was active. A new live click was not part of this check.

## Rollback

Confirm that the process listening on `127.0.0.1:3100` runs from this release directory. Send it SIGTERM and wait for port 3100 to clear. Start `ollamachat-mcp-bridge-2.0.6-vantasameurl.1` with `~/.local/node/bin/node server.js` from that release's directory. Verify the listener and private tool catalog.
