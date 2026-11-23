# 2.0.6-surveymemory.1

Activated on the Mac Studio at 2026-11-05 21:45:11 CST.

The Swagbucks guide remembers the latest choice it verified for a question and offers it again when the exact question and choice set recur. Each authenticated login has a private local file with up to 256 question fingerprints and choice positions. Manual entries are outside this workflow. “Forget my survey answers” clears the current login’s saved choices.

All 33 tests passed. Simulated controls verified persistence across store instances, recall in a fresh chat, login isolation, reordered choices, file permissions, and clearing. The live guide response, private access, routing, and tool catalog passed. A new live survey selection was outside this verification.

## Rollback

Confirm the listener on `127.0.0.1:3100` runs from this release directory. Send that process SIGTERM and wait for the port to clear. Run `~/.local/node/bin/node server.js` from the sibling `ollamachat-mcp-bridge-2.0.6-surveydialogue.1` directory and verify health and the private tool catalog. The saved-answer directory is independent of the release.
