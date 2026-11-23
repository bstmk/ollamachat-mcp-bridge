# 2.0.6-chromesurveys.1

Activated on the Mac Studio on November 5, 2026 at 5:26 p.m. Central. The temporary bridge listens on `127.0.0.1:3100`.

Peekaboo now uses a depth limit of 50 and a 250-element limit for exact Chrome inspections. The same limits apply when the click tool checks the label again. The private tool catalog directs Qwen to inspect the current tab before choosing a survey by its full label.

All 26 automated tests passed. A live MCP inspection returned the AttaPoll survey cards. Qwen 3.5 9B selected the first card from a plain-language prompt, and the click guard resolved its fresh snapshot and element ID. The test intercepted the final click. The Vanta app still needs a live test.

The live checks confirmed private tool discovery, Qwen model discovery, HTTP 403 for requests without a valid identity and for Funnel requests, and the same Tailscale Serve and Funnel routes as before the switch.

## Rollback

Confirm the process listening on `127.0.0.1:3100` is running from this release directory. Send that process SIGTERM and wait for port 3100 to clear. Start the previous sibling release, `ollamachat-mcp-bridge-2.0.6-chrometools.1`, with `~/.local/node/bin/node server.js` from its own directory. Verify the listener and private tool catalog.
