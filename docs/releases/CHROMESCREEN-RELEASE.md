# 2.0.6-chromescreen.1

Activated on the Mac Studio on November 5, 2026 at 6:24 p.m. Central. The temporary bridge listens on `127.0.0.1:3100`.

Qwen's read-only Chrome path now recognizes plain-language screen and active-tab requests such as “Tell me what’s on the screen” and “What do you see?” It describes the active Chrome tab from one fresh observation. Instructions that also request an action stay on the ordinary tool path.

All 29 tests passed. In a live bridge check, Qwen answered the exact prompt and correctly identified the active Tavily tab. The response contained no action tool call. The private tool catalogs, access denials, and existing routing checks passed. The model picker and phone-app turn remain to be verified in Vanta.

## Rollback

Confirm that the process listening on `127.0.0.1:3100` is running from this release directory. Send that process SIGTERM and wait for port 3100 to clear. Start `ollamachat-mcp-bridge-2.0.6-chromeintent.1` with `~/.local/node/bin/node server.js` from that release's directory. Verify the listener and private tool catalog.
