# 2.0.6-vantafeedback.1

Activated on the Mac Studio at 2026-11-05 21:28:18 CST.

The guarded Continue action accepts OK-prefixed requests and repeated standalone Continue lines in a single turn. Qwen requests with the Chrome tool catalog skip reasoning to preserve the output budget for visible text. Bridge diagnostics record eligibility flags and counts without logging prompts.

All 33 tests passed. Tests verified duplicate and text-block prompts, mixed-message rejection, and one click across retries. Live checks verified question readback, the disabled Continue button, a visible 24-token Qwen reply, private access, routing, and the catalog. The live iPhone flow remains unverified for this release.

## Rollback

Confirm the listener on `127.0.0.1:3100` runs from this release directory. Send that process SIGTERM and wait for the port to clear. Run `~/.local/node/bin/node server.js` from the sibling `ollamachat-mcp-bridge-2.0.6-plaincontinue.1` directory and verify health and the private tool catalog.
