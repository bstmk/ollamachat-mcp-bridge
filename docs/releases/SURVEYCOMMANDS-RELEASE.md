# 2.0.6-surveycommands.1

Activated on the Mac Studio at 2026-11-05 22:19:18 CST.

The survey bridge recognizes equivalent advance commands, including “OK next,” “Go ahead,” and “Take me to the next question.” “What’s next?” reads the current question. “Pick” and “Choose” work alongside “Select.” Advance requires an answered question and an enabled Continue button.

All 33 tests passed. Tests checked the reported prompt, natural phrasing, one click across retries, a page without an answer, and read-only follow-up. The live read-only request, private access, routing, and tool catalog passed. Live advancement from the phone remains unverified for this release.

## Rollback

Confirm the listener on `127.0.0.1:3100` runs from this release directory. Send that process SIGTERM and wait for the port to clear. Run `~/.local/node/bin/node server.js` from the sibling `ollamachat-mcp-bridge-2.0.6-proceed.1` directory and verify health and the private tool catalog.
