# 2.0.6-chromefresh.1

Activated on the Mac Studio on November 5, 2026 at 5:54 p.m. Central. The temporary bridge listens on `127.0.0.1:3100`.

The private Chrome inspector accepts an optional true freshness flag, including the string spellings `"true"` and `"True"` emitted by Qwen. Each call still uses a fresh snapshot of the exact current Chrome window. Callers cannot override the target or ask for a cached inspection.

All 27 tests passed. In live MCP checks, the exact screenshot arguments and an empty argument object both produced distinct fresh Chrome snapshots. A caller-supplied window ID was rejected. Private tool discovery, Qwen model discovery, access checks, and Serve and Funnel routes were verified. Vanta's client-side reconnect still needs a live follow-up test.

## Rollback

Confirm the process listening on `127.0.0.1:3100` is running from this release directory. Send that process SIGTERM and wait for port 3100 to clear. Start `ollamachat-mcp-bridge-2.0.6-chromefeedback.1` with `~/.local/node/bin/node server.js` from that release's directory. Verify the listener and private tool catalog.
