# 2.0.6-chromeintent.1

Activated on the Mac Studio on November 5, 2026 at 6:18 p.m. Central. The temporary bridge listens on `127.0.0.1:3100`.

For recognized visibility questions in Qwen's Chrome-enabled Vanta chat, the bridge reads the current Chrome window once and sends the observation to Qwen for a plain-text answer without tools. Other Chrome-enabled requests carry guidance to use the option tool for a named choice and to treat Next as a separate instruction.

All 29 tests passed. The live bridge returned a plain-text answer without a model tool call for the screenshot question, and exact Chrome inspection succeeded. Private tool discovery, access denials, and existing routing were verified. The Vanta iPhone flow and live selection still need verification.

## Rollback

Confirm that the process listening on `127.0.0.1:3100` is running from this release directory. Send that process SIGTERM and wait for port 3100 to clear. Start `ollamachat-mcp-bridge-2.0.6-chromeoption.1` with `~/.local/node/bin/node server.js` from that release's directory. Verify the listener and private tool catalog.
