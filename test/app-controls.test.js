'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

const { normalizePolicy, prepareToolCall } = require('../security-policy');
const { guardManager } = require('../server');

function setup({ tools = ['window', 'inspect_ui', 'click', 'type', 'app'], windows, appInfo, elements, clickMeta, args } = {}) {
  const active = normalizePolicy({
    policyVersion: 1,
    allowGuiControls: true,
    peekaboo: { enabled: true, tools, ...(args ? { command: '/opt/homebrew/bin/peekaboo', args } : {}) },
  });
  const calls = [];
  const execs = [];
  const meta = {
    used_cache: false,
    snapshot_id: 'snap-1',
    target_receipt: { window_id: 77 },
    ui_elements: elements || [
      { id: 'e7', label: '7', is_actionable: true, is_enabled: true },
      { id: 'eadd', label: 'Add', is_actionable: true, is_enabled: true },
      { id: 'eeq', label: 'Equals', is_actionable: true, is_enabled: true },
      { id: 'eoff', label: 'Off', is_actionable: true, is_enabled: false },
      { id: 'etext', label: 'Display', is_actionable: false },
    ],
  };
  const manager = {
    async getTools() {
      return tools.map((tool) => ({ name: 'peekaboo__' + tool, description: tool }));
    },
    async callTool(name, args) {
      calls.push({ name, args });
      if (name === 'peekaboo__inspect_ui') return { content: [{ type: 'text', text: 'Window: Calculator' }], _meta: meta };
      return { isError: Boolean(clickMeta && clickMeta.isError), _meta: clickMeta || { state: 'confirmed_change' } };
    },
  };
  const guarded = guardManager(manager, active, (command, args, _options, cb) => {
    execs.push({ command, args });
    cb(null, JSON.stringify({
      success: true,
      data: {
        target_application_info: appInfo || { app_name: 'Calculator', bundle_id: 'com.apple.calculator' },
        windows: windows || [{ window_id: 77, is_on_screen: true, is_key: true, layer: 0, observation_capability: 'combined_eligible' }],
      },
    }));
  });
  return { guarded, calls, execs, meta };
}

test('app controls are listed only when window, inspect, and click/type are allowlisted', async () => {
  const full = (await setup().guarded.getTools()).map((tool) => tool.name);
  assert.ok(full.includes('inspect_app_window'));
  assert.ok(full.includes('click_app_control'));
  assert.ok(full.includes('type_in_app'));
  assert.ok(!full.includes('peekaboo__click'));
  const readOnly = (await setup({ tools: ['window', 'inspect_ui'] }).guarded.getTools()).map((tool) => tool.name);
  assert.ok(readOnly.includes('inspect_app_window'));
  assert.ok(!readOnly.includes('click_app_control'));
  assert.ok(!readOnly.includes('type_in_app'));
  const none = (await setup({ tools: ['image', 'click', 'type'] }).guarded.getTools()).map((tool) => tool.name);
  assert.ok(!none.some((name) => name.endsWith('_app_window') || name.endsWith('_app_control') || name === 'type_in_app'));
});

test('click_app_control sends one single click with the fresh snapshot of the exact window', async () => {
  const { guarded, calls, execs } = setup();
  const result = await guarded.callTool('click_app_control', { app: 'Calculator', label: '7' });
  assert.equal(result.isError, false);
  assert.deepEqual(execs[0].args, ['window', 'list', '--app', 'Calculator', '--no-remote', '--json']);
  const inspect = { name: 'peekaboo__inspect_ui', args: { app_target: 'Calculator', window_id: 77, fresh: true, include_elements: true } };
  assert.deepEqual(calls, [inspect, { name: 'peekaboo__click', args: { on: 'e7', snapshot: 'snap-1', wait_for: 0 } }, inspect]);
  calls.length = 0;
  assert.equal((await guarded.callTool('click_app_control', { app: 'Calculator', label: '+' })).isError, false);
  assert.equal((await guarded.callTool('click_app_control', { app: 'Calculator', label: '=' })).isError, false);
  assert.deepEqual(calls.filter((call) => call.name === 'peekaboo__click').map((call) => call.args.on), ['eadd', 'eeq']);
});

test('click_app_control refuses missing, disabled, ambiguous, and stale targets without clicking', async () => {
  const ctx = setup();
  const clicks = () => ctx.calls.filter((call) => call.name === 'peekaboo__click').length;
  const missing = await ctx.guarded.callTool('click_app_control', { app: 'Calculator', label: '9' });
  assert.equal(missing.isError, true);
  assert.match(missing.content[0].text, /Available labels: 7, Add, Equals\.$/);
  assert.equal((await ctx.guarded.callTool('click_app_control', { app: 'Calculator', label: 'Off' })).isError, true);
  ctx.meta.ui_elements.push({ id: 'e7b', label: '7', is_actionable: true, is_enabled: true });
  assert.equal((await ctx.guarded.callTool('click_app_control', { app: 'Calculator', label: '7' })).isError, true);
  ctx.meta.ui_elements.pop();
  ctx.meta.target_receipt.window_id = 78;
  assert.equal((await ctx.guarded.callTool('click_app_control', { app: 'Calculator', label: '7' })).isError, true);
  ctx.meta.target_receipt.window_id = 77;
  ctx.meta.used_cache = true;
  assert.equal((await ctx.guarded.callTool('click_app_control', { app: 'Calculator', label: '7' })).isError, true);
  assert.equal(clicks(), 0);
  const twoWindows = setup({ windows: [
    { window_id: 77, is_on_screen: true, is_key: true, observation_capability: 'combined_eligible' },
    { window_id: 79, is_on_screen: true, is_key: true, observation_capability: 'combined_eligible' },
  ] });
  assert.equal((await twoWindows.guarded.callTool('click_app_control', { app: 'Calculator', label: '7' })).isError, true);
  assert.equal(twoWindows.calls.length, 0);
  const locked = setup({ windows: [{ window_id: 77, is_on_screen: true, observation_capability: 'unknown' }] });
  assert.match((await locked.guarded.callTool('click_app_control', { app: 'Calculator', label: '7' })).content[0].text, /unlocked/);
  assert.equal(locked.calls.length, 0);
});

test('app controls deny Chrome, Terminal and scripting apps, odd targets, and extra arguments', async () => {
  const { guarded, calls, execs } = setup();
  const denied = [
    ['click_app_control', { app: 'Terminal', label: '7' }],
    ['click_app_control', { app: 'iTerm2', label: '7' }],
    ['click_app_control', { app: 'Script Editor', label: 'Run' }],
    ['type_in_app', { app: 'Shortcuts', text: 'x' }],
    ['click_app_control', { app: 'Google Chrome', label: 'Next' }],
    ['click_app_control', { app: 'frontmost', label: '7' }],
    ['click_app_control', { app: 'PID:123', label: '7' }],
    ['click_app_control', { app: '/Applications/Calculator.app', label: '7' }],
    ['click_app_control', { app: 'Calculator', label: '7', double: true }],
    ['click_app_control', { app: 'Calculator', label: '7', coords: '1,1' }],
    ['click_app_control', { app: 'Calculator' }],
    ['type_in_app', { app: 'Calculator', text: '{cmd}q' }],
    ['type_in_app', { app: 'Calculator', text: 'a\nb' }],
    ['type_in_app', { app: 'Calculator', text: '' }],
    ['inspect_app_window', { app: 'Calculator', window_id: 5 }],
  ];
  for (const [name, args] of denied) await assert.rejects(guarded.callTool(name, args), { denied: true }, `${name} ${JSON.stringify(args)}`);
  assert.equal(calls.length, 0);
  assert.equal(execs.length, 0);
  const terminal = setup({ appInfo: { app_name: 'Terminal', bundle_id: 'com.apple.Terminal' } });
  assert.equal((await terminal.guarded.callTool('click_app_control', { app: 'Calc', label: '7' })).isError, true);
  assert.equal(terminal.calls.length, 0);
  assert.throws(() => prepareToolCall(normalizePolicy({ policyVersion: 1, allowGuiControls: true,
    peekaboo: { enabled: true, tools: ['inspect_ui'] } }), 'peekaboo__inspect_ui', { app_target: 'Terminal', window_id: 3 }), { denied: true });
});

test('type_in_app types literal text once with the fresh snapshot', async () => {
  const { guarded, calls } = setup();
  const result = await guarded.callTool('type_in_app', { app: 'Calculator', text: '12+3=' });
  assert.equal(result.isError, false);
  assert.deepEqual(calls.filter((call) => call.name === 'peekaboo__type'), [{ name: 'peekaboo__type', args: { text: '12+3=', snapshot: 'snap-1' } }]);
  const refused = setup({ clickMeta: { state: 'refused', mutation_dispatched: false } });
  assert.equal((await refused.guarded.callTool('type_in_app', { app: 'Calculator', text: '1' })).isError, true);
});

test('inspect_app_window is read-only and returns only text content', async () => {
  const { guarded, calls } = setup();
  const result = await guarded.callTool('inspect_app_window', { app: 'Calculator' });
  assert.deepEqual(result, { content: [{ type: 'text', text: 'Window: Calculator' }], isError: false });
  assert.deepEqual(calls.map((call) => call.name), ['peekaboo__inspect_ui']);
});

test('a dispatched but unverified background click counts as sent once and reads back the display', async () => {
  const ctx = setup({ clickMeta: { isError: true, state: 'dispatched_unverified', mutation_dispatched: true } });
  ctx.meta.ui_elements.push({ id: 'edit', label: 'Edit field', value: '9', is_actionable: false });
  const result = await ctx.guarded.callTool('click_app_control', { app: 'Calculator', label: '=' });
  assert.equal(result.isError, false);
  assert.match(result.content[0].text, /Clicked "=" once in Calculator\. It now shows: "9"\./);
  assert.equal(ctx.calls.filter((call) => call.name === 'peekaboo__click').length, 1);
  const notSent = setup({ clickMeta: { isError: true, state: 'failed', mutation_dispatched: false } });
  assert.equal((await notSent.guarded.callTool('click_app_control', { app: 'Calculator', label: '7' })).isError, true);
});

test('with --allow-foreground, type_in_app types into only the window the bridge just resolved', async () => {
  const ctx = setup({ args: ['mcp', '--allow-foreground'], windows: [{ window_id: 91, is_on_screen: true, is_key: true, observation_capability: 'combined_eligible' }] });
  ctx.meta.target_receipt.window_id = 91;
  const result = await ctx.guarded.callTool('type_in_app', { app: 'Calculator', text: '12+3=' });
  assert.equal(result.isError, false);
  assert.deepEqual(ctx.calls.filter((call) => call.name === 'peekaboo__type'),
    [{ name: 'peekaboo__type', args: { text: '12+3=', window_id: 91, foreground: true } }]);
  const active = normalizePolicy({ policyVersion: 1, allowGuiControls: true,
    peekaboo: { enabled: true, command: '/opt/homebrew/bin/peekaboo', args: ['mcp', '--allow-foreground'], tools: ['type'] } });
  assert.throws(() => prepareToolCall(active, 'peekaboo__type', { text: 'x', window_id: 12345, foreground: true }), { denied: true });
  assert.throws(() => prepareToolCall(active, 'peekaboo__type', { text: '{cmd}q', window_id: 91, foreground: true }), { denied: true });
  assert.throws(() => prepareToolCall(active, 'peekaboo__type', { text: 'x', app: 'Terminal', foreground: true }), { denied: true });
  const background = normalizePolicy({ policyVersion: 1, allowGuiControls: true,
    peekaboo: { enabled: true, command: '/opt/homebrew/bin/peekaboo', args: ['mcp'], tools: ['type'] } });
  assert.throws(() => prepareToolCall(background, 'peekaboo__type', { text: 'x', window_id: 91, foreground: true }), { denied: true });
});
