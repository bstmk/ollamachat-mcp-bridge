# 2.0.6-surveyzip.1

Activated on the Mac Studio at 2026-11-05 21:57:34 CST.

The guide asks for a five-digit ZIP code on the Swagbucks ZIP page. It fills and verifies only the one visible numeric ZIP field on the expected page. Advancing is a separate explicit step. ZIP entries are outside saved survey memory.

All 33 tests passed. Simulated controls verified entry, retry deduplication, refusal on a different page, and separate advancement. The live read-only ZIP prompt, private access, routing, and catalog passed. Actual phone entry remains unverified.

## Rollback

Confirm the listener on `127.0.0.1:3100` runs from this release directory. Send that process SIGTERM and wait for the port to clear. Run `~/.local/node/bin/node server.js` from the sibling `ollamachat-mcp-bridge-2.0.6-surveymemory.1` directory and verify health and the private tool catalog.
