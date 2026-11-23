# 2.0.6-surveydialogue.1

Activated on the Mac Studio at 2026-11-05 21:42:17 CST.

The Swagbucks guide asks the current question and follows a verified single-choice selection with “Ready to continue?” An affirmative reply can advance only while Chrome still matches the question, choices, and selected label. After advancing, the bridge asks the next verified question. For multiple-choice questions it invites another choice or a separate Continue. Single text fields get a read-only prompt and a follow-up after manual entry and advance.

All 33 tests passed. Simulated controls verified affirmation, rejection of a changed selection, and retry deduplication. The live guided prompt returned the current text question and a follow-up. Private access, routing, and the tool catalog passed. The full iPhone dialogue remains unverified.

## Rollback

Confirm the listener on `127.0.0.1:3100` runs from this release directory. Send that process SIGTERM and wait for the port to clear. Run `~/.local/node/bin/node server.js` from the sibling `ollamachat-mcp-bridge-2.0.6-vantafeedback.1` directory and verify health and the private tool catalog.
