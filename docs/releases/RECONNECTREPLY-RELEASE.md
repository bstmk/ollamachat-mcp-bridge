# 2.0.6-reconnectreply.1

Activated on the Mac Studio at 2026-11-05 21:18:11 CST.

When Vanta sends a current-turn Chrome tool reconnect error back to the model endpoint, the bridge returns a normal chat reply with the current survey question. It only reads the page during recovery.

All 33 tests passed. The live bridge returned the current question for a direct request and for a simulated reconnect callback without tools. The private access checks, tool catalog and Tailscale routing passed. The callback from the iPhone remains unverified.

## Rollback

Confirm that the listener on `127.0.0.1:3100` runs from this release directory. Send that process SIGTERM and wait for the port to clear. Run `~/.local/node/bin/node server.js` from the sibling `ollamachat-mcp-bridge-2.0.6-surveycheckbox.1` directory and verify health and the private tool catalog.
