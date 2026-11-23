'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const test = require('node:test');

const { createApp, listenHttp } = require('../server');
const { normalizePolicy, prepareToolCall, presentToolResult, PolicyError } = require('../security-policy');
const diagnostics = require('../diagnostics');

const CAP = 'example.com/cap/ollamachat-bridge';

function policy() {
  return normalizePolicy({
    policyVersion: 1,
    bindHost: '127.0.0.1',
    port: 3100,
    allowedHosts: ['localhost'],
    allowedLogins: ['operator@example.com'],
    requiredAppCapability: CAP,
    allowGuiControls: true,
    peekaboo: {
      enabled: true,
      command: '/opt/homebrew/bin/peekaboo',
      args: ['mcp'],
      tools: ['permissions', 'image', 'app', 'click', 'type', 'inspect_ui'],
    },
  });
}

function trusted() {
  return {
    'Tailscale-User-Login': 'operator@example.com',
    'Tailscale-App-Capabilities': JSON.stringify({ [CAP]: [{ role: 'caller' }] }),
  };
}

function request({ port, method, path, headers, body }) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const req = http.request({
      host: '127.0.0.1',
      port,
      method,
      path,
      headers: {
        Host: `127.0.0.1:${port}`,
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {}),
        ...headers,
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = raw ? JSON.parse(raw) : null; } catch (_) { json = null; }
        resolve({ status: res.statusCode, raw, json });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test('GUI controls stay closed unless named, and unsafe actions are not dispatched', async () => {
  assert.throws(() => normalizePolicy({
    policyVersion: 1,
    allowGuiControls: false,
    peekaboo: {
      enabled: true,
      command: '/opt/homebrew/bin/peekaboo',
      args: ['mcp'],
      tools: ['image'],
    },
  }), /allowGuiControls/);
  assert.throws(() => normalizePolicy({
    policyVersion: 1,
    allowGuiControls: true,
    allowMutatingTools: false,
    peekaboo: {
      enabled: true,
      command: '/opt/homebrew/bin/peekaboo',
      args: ['mcp'],
      tools: ['shell'],
    },
  }), PolicyError);

  const active = policy();
  assert.deepEqual(prepareToolCall(active, 'peekaboo__app', { action: 'launch', name: 'Calculator' }).args, {
    action: 'launch',
    name: 'Calculator',
  });
  for (const args of [
    { action: 'quit', name: 'Calculator' },
    { action: 'relaunch', name: 'Calculator' },
    { action: 'launch', name: 'Terminal' },
    { action: 'launch', name: 'Script Editor' },
    { action: 'launch', bundleId: 'com.apple.Terminal' },
    { action: 'launch', name: 'terminal://do-script' },
    { action: 'launch', name: 'iTerm' },
    { action: 'launch', name: 'Automator' },
    { action: 'launch', name: 'Shortcuts' },
  ]) {
    assert.throws(() => prepareToolCall(active, 'peekaboo__app', args), (err) => err.denied === true);
  }
  assert.throws(() => prepareToolCall(active, 'peekaboo__type', { text: 'hello', press_return: true }), (err) => err.denied === true);
  assert.throws(() => prepareToolCall(active, 'peekaboo__type', { text: 'hello', delete: true }), (err) => err.denied === true);
  assert.throws(() => prepareToolCall(active, 'peekaboo__type', { text: 'rm -rf {return}' }), (err) => err.denied === true);
  assert.throws(() => prepareToolCall(active, 'peekaboo__type', { text: '42' }), (err) => err.denied === true);
  assert.deepEqual(prepareToolCall(active, 'peekaboo__type', { text: '42', snapshot: 'receipt' }).args, { text: '42', snapshot: 'receipt' });
  const inspection = { app_target: 'Calculator', window_id: 1 };
  assert.deepEqual(prepareToolCall(active, 'peekaboo__inspect_ui', inspection).args, { ...inspection, fresh: true });
  const prepared = prepareToolCall(active, 'peekaboo__inspect_ui', inspection);
  assert.deepEqual(prepareToolCall(active, prepared.name, prepared.args), prepared);
  for (const args of [{}, { ...inspection, fresh: false }, { ...inspection, window_id: 0 }, { ...inspection, app_target: 'frontmost' }, { ...inspection, web_focus: true }, { ...inspection, snapshot: 'old' }]) {
    assert.throws(() => prepareToolCall(active, 'peekaboo__inspect_ui', args), (err) => err.denied === true);
  }
  assert.throws(() => prepareToolCall(active, 'peekaboo__click', { query: 'button' }),
    /call inspect_chrome_window/);
  for (const args of [{ on: 'elem_1' }, { on: 'elem_1', snapshot: 'receipt', double: true }, { on: 'elem_1', query: '1', snapshot: 'receipt' }]) {
    assert.throws(() => prepareToolCall(active, 'peekaboo__click', args), (err) => err.denied === true);
  }
  assert.throws(() => prepareToolCall(active, 'peekaboo__image', {
    path: '/tmp/shot.png',
    question: 'read secrets',
    format: 'png',
  }), (err) => err.denied === true);
  assert.deepEqual(prepareToolCall(active, 'peekaboo__image', {}).args, { format: 'data' });
  assert.throws(() => prepareToolCall(active, 'peekaboo__shell', { command: 'id' }), (err) => err.denied === true);

  const calls = [];
  const manager = {
    getStatus: () => ({ peekaboo: 'connected' }),
    async getTools() {
      return [
        { name: 'peekaboo__app', description: 'apps', inputSchema: { type: 'object', properties: { action: { enum: ['launch', 'quit'] } } }, server: 'peekaboo' },
        { name: 'peekaboo__image', description: 'shot', inputSchema: { type: 'object' }, server: 'peekaboo' },
        { name: 'peekaboo__shell', description: 'no', inputSchema: { type: 'object' }, server: 'peekaboo' },
      ];
    },
    async callTool(name, args) {
      calls.push({ name, args });
      if (name === 'peekaboo__image') {
        return { content: [{ type: 'text', text: 'data:image/png;base64,AAAA' }], isError: false };
      }
      return { content: [{ type: 'text', text: 'launched' }], isError: false };
    },
    async startAll() {},
    stopAll() {},
  };
  diagnostics.reset();
  const { app } = createApp({ policy: active, manager });
  const server = await listenHttp(app, { host: '127.0.0.1', port: 0 });
  const port = server.address().port;
  try {
    const listed = await request({ port, method: 'GET', path: '/tools', headers: trusted() });
    const appTool = listed.json.tools.find((tool) => tool.name === 'peekaboo__app');
    assert.deepEqual(appTool.inputSchema.properties.action.enum, ['launch']);
    assert.equal(listed.json.tools.some((tool) => tool.name === 'peekaboo__shell'), false);

    const launched = await request({
      port,
      method: 'POST',
      path: '/call',
      headers: trusted(),
      body: { name: 'peekaboo__app', arguments: { action: 'launch', name: 'Calculator' } },
    });
    assert.equal(launched.status, 200);
    assert.equal(launched.json.isError, false);

    const quit = await request({
      port,
      method: 'POST',
      path: '/mcp',
      headers: trusted(),
      body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'peekaboo__app', arguments: { action: 'quit', name: 'Finder' } } },
    });
    assert.equal(quit.json.result.isError, true);
    const analyzed = await request({
      port,
      method: 'POST',
      path: '/call',
      headers: trusted(),
      body: { name: 'peekaboo__image', arguments: { question: 'what secrets are on screen' } },
    });
    assert.equal(analyzed.status, 403);
    const image = await request({
      port,
      method: 'POST',
      path: '/call',
      headers: trusted(),
      body: { name: 'peekaboo__image', arguments: {} },
    });
    assert.equal(image.status, 200);
    assert.equal(image.json.content[0].type, 'image');
    assert.equal(image.json.content[0].mimeType, 'image/png');
    assert.equal(image.raw.includes('/tmp/'), false);

    const missing = await request({
      port,
      method: 'POST',
      path: '/call',
      body: { name: 'peekaboo__type', arguments: { text: 'hello' } },
    });
    assert.equal(missing.status, 403);
    const lines = diagnostics.snapshot().join('\n');
    assert.match(lines, /POST \/call 200 tool=peekaboo__app dispatched=1 is_error=0/);
    assert.match(lines, /tool=peekaboo__app dispatched=0 is_error=1/);
    assert.equal(lines.includes('AAAA'), false);
    assert.equal(lines.includes('secrets'), false);
    assert.equal(lines.includes('Calculator'), false);
    assert.deepEqual(calls.map((call) => call.name), ['peekaboo__app', 'peekaboo__image']);
    assert.equal(calls.some((call) => call.args && call.args.action === 'quit'), false);
    assert.equal(calls.some((call) => call.args && call.args.question), false);
    assert.equal(presentToolResult('image', { content: [{ type: 'text', text: '/tmp/secret.png' }] }).content[0].text, 'Screenshot captured.');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Chrome navigation is opt-in and forwards only validated URLs without logging them', async () => {
  const manager = { getTools: async () => [] };
  const calls = [];
  function runFile(executable, args, options, callback) {
    calls.push({ executable, args, options });
    callback(null);
  }
  const { guardManager } = require('../server');
  const name = 'open_url_in_chrome';
  const url = 'http://127.0.0.1:8080/?private-marker=1';
  const disabled = guardManager(manager, policy(), runFile);
  assert.deepEqual(await disabled.getTools(), []);
  await assert.rejects(disabled.callTool(name, { url }), { denied: true });

  const active = normalizePolicy({
    policyVersion: 1,
    allowedLogins: ['operator@example.com'],
    requiredAppCapability: CAP,
    allowChromeNavigation: true,
  });
  const { app } = createApp({ policy: active, manager, runFile });
  const server = await listenHttp(app, { host: '127.0.0.1', port: 0 });
  const port = server.address().port;
  function rpc(headers, method, params) {
    return request({ port, method: 'POST', path: '/mcp', headers, body: { jsonrpc: '2.0', id: 1, method, params } });
  }
  try {
    const listed = await rpc(trusted(), 'tools/list');
    assert.deepEqual(listed.json.result.tools.map((tool) => tool.name), [name]);
    const denied = await rpc({}, 'tools/call', { name, arguments: { url } });
    assert.equal(denied.status, 403);
    for (const args of [
      { url: 'file:///tmp/example' },
      { url: 'javascript:alert(1)' },
      { url: 'https://user:pass@example.com' },
      { url: 'https:///example.com' },
      { url: 'https://example.com\n' },
      { url: 'https://example.com', extra: true },
    ]) {
      const response = await rpc(trusted(), 'tools/call', { name, arguments: args });
      assert.equal(response.json.result.isError, true);
    }
    assert.deepEqual(calls, []);
    const opened = await rpc(trusted(), 'tools/call', { name, arguments: { url } });
    assert.match(opened.json.result.content[0].text, /Requested that Chrome/);
    assert.deepEqual(calls, [{
      executable: '/usr/bin/open',
      args: ['-a', '/Applications/Google Chrome.app', '-u', url],
      options: { timeout: 10000 },
    }]);
    assert.doesNotMatch(diagnostics.snapshot().join('\n'), /private-marker/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('App quit is opt-in and targets one named application without force', () => {
  const name = 'peekaboo__app';
  const active = normalizePolicy({
    policyVersion: 1,
    allowGuiControls: true,
    allowAppQuit: true,
    peekaboo: { enabled: true, tools: ['app'] },
  });
  const args = { action: 'quit', name: 'Nuvio' };
  assert.throws(() => prepareToolCall(policy(), name, args), { denied: true });
  const call = prepareToolCall(active, name, args);
  assert.deepEqual(call.args, { action: 'quit', name: 'Nuvio', force: false });
  assert.deepEqual(prepareToolCall(active, name, { action: 'quit', bundleId: 'com.apple.Safari' }).args,
    { action: 'quit', name: 'com.apple.Safari', force: false });
  assert.deepEqual(prepareToolCall(active, name, call.args), call);
  for (const input of [
    { ...args, force: true },
    { ...args, all: true },
    { ...args, name: 'PID:1234' },
    { ...args, name: '/Applications/Nuvio.app' },
    { ...args, bundleId: 'com.nuvio.media.desktop' },
    { ...args, foreground: true },
  ]) assert.throws(() => prepareToolCall(active, name, input), { denied: true });
});

test('window discovery requires an explicit allowlist and only lists Chrome windows', () => {
  const name = 'peekaboo__window';
  const args = { action: 'list', app: 'Google Chrome' };
  const active = normalizePolicy({
    policyVersion: 1,
    allowGuiControls: true,
    peekaboo: { enabled: true, tools: ['window'] },
  });
  assert.throws(() => prepareToolCall(policy(), name, args), { denied: true });
  assert.deepEqual(prepareToolCall(active, name, args).args, args);
  for (const input of [
    { ...args, action: 'close' },
    { ...args, app: 'Safari' },
    { ...args, window_id: 1234 },
    { action: 'list' },
  ]) assert.throws(() => prepareToolCall(active, name, input), { denied: true });
});

test('combined Chrome inspection accepts only one eligible exact key window', async () => {
  const active = normalizePolicy({
    policyVersion: 1,
    allowGuiControls: true,
    peekaboo: { enabled: true, tools: ['window', 'inspect_ui'] },
  });
  const { guardManager } = require('../server');
  const calls = [];
  const manager = {
    getTools: async () => [{ name: 'peekaboo__inspect_ui' }],
    async callTool(name, args) {
      calls.push({ name, args });
      return { content: [{ type: 'text', text: 'Snapshot ID: example' }] };
    },
  };
  const eligible = { is_key: true, is_on_screen: true, observation_capability: 'combined_eligible' };
  const windows = [{ ...eligible, window_id: 42 }, { window_id: 43 }];
  const guarded = guardManager(manager, active, (_command, _args, _options, callback) => {
    callback(null, JSON.stringify({
      success: true,
      data: { target_application_info: { bundle_id: 'com.google.Chrome' }, windows },
    }));
  });
  assert.equal((await guarded.getTools())[0].name, 'inspect_chrome_window');
  for (const args of [{ app: 'Safari' }, { fresh: 'True', window_id: 43 }, { fresh: false }, { fresh: 'False' }]) {
    await assert.rejects(guarded.callTool('inspect_chrome_window', args), { denied: true });
  }
  const accepted = [{}, { fresh: true }, { fresh: 'true' }, { fresh: 'True' }];
  for (const args of accepted) await guarded.callTool('inspect_chrome_window', args);
  assert.deepEqual(calls, accepted.map(() => ({
    name: 'peekaboo__inspect_ui', args: { app_target: 'Google Chrome', window_id: 42, fresh: true },
  })));
  windows.push({ ...eligible, window_id: 44 });
  assert.equal((await guarded.callTool('inspect_chrome_window', {})).isError, true);
  assert.equal(calls.length, accepted.length);
});

test('Peekaboo uses bounded deeper inspection for Chrome without accepting caller limits', async () => {
  const { McpManager } = require('../mcp-manager');
  const manager = new McpManager({}, policy());
  const calls = [];
  manager.servers.set('peekaboo', {
    async callTool(name, args) {
      calls.push({ name, args });
      return {};
    },
  });
  const name = 'peekaboo__inspect_ui';
  const chrome = { app_target: 'Google Chrome', window_id: 42 };
  const calculator = { app_target: 'Calculator', window_id: 43 };
  await manager.callTool(name, chrome);
  await manager.callTool(name, { ...chrome, include_elements: true });
  await manager.callTool(name, calculator);
  await assert.rejects(manager.callTool(name, { ...chrome, max_depth: 100 }), { denied: true });
  assert.deepEqual(calls, [
    { name: 'inspect_ui', args: { ...chrome, fresh: true, max_depth: 50, max_elements: 250 } },
    { name: 'inspect_ui', args: { ...chrome, fresh: true, include_elements: true, max_depth: 50, max_elements: 250 } },
    { name: 'inspect_ui', args: { ...calculator, fresh: true } },
  ]);
});

test('Chrome click dispatches only one enabled exact-label match using the fresh receipt', async () => {
  const { guardManager } = require('../server');
  const active = normalizePolicy({
    policyVersion: 1,
    allowGuiControls: true,
    peekaboo: { enabled: true, tools: ['window', 'inspect_ui', 'click'] },
  });
  const element = { id: 'elem_1', label: 'Surveys', is_actionable: true, is_enabled: true };
  const meta = { used_cache: false, snapshot_id: 'test-receipt', target_receipt: { window_id: 42 }, ui_elements: [element] };
  const clicks = [];
  const manager = {
    async getTools() {
      return ['inspect_ui', 'click', 'window'].map((tool) => ({ name: 'peekaboo__' + tool }));
    },
    async callTool(name, args) {
      if (name === 'peekaboo__inspect_ui') {
        assert.deepEqual(args, { app_target: 'Google Chrome', window_id: 42, fresh: true, include_elements: true });
        return { _meta: meta };
      }
      clicks.push({ name, args });
      return { isError: false, _meta: { state: 'confirmed_change' } };
    },
  };
  const guarded = guardManager(manager, active, (_command, _args, _options, cb) => cb(null, JSON.stringify({
    success: true,
    data: {
      target_application_info: { bundle_id: 'com.google.Chrome' },
      windows: [{ is_key: true, is_on_screen: true, observation_capability: 'combined_eligible', window_id: 42 }],
    },
  })));
  assert.deepEqual((await guarded.getTools()).map((tool) => tool.name),
    ['inspect_chrome_window', 'select_chrome_option', 'click_chrome_control', 'peekaboo__inspect_ui', 'peekaboo__window',
      'inspect_app_window', 'click_app_control']);
  assert.equal((await guarded.getToolsOpenAI()).some((tool) => tool.function.name === 'peekaboo__click'), false);
  const click = (label) => guarded.callTool('click_chrome_control', { label });
  assert.equal((await click('Surveys button')).isError, true);
  meta.ui_elements.push({ ...element, id: 'elem_2' });
  assert.equal((await click('Surveys')).isError, true);
  meta.ui_elements.pop();
  meta.target_receipt.window_id = 43;
  assert.equal((await click('Surveys')).isError, true);
  meta.target_receipt.window_id = 42;
  assert.equal((await click('Surveys')).isError, false);
  assert.deepEqual(clicks, [{ name: 'peekaboo__click', args: { on: 'elem_1', snapshot: 'test-receipt', wait_for: 0 } }]);
});

test('Chrome option selection is scoped to one enabled option and verifies checked state', async () => {
  const { runInNewContext } = require('node:vm');
  const { guardManager } = require('../server');
  const active = normalizePolicy({
    policyVersion: 1,
    allowGuiControls: true,
    peekaboo: { enabled: true, tools: ['window', 'inspect_ui', 'click'] },
  });
  const title = 'Survey';
  let rowY = 10;
  const row = {
    textContent: 'I agree',
    getAttribute: () => null,
    getBoundingClientRect: () => ({ x: 10, y: rowY, width: 40, height: 20 }),
    contains: (element) => element === row,
    scrollIntoView() { rowY = 10; },
  };
  let clicks = 0;
  const radio = {
    labels: [row],
    checked: false,
    isConnected: true,
    matches: () => false,
    click() {
      clicks += 1;
      this.checked = true;
    },
  };
  let options = [radio];
  const page = {
    location: { protocol: 'https:', hostname: 'survey.qualtrics.com' },
    document: {
      title,
      querySelectorAll(selector) {
        const expected = page.location.hostname === 'www.prsrvy.com'
          ? 'input[type="radio"], main input[type="checkbox"]' : 'input[type="radio"]';
        assert.equal(selector, expected);
        return options;
      },
      elementFromPoint: (_x, y) => y < 600 ? row : null,
    },
  };
  const manager = {
    async callTool(name, args) {
      assert.equal(name, 'peekaboo__inspect_ui');
      assert.deepEqual(args, { app_target: 'Google Chrome', window_id: 42, fresh: true });
      return {
        content: [{ type: 'text', text: `Window: ${title} - Google Chrome` }],
        _meta: { used_cache: false, target_receipt: { window_id: 42 } },
      };
    },
  };
  const runFile = (command, args, _options, callback) => {
    if (command === '/usr/bin/osascript') {
      const [observed, label, script] = args.slice(-3);
      assert.equal(observed, 'Survey - Google Chrome');
      callback(null, runInNewContext(`(${script})(title, label)`, { ...page, title, label }));
      return;
    }
    callback(null, JSON.stringify({
      success: true,
      data: {
        target_application_info: { bundle_id: 'com.google.Chrome' },
        windows: [{ is_key: true, is_on_screen: true, observation_capability: 'combined_eligible', window_id: 42 }],
      },
    }));
  };
  const guarded = guardManager(manager, active, runFile);
  const choose = (label) => guarded.callTool('select_chrome_option', { label });
  await assert.rejects(guarded.callTool('select_chrome_option', { label: 'I agree', submit: true }), { denied: true });
  assert.equal((await choose('Next')).isError, true);
  assert.equal(clicks, 0);
  assert.match((await choose('i agree')).content[0].text, /is selected/);
  assert.equal(radio.checked, true);
  assert.equal((await choose('I agree')).isError, false);
  assert.equal(clicks, 1);
  radio.checked = false;
  options = [radio, { ...radio }];
  assert.equal((await choose('I agree')).isError, true);
  options = [radio];
  page.location.hostname = 'qualtrics.com.example';
  assert.equal((await choose('I agree')).isError, true);
  assert.equal(clicks, 1);

  page.location.hostname = 'www.prsrvy.com';
  row.textContent = 'Example choice';
  rowY = 900;
  assert.equal((await choose('“example choice.”')).isError, false);
  assert.equal(radio.checked, true);
  assert.equal(rowY, 10);
  assert.equal(clicks, 2);
  const checkbox = { ...radio, type: 'checkbox', checked: false };
  options = [checkbox];
  assert.match((await choose('Example choice')).content[0].text, /checkbox option .* is selected/);
  assert.equal(checkbox.checked, true);
  assert.equal((await choose('Example choice')).isError, false);
  assert.equal(clicks, 3);
  page.location.hostname = 'www.prsrvy.com.example';
  checkbox.checked = false;
  assert.equal((await choose('Example choice')).isError, true);
  assert.equal(clicks, 3);
});

test('MCP Chrome clicks report observed page feedback without replaying unverified input', async () => {
  const active = normalizePolicy({
    policyVersion: 1,
    allowedLogins: ['operator@example.com'],
    requiredAppCapability: CAP,
    allowGuiControls: true,
    peekaboo: { enabled: true, tools: ['window', 'inspect_ui', 'click'] },
  });
  const calls = [];
  const next = { id: 'elem_1', label: 'Next', is_actionable: true, is_enabled: true };
  let state = 'dispatched_unverified';
  let initialTitle = 'Survey';
  let navigationDelay = 0;
  let clickTime;
  let readback;
  const manager = {
    async callTool(name) {
      calls.push(name);
      if (name === 'peekaboo__click') {
        clickTime = performance.now();
        return { isError: true, _meta: { state, mutation_dispatched: state !== 'refused' } };
      }
      const first = calls.length === 1;
      const { title, elements, windowId = 42 } = first || performance.now() - clickTime < navigationDelay
        ? { title: initialTitle, elements: [next] } : readback;
      return {
        content: [{ type: 'text', text: `Window: ${title}` }],
        _meta: {
          used_cache: false,
          snapshot_id: first ? 'before' : 'after',
          target_receipt: { pid: 100, window_id: windowId },
          ui_elements: elements,
        },
      };
    },
  };
  const runFile = (_command, _args, _options, callback) => callback(null, JSON.stringify({
    success: true,
    data: {
      target_application_info: { bundle_id: 'com.google.Chrome' },
      windows: [{ is_key: true, is_on_screen: true, observation_capability: 'combined_eligible', window_id: 42 }],
    },
  }));
  const { app } = createApp({ policy: active, manager, runFile });
  const server = await listenHttp(app, { host: '127.0.0.1', port: 0 });
  const port = server.address().port;
  async function click(label = 'Next') {
    calls.length = 0;
    const response = await request({
      port, method: 'POST', path: '/mcp', headers: trusted(),
      body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'click_chrome_control', arguments: { label } } },
    });
    assert.equal(response.status, 200);
    return response.json.result;
  }
  const unconfirmedCalls = ['peekaboo__inspect_ui', 'peekaboo__click', 'peekaboo__inspect_ui'];
  try {
    readback = { title: 'Survey', elements: [next, { value: 'Please answer this question.' }] };
    const validation = await click();
    assert.equal(Boolean(validation.isError), false);
    assert.match(validation.content[0].text, /Please answer this question/);
    assert.deepEqual(calls, unconfirmedCalls);

    readback = { title: 'Next survey page', elements: [next] };
    const navigation = await click();
    assert.equal(Boolean(navigation.isError), false);
    assert.match(navigation.content[0].text, /Chrome changed to "Next survey page"/);
    assert.deepEqual(calls, unconfirmedCalls);

    readback = { title: 'Next survey page', elements: [next], windowId: 43 };
    const unknown = await click();
    assert.equal(unknown.isError, true);
    assert.match(unknown.content[0].text, /could not verify that the page advanced/);
    assert.deepEqual(calls, unconfirmedCalls);

    state = 'refused';
    const refusal = await click();
    assert.equal(refusal.isError, true);
    assert.match(refusal.content[0].text, /refused the click before sending input/);
    assert.deepEqual(calls, unconfirmedCalls.slice(0, 2));

    state = 'dispatched_unverified';
    initialTitle = 'Data Privacy';
    next.label = 'Continue';
    navigationDelay = 900;
    readback = { title: 'Surveys | Swagbucks', elements: [] };
    const continued = await click(next.label);
    assert.equal(Boolean(continued.isError), false);
    assert.match(continued.content[0].text, /Chrome changed to "Surveys \| Swagbucks"/);
    assert.deepEqual(calls, [...unconfirmedCalls, 'peekaboo__inspect_ui']);

    initialTitle = 'AttaPoll – Earn Money by Taking Surveys';
    next.label = '23¢ 3 3 1 min 1 min Prodege Prodege';
    navigationDelay = 1000;
    readback = { title: 'Data Privacy', elements: [] };
    const survey = await click(next.label);
    assert.equal(Boolean(survey.isError), false);
    assert.match(survey.content[0].text, /Chrome changed to "Data Privacy"/);
    assert.deepEqual(calls, unconfirmedCalls);

    initialTitle = 'Surveys | Swagbucks - Google Chrome';
    next.label = 'Continue';
    const blocked = await click(next.label);
    assert.equal(blocked.isError, true);
    assert.match(blocked.content[0].text, /direct request in chat/);
    assert.deepEqual(calls, ['peekaboo__inspect_ui']);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
