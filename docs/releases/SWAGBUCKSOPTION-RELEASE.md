# 2.0.6-swagbucksoption.1

Activated on the Mac Studio on November 5, 2026 at 7:17 p.m. Central. The bridge listens on `127.0.0.1:3100`.

The exact-label radio selector supports the verified Swagbucks survey host in addition to Qualtrics. It requires a visible label, one enabled native radio, and a checked-state readback. SSE diagnostics record when streams open and close and how long they stayed open.

All 31 tests passed. The live SSE smoke test inspected the Swagbucks survey and checked a nonexistent option, which left the page as it was. Stream lifecycle logging, existing tool schemas, access denials, and private routing were verified. A live selection from Vanta still needs verification.

## Rollback

Confirm that the process listening on `127.0.0.1:3100` runs from this release directory. Send it SIGTERM and wait for port 3100 to clear. Start `ollamachat-mcp-bridge-2.0.6-navigationreadback.1` with `~/.local/node/bin/node server.js` from that release's directory. Verify the listener and private tool catalog.
