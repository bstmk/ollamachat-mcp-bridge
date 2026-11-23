# 2.0.6-appcontrol.1

Activated on the Mac Studio on 2026-11-22 at 8:16 PM CST, replacing 2.0.6-autoadvance.1.

Problem: outside Chrome, Vanta had no usable click. The bridge hid peekaboo__click, peekaboo__window could list only Chrome, and peekaboo__inspect_ui needed a window ID. Peekaboo click and type both need a snapshot from a fresh inspection of one exact window, so clicks and typing in apps like Calculator could never succeed.

Fix: three new bridge tools, built on the Chrome pattern.
- inspect_app_window {app}: read-only.
- click_app_control {app, label}: one single click by exact label. Calculator aliases are supported: + Add, = Equals, and so on.
- type_in_app {app, text}: literal text only. {} key tokens and control characters are refused.
Each tool finds the named app's one eligible on-screen window, inspects it fresh, and passes that snapshot ID to peekaboo click or type.

Restrictions: the tools refuse Chrome, Terminal, iTerm, Script Editor, Automator, Shortcuts, frontmost/PID/path targets, and any extra arguments. inspect_ui now also refuses those blocked apps. There is no double or right click and no coordinates. The policy file is unchanged (mode 600). Tailscale Serve is unchanged.

Tests: 40/40 passed (34 existing plus 6 new in test/app-controls.test.js).

## Rollback

Find the listener on 127.0.0.1:3100 (`lsof -nP -iTCP:3100 -sTCP:LISTEN`). Confirm it runs from this directory, send it SIGTERM, and wait for the port to clear. Then run `nohup ~/.local/node/bin/node server.js >> bridge-foreground-session.log 2>&1 &` from the sibling directory `ollamachat-mcp-bridge-2.0.6-autoadvance.1`.

## Update 2026-11-22 9:15 PM CST (after live Calculator testing)

- Peekaboo marks background accessibility clicks `dispatched_unverified` and sets isError, even when the click lands. A click or type with `mutation_dispatched: true` now counts as sent once. The tool then re-inspects the window and reports what it shows, for example `It now shows: "9"`.
- Peekaboo background typing follows the app's own keyboard focus, which Calculator doesn't expose. When the policy has `--allow-foreground`, `type_in_app` now types in the foreground into the exact window the bridge just resolved. `peekaboo__type` accepts `{window_id, foreground: true}` only for a window authorized that way in the last 5 seconds. Any other window ID is refused, as are app or PID targets and `{}` tokens.
- Tests: 42/42.
- Live results: AC, 7, +, 2, = gave 9. AC, then type_in_app "12+3=", gave 15.
