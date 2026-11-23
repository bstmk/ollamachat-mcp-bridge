# 2.0.6-labelpunctuation.1

Activated on the Mac Studio at 2026-11-05 22:08:54 CST.

The Swagbucks selector tries the exact label first. If there is no match, it can strip surrounding quotes and trailing sentence punctuation and try a unique exact label again.

All 33 tests passed, including a quoted, punctuated off-screen option. Live checks confirmed one enabled target with the plain label, zero matches with a trailing period, and a hit after scrolling. The live target was left unselected. Access, routing, and catalog were verified.

## Rollback

Confirm the listener on `127.0.0.1:3100` runs from this release directory. Send that process SIGTERM and wait for the port to clear. Run `~/.local/node/bin/node server.js` from the sibling `ollamachat-mcp-bridge-2.0.6-surveyoption.1` directory and verify health and the private tool catalog.
