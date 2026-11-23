# 2.0.6-chromeoption.1

Activated on the Mac Studio on November 5, 2026 at 6:04 p.m. Central. The temporary bridge listens on `127.0.0.1:3100`.

Vanta can use the private `select_chrome_option` tool when the user names a radio option. The tool requires a fresh Chrome inspection and one Chrome window. It verifies the current tab title and HTTPS Qualtrics origin, matches one visible label attached to an enabled native radio, and checks whether it became selected. The tool operates on the radio only.

All 28 automated tests passed. Qwen selected the new tool and the requested label in a dry run. The live bridge returned a definitive no-op for a nonexistent option. The existing identity, private route, and Funnel checks passed. The live survey selection from Vanta remains to be verified.

## Rollback

Confirm that the process listening on `127.0.0.1:3100` is running from this release directory. Send that process SIGTERM and wait for port 3100 to clear. Start `ollamachat-mcp-bridge-2.0.6-chromefresh.1` with `~/.local/node/bin/node server.js` from that release's directory. Verify the listener and private tool catalog.
