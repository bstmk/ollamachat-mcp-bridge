# 2.0.6-surveycheckbox.1

Activated on the Mac Studio at 2026-11-05 21:15:15 CST.

The private bridge reads single-choice and multiple-choice Swagbucks questions. It acknowledges verified selections and lets the user choose another checkbox or explicitly advance. Repeating a checked choice leaves it selected.

All 33 tests passed. The live chat endpoint streamed the active question, all 36 choices, and a follow-up. Private access checks, Tailscale Serve configuration, and tool schemas were verified. Live verification read the survey page. Tests exercised selection with simulated controls.

## Rollback

Confirm that the listener on `127.0.0.1:3100` runs from this release directory. Send that process SIGTERM and wait for the port to clear. Run `~/.local/node/bin/node server.js` from the sibling `ollamachat-mcp-bridge-2.0.6-surveyguard.1` directory and verify health and the private tool catalog.
