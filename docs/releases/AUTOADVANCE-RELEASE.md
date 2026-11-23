# 2.0.6-autoadvance.1

Activated on the Mac Studio at 2026-11-05 22:27:51 CST.

“Continue automatically after I answer” enables the account’s auto-advance setting. The guide advances only after verifying a single-choice answer and rechecking the same page and checked label. Checkbox and text questions require a separate Next. “Turn off auto-advance” disables the setting.

All 33 tests passed. Simulated controls verified opt-in, account isolation, persistence, one advance across retries, and waiting on checkbox questions. The live read-only guide, private access, routing, and tool catalog passed. Live auto-advance was left for the user to enable and verify.

## Rollback

Confirm the listener on `127.0.0.1:3100` runs from this release directory. Send that process SIGTERM and wait for the port to clear. Run `~/.local/node/bin/node server.js` from the sibling `ollamachat-mcp-bridge-2.0.6-surveyintent.1` directory and verify health and the private tool catalog.
