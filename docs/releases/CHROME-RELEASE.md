# 2.0.6-chrome.1

The private bridge adds the opt-in open_url_in_chrome tool. It accepts an HTTP or HTTPS URL, including loopback and private destinations, and sends it to the fixed Google Chrome app using macOS open. The URL stays out of bridge logs and tool responses. The existing Peekaboo GUI tools and Ollama proxy remain available.

Deployed as temporary PID 11482 on 127.0.0.1:3100. All 21 automated tests passed with a stubbed launcher. Live checks covered the private tool catalog, rejection of a file URL, unauthenticated HTTP 403, model discovery, and unchanged Serve and Funnel routes. No live URL was opened.

## Rollback

Identify the process listening on 127.0.0.1:3100 with lsof and confirm its working directory is this release before sending SIGTERM. Wait for port 3100 to clear.

- To remove only Chrome navigation, start the original temporary bridge with ~/.local/node/bin/node server.js from the sibling ollamachat-mcp-bridge-2.0.6-gui.1 directory. Verify the private catalog lists the six previous tools.
- For permissions-only access, start ~/.local/node/bin/node server.js --config bridge-policy.permissions-only.json from this release directory. Verify the private catalog lists only peekaboo__permissions. The policy preserves the existing identity restrictions and local Ollama proxy.
