# 2.0.6-selectionreply.1

Activated on the Mac Studio on November 5, 2026 at 9:06 p.m. Central. The private bridge listens on `127.0.0.1:3100`.

A successful radio selection result matched to its tool call now ends the turn with a plain-text confirmation and the next available instruction. Failed and mismatched results continue through the usual model path.

All 33 tests passed. The live bridge produced the confirmation from a simulated tool result without a Chrome action. The actual survey choice was already confirmed in Chrome. Vanta’s rendering of the new confirmation remains unverified.

## Rollback

Confirm that the listener on `127.0.0.1:3100` runs from this release directory. Send it SIGTERM and wait for the port to clear. Start `ollamachat-mcp-bridge-2.0.6-surveyanswers.1` with `~/.local/node/bin/node server.js` from that release's directory. Verify the listener and private tool catalog.
