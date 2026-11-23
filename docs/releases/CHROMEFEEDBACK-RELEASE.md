# 2.0.6-chromefeedback.1

Activated on the Mac Studio on November 5, 2026 at 5:49 p.m. Central. The temporary bridge listens on `127.0.0.1:3100`.

The private Chrome click tool performs one fresh read of the same window after an unconfirmed click. It reports the answer-required message when present and reports a changed window title when observed. It leaves ambiguous outcomes unconfirmed and sends one click per call.

All 27 automated tests passed. The MCP regression test covered required-answer feedback, a changed page title, an unrelated readback window, and a refusal before dispatch. A read-only inspection of the live Qualtrics page confirmed the exact validation message. The live survey was left untouched.

The initial switch rolled back when the smoke test assumed a fixed order for Peekaboo's tool list. The final switch verified tool names and schemas by name, the Qwen model, identity and Funnel denial, and the existing Serve and Funnel routes.

## Rollback

Confirm the process listening on `127.0.0.1:3100` is running from this release directory. Send that process SIGTERM and wait for port 3100 to clear. Start `ollamachat-mcp-bridge-2.0.6-chromesurveys.1` with `~/.local/node/bin/node server.js` from that release's directory. Verify the listener and private tool catalog.
