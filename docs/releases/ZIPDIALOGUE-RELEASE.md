# 2.0.6-zipdialogue.1

Activated on the Mac Studio at 2026-11-05 22:00:33 CST.

“Enter my ZipCode” can reuse one unambiguous ZIP supplied by the user in the recent chat history. Missing or conflicting values yield a read-only question. Verified entry and explicit advancement retain the existing page checks. The bridge does not save a ZIP to survey memory.

All 33 tests passed, including same-chat ZIP reuse and missing and ambiguous ZIPs. The live exact phrase with no supplied ZIP returned the follow-up prompt. Private access, routing, and the tool catalog passed. Actual phone entry remains unverified.

## Rollback

Confirm the listener on `127.0.0.1:3100` runs from this release directory. Send that process SIGTERM and wait for the port to clear. Run `~/.local/node/bin/node server.js` from the sibling `ollamachat-mcp-bridge-2.0.6-surveyzip.1` directory and verify health and the private tool catalog.
