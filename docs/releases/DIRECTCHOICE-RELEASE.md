# 2.0.6-directchoice.1

Activated on the Mac Studio on November 5, 2026 at 7:55 p.m. Central. The bridge listens on `127.0.0.1:3100`.

An authenticated Qwen chat with Chrome tools enabled can send an explicit final-user `Select <exact label>` command. The bridge uses the existing guarded radio selector and returns its result directly to chat. Identical transcript retries share a result for two minutes. Continue remains a separate operation. The Ollama OpenAI chat response-header timeout is now 45 seconds after repeated 15-second timeouts.

All 32 tests passed. A live chat with no active SSE stream checked a nonexistent label without changing the survey. A retry reused the result. The existing tool catalog, routing, and access checks passed. A live selection from the phone remains to be verified.

## Rollback

Confirm that the process listening on `127.0.0.1:3100` runs from this release directory. Send it SIGTERM and wait for port 3100 to clear. Start `ollamachat-mcp-bridge-2.0.6-swagbucksoption.1` with `~/.local/node/bin/node server.js` from that release's directory. Verify the listener and private tool catalog.
