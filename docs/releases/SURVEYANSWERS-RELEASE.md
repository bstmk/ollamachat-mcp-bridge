# 2.0.6-surveyanswers.1

Activated on the Mac Studio on November 5, 2026 at 9:02 p.m. Central. The private bridge listens on `127.0.0.1:3100`.

A short reply to the bridge’s survey question uses the direct selector when it uniquely matches an offered choice. Chrome verifies that the question and choices are still the same immediately before selection. Ambiguous replies ask for the full label. Identical retries share the result, and Continue remains a separate step.

All 32 tests passed. The fixture covered unique, ambiguous, repeated, and stale replies. The live bridge read the question and refused a synthetic stale reply without clicking. A live selection from the phone remains unverified.

## Rollback

Confirm that the listener on `127.0.0.1:3100` runs from this release directory. Send it SIGTERM and wait for the port to clear. Start `ollamachat-mcp-bridge-2.0.6-surveyfollowup.1` with `~/.local/node/bin/node server.js` from that release's directory. Verify the listener and private tool catalog.
