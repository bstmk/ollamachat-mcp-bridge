'use strict';

/**
 * server.js
 * MCP-to-HTTP bridge for OllamaChat.
 *
 * Listens on loopback only. Every HTTP, SSE, and Streamable HTTP path is
 * gated by bridge-policy.json. Tailscale Serve is the supported remote path:
 * the iOS app sends a URL and no bearer token, and Serve attaches identity
 * headers. Configuration and custom-tool routes cannot mutate the process.
 */

const express = require('express');
const fs = require('fs');
const { homedir } = require('node:os');
const path = require('path');
const { execFile } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');

const { McpManager } = require('./mcp-manager');
const { createSSEHandler } = require('./sse-handler');
const { createStreamableHandler } = require('./streamable-handler');
const {
  PolicyError,
  assertLoopbackHost,
  authorizeHttp,
  defaultPolicy,
  loadPolicyFile,
  toolAllowed,
  narrowedInputSchema,
  prepareToolCall,
  presentToolResult,
  blockedAppTarget,
  authorizeForegroundTypeWindow,
} = require('./security-policy');
const { createDirectChromeAction, proxyOllama } = require('./ollama-proxy');
const { runSurveyAnswer, runSurveyContinue, runSurveyQuestion, runSurveyZip, selectChromeOption } = require('./chrome-option');
const diagnostics = require('./diagnostics');
const { createSurveyMemory } = require('./survey-memory');
const { classifySurveyIntent } = require('./survey-intent');

function parseArgs() {
  const args = process.argv.slice(2);
  const result = {};
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--config' && args[i + 1]) result.config = args[++i];
    if (args[i] === '--port' && args[i + 1]) result.port = parseInt(args[++i], 10);
    if (args[i] === '--host' && args[i + 1]) result.host = args[++i];
  }
  return result;
}

function ts() {
  return new Date().toISOString();
}

function log(msg) {
  console.log(`[${ts()}] [server] ${msg}`);
}

function logError(msg, err) {
  console.error(`[${ts()}] [server] ERROR: ${msg}`, err ? err.stack || err.message || err : '');
}

const CHROME_TOOL = {
  name: 'open_url_in_chrome',
  description: 'Open an HTTP or HTTPS URL in Google Chrome on the Mac when the user asks to visit a website. Include the scheme, using HTTPS for a bare hostname.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['url'],
    properties: { url: { type: 'string', maxLength: 8192, description: 'Absolute HTTP or HTTPS URL.' } },
  },
};

const CHROME_INSPECTION = {
  name: 'inspect_chrome_window',
  description: 'Read the current Google Chrome tab to answer questions about what is on screen or find an item to open. Call with {} for a fresh inspection. To open the first item in a list, find the matching item nearest the top and pass its complete label to click_chrome_control.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: { fresh: { type: 'boolean', const: true, description: 'Optional. Chrome is always inspected fresh.' } },
  },
};

const CHROME_CLICK = {
  name: 'click_chrome_control',
  description: 'Click one requested control in Google Chrome by its complete label from inspect_chrome_window. For a Qualtrics or Swagbucks survey answer choice, use select_chrome_option. Never substitute Next or another control for a requested choice. The tool checks Chrome after an unconfirmed click. Tell the user what the tool verified, then wait for their next instruction.',
  inputSchema: {
    type: 'object', additionalProperties: false, required: ['label'],
    properties: { label: { type: 'string', minLength: 1, maxLength: 200, description: 'Complete control label copied verbatim from inspect_chrome_window.' } },
  },
};

const CHROME_OPTION = {
  name: 'select_chrome_option',
  description: 'Select the exact radio option the user names on Qualtrics or Swagbucks, or an exact checkbox choice on Swagbucks. Report the result and wait for the user to ask before advancing.',
  inputSchema: {
    ...CHROME_CLICK.inputSchema,
    properties: { label: { ...CHROME_CLICK.inputSchema.properties.label, description: 'The exact option text the user chose.' } },
  },
};

function chromeLabel(args) {
  const label = args?.label;
  return typeof label === 'string' && label.trim() && label.length <= 200 &&
    !/[\x00-\x1f\x7f]/.test(label) && Object.keys(args).length === 1 ? label.trim() : null;
}

function freshChromeObservation(inspection, windowId) {
  const meta = inspection?._meta;
  if (inspection?.isError || meta?.used_cache !== false || meta.target_receipt?.window_id !== windowId) return null;
  return meta;
}

function chromeClickTarget(inspection, windowId, label) {
  const meta = freshChromeObservation(inspection, windowId);
  if (!meta || typeof meta.snapshot_id !== 'string' || !Array.isArray(meta.ui_elements)) return null;
  const exact = label.toLowerCase();
  const matches = meta.ui_elements.filter((element) =>
    [element?.label, element?.title].some((name) => typeof name === 'string' && name.trim().toLowerCase() === exact));
  if (matches.length !== 1 || matches[0].is_actionable !== true || matches[0].is_enabled !== true) return null;
  return { on: matches[0].id, snapshot: meta.snapshot_id, wait_for: 0 };
}

function chromeClickMessage(text, isError = false) {
  return { content: [{ type: 'text', text }], isError };
}

function surveyQuestionMessage(page, remembered) {
  if (page.textEntry) {
    if (/^what is your zip code\??$/i.test(page.question)) {
      return `Current question: ${page.question}\n\nWhat 5-digit ZIP code should I enter?`;
    }
    return `Current question: ${page.question}\n\nEnter your answer and advance in Chrome. Would you like me to read the next question when you’re done?`;
  }
  const choices = page.choices.map((choice) => `- ${choice}`).join('\n');
  const multiple = page.multiple ? 'This question allows more than one choice.\n\n' : '';
  const recall = remembered ? `You previously selected ${JSON.stringify(remembered)}. Reply with that choice to reuse it.\n\n` : '';
  return `${recall}${multiple}Current question: ${page.question}\n\n${choices}\n\nWhich option would you like me to select?`;
}

function surveyOptionSelected(result) {
  return ['selected', 'already_selected', 'checkbox_selected', 'checkbox_already_selected'].includes(result);
}

function chromeWindowTitle(inspection) {
  const text = inspection?.content?.find((item) => item?.type === 'text')?.text;
  return text?.match(/^Window: ([^\r\n]+)/m)?.[1].trim().slice(0, 200);
}

function chromeClickReadback(before, after, windowId) {
  const meta = freshChromeObservation(after, windowId);
  if (meta && meta.target_receipt.pid === before._meta.target_receipt.pid &&
      typeof meta.snapshot_id === 'string' && meta.snapshot_id !== before._meta.snapshot_id) {
    const needsAnswer = Array.isArray(meta.ui_elements) && meta.ui_elements.some((element) =>
      [element?.label, element?.title, element?.value].some((text) =>
        typeof text === 'string' && /^please answer this question\.?$/i.test(text.trim())));
    if (needsAnswer) {
      return chromeClickMessage('Chrome shows “Please answer this question.” Ask the user to answer in Chrome before continuing.');
    }
    const previousTitle = chromeWindowTitle(before);
    const currentTitle = chromeWindowTitle(after);
    if (previousTitle && currentTitle && currentTitle !== previousTitle) {
      return chromeClickMessage(`Chrome changed to ${JSON.stringify(currentTitle)} after the click.`);
    }
  }
  return chromeClickMessage('The click may have reached Chrome. I could not verify that the page advanced. Check the page before requesting another click.', true);
}

function findChromeWindow(runFile, command) {
  return new Promise((resolve) => {
    runFile(command, ['window', 'list', '--app', 'Google Chrome', '--no-remote', '--json'], { timeout: 10000 }, (error, stdout) => {
      if (error) return resolve(null);
      try {
        const inventory = JSON.parse(stdout);
        if (!inventory.success || inventory.data?.target_application_info?.bundle_id !== 'com.google.Chrome') return resolve(null);
        const windows = inventory.data.windows.filter((window) => window.is_key && window.is_on_screen &&
          window.observation_capability === 'combined_eligible');
        const id = windows.length === 1 ? windows[0].window_id : null;
        return resolve(Number.isInteger(id) && id > 0 && id <= 4294967295 ? id : null);
      } catch {
        return resolve(null);
      }
    });
  });
}

function validateChromeUrl(args) {
  const input = args?.url;
  if (!args || Object.keys(args).length !== 1 || typeof input !== 'string' ||
      input.length > 8192 || !/^https?:\/\/[^/]/i.test(input) || /[\s\x00-\x1f\x7f\\]/u.test(input)) return null;
  try {
    const url = new URL(input);
    if (!url.hostname || url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}


// ─── Generic app controls (non-Chrome) ──────────────────────────────────────
// Peekaboo click/type need a fresh snapshot of one exact window. These tools
// resolve the named app's single eligible window, inspect it fresh, and pass
// that snapshot to one single click or one literal type call.

const APP_INSPECT = {
  name: 'inspect_app_window',
  description: 'Read the controls and text in the front window of one named Mac app other than Google Chrome (for example Calculator). Use it to find the exact control labels for click_app_control.',
  inputSchema: {
    type: 'object', additionalProperties: false, required: ['app'],
    properties: { app: { type: 'string', minLength: 1, maxLength: 100, description: 'Application name, for example Calculator.' } },
  },
};

const APP_CLICK = {
  name: 'click_app_control',
  description: 'Click one control once in a named Mac app other than Google Chrome, by its exact label (for example app Calculator, label 7, Add, Equals, All Clear). The tool inspects the window first; if the label is not found it lists the available labels. Launch the app first with peekaboo__app if it is not open.',
  inputSchema: {
    type: 'object', additionalProperties: false, required: ['app', 'label'],
    properties: {
      app: { type: 'string', minLength: 1, maxLength: 100, description: 'Application name, for example Calculator.' },
      label: { type: 'string', minLength: 1, maxLength: 200, description: 'Exact control label, title, or identifier.' },
    },
  },
};

const APP_TYPE = {
  name: 'type_in_app',
  description: 'Type literal text into the front window of a named Mac app other than Google Chrome (for example app Calculator, text 12+3=). Key-combination tokens are not supported.',
  inputSchema: {
    type: 'object', additionalProperties: false, required: ['app', 'text'],
    properties: {
      app: { type: 'string', minLength: 1, maxLength: 100, description: 'Application name, for example Calculator.' },
      text: { type: 'string', minLength: 1, maxLength: 500, description: 'Literal text to type.' },
    },
  },
};

const APP_LABEL_ALIASES = Object.freeze({
  '+': ['add', 'plus'], '-': ['subtract', 'minus'], '−': ['subtract', 'minus'],
  '*': ['multiply', 'times'], 'x': ['multiply', 'times'], '×': ['multiply', 'times'],
  '/': ['divide'], '÷': ['divide'], '=': ['equals', 'equal'], '.': ['decimal', 'point'],
  'c': ['clear', 'all clear'], 'ac': ['all clear', 'clear'], '%': ['percent'],
});

function appControlName(value) {
  if (typeof value !== 'string') return null;
  const app = value.trim();
  if (!app || app.length > 100 || /[\x00-\x1f\x7f:/\\]/.test(app)) return null;
  if (/^(frontmost|menubar|screen|all)$/i.test(app) || /^(google chrome|chrome|com\.google\.chrome)(\.app)?$/i.test(app)) return null;
  if (blockedAppTarget(app)) return null;
  return app;
}

function appArgs(args, keys) {
  return args && typeof args === 'object' && !Array.isArray(args) &&
    Object.keys(args).length === keys.length && keys.every((key) => typeof args[key] === 'string');
}

function findAppWindow(runFile, command, app) {
  return new Promise((resolve) => {
    runFile(command, ['window', 'list', '--app', app, '--no-remote', '--json'], { timeout: 10000 }, (error, stdout) => {
      if (error) return resolve(null);
      try {
        const inventory = JSON.parse(stdout);
        const info = inventory?.data?.target_application_info;
        if (!inventory.success || !info || blockedAppTarget(info.bundle_id || '') || blockedAppTarget(info.app_name || '') ||
            String(info.bundle_id || '').toLowerCase() === 'com.google.chrome') return resolve(null);
        let windows = (inventory.data.windows || []).filter((window) => window.is_on_screen &&
          window.observation_capability === 'combined_eligible' && (window.layer === undefined || window.layer === 0));
        if (windows.length > 1) windows = windows.filter((window) => window.is_key);
        const id = windows.length === 1 ? windows[0].window_id : null;
        if (!Number.isInteger(id) || id <= 0 || id > 4294967295) return resolve(null);
        return resolve({ windowId: id, appName: typeof info.app_name === 'string' ? info.app_name : app });
      } catch {
        return resolve(null);
      }
    });
  });
}

function freshAppObservation(inspection, windowId) {
  const meta = inspection?._meta;
  if (inspection?.isError || !meta || meta.used_cache !== false || meta.target_receipt?.window_id !== windowId) return null;
  if (typeof meta.snapshot_id !== 'string' || !meta.snapshot_id) return null;
  return meta;
}

function elementNames(element) {
  return [element?.label, element?.title, element?.identifier, element?.description]
    .filter((name) => typeof name === 'string' && name.trim()).map((name) => name.trim().toLowerCase());
}

function appClickTarget(meta, label) {
  if (!Array.isArray(meta.ui_elements)) return { error: 'none' };
  const usable = meta.ui_elements.filter((element) => element && typeof element.id === 'string' &&
    element.is_actionable === true && element.is_enabled !== false);
  const wanted = label.toLowerCase();
  let matches = usable.filter((element) => elementNames(element).includes(wanted));
  if (matches.length === 0 && APP_LABEL_ALIASES[wanted]) {
    for (const alias of APP_LABEL_ALIASES[wanted]) {
      matches = usable.filter((element) => elementNames(element).includes(alias));
      if (matches.length) break;
    }
  }
  if (matches.length === 1) return { on: matches[0].id, snapshot: meta.snapshot_id, wait_for: 0 };
  const labels = [...new Set(usable.map((element) => [element.label, element.title, element.identifier]
    .find((name) => typeof name === 'string' && name.trim())).filter(Boolean).map((name) => name.trim().slice(0, 40)))].slice(0, 60);
  return { error: matches.length > 1 ? 'ambiguous' : 'missing', labels };
}

function appMessage(text, isError = false) {
  return { content: [{ type: 'text', text }], isError };
}

// Peekaboo reports background accessibility clicks as dispatched_unverified.
// Read the same window again so the caller sees the resulting values.
async function appReadback(self, observed) {
  await delay(300);
  const after = await self.callTool('peekaboo__inspect_ui', {
    app_target: observed.target.appName, window_id: observed.target.windowId, include_elements: true,
  }).catch(() => null);
  const meta = freshAppObservation(after, observed.target.windowId);
  if (!meta || !Array.isArray(meta.ui_elements)) return ' The result could not be read back; inspect the app to check.';
  const values = meta.ui_elements.map((element) => element?.value)
    .filter((value) => typeof value === 'string' && value.trim()).map((value) => value.trim().slice(0, 80)).slice(0, 3);
  return values.length ? ` It now shows: ${values.map((value) => JSON.stringify(value)).join(', ')}.` : ' The window shows no value text.';
}

function guardManager(inner, policy, runFile = execFile) {
  const canInspectChrome = toolAllowed(policy, 'peekaboo__window') && toolAllowed(policy, 'peekaboo__inspect_ui');
  const canClickChrome = canInspectChrome && toolAllowed(policy, 'peekaboo__click');
  const canInspectApps = canInspectChrome;
  const canClickApps = canInspectApps && toolAllowed(policy, 'peekaboo__click');
  const canTypeApps = canInspectApps && toolAllowed(policy, 'peekaboo__type');
  async function inspectApp(self, args, keys) {
    const app = appArgs(args, keys) ? appControlName(args.app) : null;
    if (!app) return null;
    const target = await findAppWindow(runFile, policy.peekaboo.command, app);
    if (!target) return { app, error: appMessage(`No action was taken. Could not find one inspectable ${app} window. Make sure ${app} is open with one window showing and the Mac is unlocked.`, true) };
    const inspection = await self.callTool('peekaboo__inspect_ui', { app_target: target.appName, window_id: target.windowId, include_elements: true }).catch(() => null);
    const meta = freshAppObservation(inspection, target.windowId);
    if (!meta) return { app, error: appMessage(`No action was taken. ${app} could not be inspected fresh. Make sure the Mac is unlocked and try again.`, true) };
    return { app, target, inspection, meta };
  }
  return {
    getStatus() {
      return inner.getStatus();
    },
    async getTools() {
      const tools = await inner.getTools();
      const allowed = tools.filter((tool) => tool && toolAllowed(policy, tool.name)).map((tool) => {
        const bare = String(tool.name || '').split('__').pop();
        const schema = narrowedInputSchema(bare, policy);
        if (bare === 'window') {
          return { ...tool, inputSchema: schema, description: 'List Google Chrome windows and exact window IDs. Use action list and app Google Chrome. For page controls in the current tab, use inspect_chrome_window, which resolves the window automatically.' };
        }
        if (bare === 'app' && policy.allowAppQuit) {
          return { ...tool, inputSchema: schema, description: (policy.peekaboo.args.includes('--allow-foreground') ? 'Launch one named Mac app, or quit one named Mac app normally. Launch may bring its window forward. For quit, supply the application name or bundle ID. Force quit and bulk quit are unavailable.' : 'Check an already-running app with launch, or quit one named Mac app normally. For quit, supply the application name or bundle ID. Force quit and bulk quit are unavailable.') };
        }
        return schema ? { ...tool, inputSchema: schema } : tool;
      });
      if (policy.allowChromeNavigation) allowed.push(CHROME_TOOL);
      if (canInspectChrome && allowed.some((tool) => tool.name === 'peekaboo__inspect_ui')) allowed.unshift(CHROME_INSPECTION);
      const clickIndex = allowed.findIndex((tool) => tool.name === 'peekaboo__click');
      if (canClickChrome && clickIndex !== -1 && allowed.includes(CHROME_INSPECTION)) {
        allowed.splice(clickIndex, 1);
        allowed.splice(1, 0, CHROME_OPTION, CHROME_CLICK);
      }
      if (canInspectApps && allowed.includes(CHROME_INSPECTION)) {
        allowed.push(APP_INSPECT);
        if (canClickApps) allowed.push(APP_CLICK);
        if (canTypeApps && allowed.some((tool) => tool.name === 'peekaboo__type')) allowed.push(APP_TYPE);
      }
      return allowed.map((tool) => (tool.name === 'peekaboo__type' && allowed.includes(APP_TYPE)
        ? { ...tool, description: 'Low-level typing that needs a Snapshot ID from a fresh inspection. To type into a named app such as Calculator, use type_in_app instead.' }
        : tool));
    },
    async getToolsOpenAI() {
      const tools = await this.getTools();
      return tools.map((tool) => ({
        type: 'function',
        function: {
          name: tool.name,
          description: tool.description,
          parameters: tool.inputSchema,
        },
      }));
    },
    async callTool(name, args) {
      if (name === APP_INSPECT.name || name === APP_CLICK.name || name === APP_TYPE.name) {
        const allowedNow = name === APP_INSPECT.name ? canInspectApps : name === APP_CLICK.name ? canClickApps : canTypeApps;
        const keys = name === APP_INSPECT.name ? ['app'] : name === APP_CLICK.name ? ['app', 'label'] : ['app', 'text'];
        const extraOk = name === APP_INSPECT.name ||
          (name === APP_CLICK.name && appArgs(args, keys) && args.label.trim() && args.label.length <= 200 && !/[\x00-\x1f\x7f]/.test(args.label)) ||
          (name === APP_TYPE.name && appArgs(args, keys) && args.text.length > 0 && args.text.length <= 500 && !/[{}\x00-\x1f\x7f]/.test(args.text));
        if (!allowedNow || !extraOk || !appArgs(args, keys) || !appControlName(args.app)) {
          diagnostics.noteToolAttempt({ tool: name, dispatched: 0, is_error: true });
          throw Object.assign(new Error('Tool denied'), { statusCode: 403, denied: true });
        }
        const observed = await inspectApp(this, args, keys);
        if (observed.error) {
          diagnostics.noteToolAttempt({ tool: name, dispatched: 0, is_error: true });
          return observed.error;
        }
        if (name === APP_INSPECT.name) {
          diagnostics.noteToolAttempt({ tool: name, dispatched: 1, is_error: false });
          const content = (observed.inspection.content || []).filter((item) => item?.type === 'text');
          return { content: content.length ? content : [{ type: 'text', text: `${observed.app} was inspected.` }], isError: false };
        }
        if (name === APP_CLICK.name) {
          const label = args.label.trim();
          const target = appClickTarget(observed.meta, label);
          if (target.error) {
            diagnostics.noteToolAttempt({ tool: name, dispatched: 0, is_error: true });
            const list = target.labels && target.labels.length ? ` Available labels: ${target.labels.join(', ')}.` : '';
            return appMessage(`No click was sent. ${target.error === 'ambiguous' ? 'More than one' : 'No'} enabled control in ${observed.app} matches ${JSON.stringify(label)}.${list}`, true);
          }
          const result = await this.callTool('peekaboo__click', target).catch(() => null);
          const outcome = result?._meta;
          const refused = !result || (outcome?.state === 'refused' && outcome.mutation_dispatched === false);
          diagnostics.noteToolAttempt({ tool: name, dispatched: refused ? 0 : 1, is_error: Boolean(refused || result.isError) });
          if (refused) return appMessage(`Peekaboo refused the click in ${observed.app} before sending input.`, true);
          if (result.isError && outcome?.mutation_dispatched !== true) return appMessage(`The click on ${JSON.stringify(label)} in ${observed.app} was not confirmed. Inspect the app before trying again.`, true);
          return appMessage(`Clicked ${JSON.stringify(label)} once in ${observed.app}.${await appReadback(this, observed)}`);
        }
        // Peekaboo's background typing follows the app's own keyboard focus, which
        // apps like Calculator do not expose. Type into the exact window the
        // bridge just resolved, in the foreground, when the policy allows it.
        const foreground = policy.peekaboo.args.includes('--allow-foreground') &&
          authorizeForegroundTypeWindow(observed.target.windowId);
        const typeArgs = foreground
          ? { text: args.text, window_id: observed.target.windowId, foreground: true }
          : { text: args.text, snapshot: observed.meta.snapshot_id };
        const result = await this.callTool('peekaboo__type', typeArgs).catch(() => null);
        const outcome = result?._meta;
        const refused = !result || (outcome?.state === 'refused' && outcome.mutation_dispatched === false);
        diagnostics.noteToolAttempt({ tool: name, dispatched: refused ? 0 : 1, is_error: Boolean(refused || result.isError) });
        if (refused) return appMessage(`Peekaboo refused typing in ${observed.app} before sending input.`, true);
        if (result.isError && outcome?.mutation_dispatched !== true) return appMessage(`Typing in ${observed.app} was not confirmed. Inspect the app before trying again.`, true);
        return appMessage(`Typed ${args.text.length} characters in ${observed.app}.${await appReadback(this, observed)}`);
      }
      if (name === CHROME_OPTION.name) {
        const label = chromeLabel(args);
        if (!canClickChrome || !label) {
          diagnostics.noteToolAttempt({ tool: name, dispatched: 0, is_error: true });
          throw Object.assign(new Error('Tool denied'), { statusCode: 403, denied: true });
        }
        const windowId = await findChromeWindow(runFile, policy.peekaboo.command);
        if (windowId === null) {
          diagnostics.noteToolAttempt({ tool: name, dispatched: 0, is_error: true });
          return chromeClickMessage('No choice was selected. Open the intended survey page in Chrome.', true);
        }
        const inspection = await this.callTool('peekaboo__inspect_ui', { app_target: 'Google Chrome', window_id: windowId });
        const title = freshChromeObservation(inspection, windowId) && chromeWindowTitle(inspection);
        if (!title) {
          diagnostics.noteToolAttempt({ tool: name, dispatched: 0, is_error: true });
          return chromeClickMessage('No choice was selected. The current Chrome page could not be verified.', true);
        }
        const outcome = await selectChromeOption(runFile, title, label);
        const selected = surveyOptionSelected(outcome);
        diagnostics.noteToolAttempt({ tool: name,
          dispatched: ['selected', 'checkbox_selected', 'unconfirmed'].includes(outcome), is_error: !selected });
        if (selected) return chromeClickMessage(`The ${outcome.startsWith('checkbox_') ? 'checkbox' : 'radio'} option ${JSON.stringify(label)} is selected.`);
        if (outcome === 'unavailable' || outcome === 'wrong_page') {
          return chromeClickMessage('No choice was selected. The current Qualtrics or Swagbucks page needs one visible, enabled radio option with that exact label.', true);
        }
        return chromeClickMessage('Chrome did not confirm the selection. Check the page before asking to try again.', true);
      }
      if (name === CHROME_CLICK.name) {
        const label = chromeLabel(args);
        if (!canClickChrome || !label) {
          diagnostics.noteToolAttempt({ tool: name, dispatched: 0, is_error: true });
          throw Object.assign(new Error('Tool denied'), { statusCode: 403, denied: true });
        }
        const windowId = await findChromeWindow(runFile, policy.peekaboo.command);
        if (windowId === null) {
          diagnostics.noteToolAttempt({ tool: name, dispatched: 0, is_error: true });
          return chromeClickMessage('No click was sent. There is no inspectable Chrome window. Unlock the Mac if needed and select the intended Chrome tab.', true);
        }
        const inspectArgs = { app_target: 'Google Chrome', window_id: windowId, include_elements: true };
        const before = await this.callTool('peekaboo__inspect_ui', inspectArgs);
        if (/^Surveys\s*\|\s*Swagbucks(?: - Google Chrome)?$/i.test(chromeWindowTitle(before) || '')) {
          diagnostics.noteToolAttempt({ tool: name, dispatched: 0, is_error: true });
          return chromeClickMessage('Advancing this survey requires a direct request in chat, such as “Next” or “Continue”.', true);
        }
        const target = chromeClickTarget(before, windowId, label);
        if (!target) {
          diagnostics.noteToolAttempt({ tool: name, dispatched: 0, is_error: true });
          return chromeClickMessage('No click was sent. Could not find one enabled control with that exact label in the current Chrome window. Inspect Chrome to see the available controls.', true);
        }
        let result = await this.callTool('peekaboo__click', target).catch(() => null);
        const outcome = result?._meta;
        if (outcome?.state === 'refused' && outcome.mutation_dispatched === false) {
          result = chromeClickMessage('Peekaboo refused the click before sending input. Check the current Chrome window before asking to try again.', true);
        } else if (!result || result.isError || outcome?.state !== 'confirmed_change') {
          // A delivered click can be reported as unconfirmed. Verify with
          // read-only observations of the same window.
          const surveyCard = /^AttaPoll\b/i.test(chromeWindowTitle(before) || '') &&
            /[$¢£€]/.test(label) && /\b\d+\s*min\b/i.test(label);
          await delay(surveyCard ? 5000 : 350);
          const after = await this.callTool('peekaboo__inspect_ui', inspectArgs).catch(() => null);
          result = chromeClickReadback(before, after, windowId);
          const navigation = /^(?:next|continue|begin|start)(?: survey)?$/i.test(label);
          if (result.isError && navigation && freshChromeObservation(after, windowId)) {
            // The old page can still be visible while the destination loads.
            await delay(750);
            const settled = await this.callTool('peekaboo__inspect_ui', inspectArgs).catch(() => null);
            result = chromeClickReadback(before, settled, windowId);
          }
        }
        diagnostics.noteToolAttempt({ tool: name, dispatched: 1, is_error: Boolean(result.isError) });
        return result;
      }
      if (name === CHROME_INSPECTION.name) {
        if (!canInspectChrome || !args || typeof args !== 'object' || Array.isArray(args) ||
            Object.keys(args).some((key) => key !== 'fresh') ||
            (Object.hasOwn(args, 'fresh') && ![true, 'true', 'True'].includes(args.fresh))) {
          diagnostics.noteToolAttempt({ tool: name, dispatched: 0, is_error: true });
          throw Object.assign(new Error('Tool denied'), { statusCode: 403, denied: true });
        }
        const windowId = await findChromeWindow(runFile, policy.peekaboo.command);
        let result = { content: [{ type: 'text', text: 'Could not identify one inspectable Chrome window. Unlock the Mac if needed and select the intended Chrome tab.' }], isError: true };
        if (windowId !== null) {
          result = await this.callTool('peekaboo__inspect_ui', { app_target: 'Google Chrome', window_id: windowId });
        }
        diagnostics.noteToolAttempt({ tool: name, dispatched: windowId !== null, is_error: Boolean(result.isError) });
        return result;
      }
      if (name === CHROME_TOOL.name) {
        const url = policy.allowChromeNavigation && validateChromeUrl(args);
        if (!url) {
          diagnostics.noteToolAttempt({ tool: name, dispatched: 0, is_error: true });
          throw Object.assign(new Error('Tool denied'), { statusCode: 403, denied: true });
        }
        const error = await new Promise((resolve) => {
          runFile('/usr/bin/open', ['-a', '/Applications/Google Chrome.app', '-u', url], { timeout: 10000 }, resolve);
        });
        diagnostics.noteToolAttempt({ tool: name, dispatched: 1, is_error: Boolean(error) });
        return {
          content: [{ type: 'text', text: error ? 'macOS could not confirm the Chrome open request.' : 'Requested that Chrome open the URL.' }],
          isError: Boolean(error),
        };
      }
      let prepared;
      try {
        prepared = prepareToolCall(policy, name, args || {});
      } catch (err) {
        diagnostics.noteToolAttempt({ tool: name, dispatched: 0, is_error: true });
        throw err;
      }
      const result = await inner.callTool(prepared.name, prepared.args);
      const presented = presentToolResult(prepared.bare, result);
      diagnostics.noteToolAttempt({
        tool: prepared.name,
        dispatched: 1,
        is_error: Boolean(presented && presented.isError),
      });
      return presented;
    },
    startAll() {
      return inner.startAll();
    },
    stopAll() {
      return inner.stopAll();
    },
  };
}

function forbid(res, status, reason) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json({ error: status === 404 ? 'Not found' : 'Forbidden', reason });
}

function createApp(options = {}) {
  const policy = options.policy || defaultPolicy();
  const inner = options.manager || new McpManager({}, policy);
  const manager = guardManager(inner, policy, options.runFile);
  const canSelectChrome = ['window', 'inspect_ui', 'click'].every((tool) => toolAllowed(policy, `peekaboo__${tool}`));
  const memory = options.surveyMemory;
  const surveyPage = async () => {
    const inspection = await manager.callTool(CHROME_INSPECTION.name, {});
    const title = !inspection.isError && chromeWindowTitle(inspection);
    return title ? runSurveyQuestion(options.runFile || execFile, title) : null;
  };
  const chromeAction = canSelectChrome && createDirectChromeAction(async (action, label, expectedPage, login, allowAutoAdvance) => {
    if (action === 'auto_on' || action === 'auto_off') {
      if (!memory) return chromeClickMessage('Survey auto-advance is unavailable.', true);
      const enabled = action === 'auto_on';
      memory.setAutoAdvance(login, enabled);
      return chromeClickMessage(enabled
        ? 'Auto-advance is on for single-choice survey answers. I’ll wait for “Next” on checkbox and text questions.'
        : 'Auto-advance is off. I’ll wait before moving to the next question.');
    }
    if (action === 'forget') {
      if (!memory) return chromeClickMessage('Survey answer memory is unavailable.', true);
      try {
        memory.forget(login);
        return chromeClickMessage('I cleared your saved survey answers.');
      } catch {
        return chromeClickMessage('I could not clear your saved survey answers.', true);
      }
    }
    const ask = (page) => {
      let remembered;
      try { remembered = memory?.recall(login, page); } catch {}
      return surveyQuestionMessage(page, remembered);
    };
    const autoAdvance = allowAutoAdvance && memory?.autoAdvanceEnabled(login);
    if (action === 'select' && !autoAdvance) return manager.callTool(CHROME_OPTION.name, { label });
    const inspection = await manager.callTool(CHROME_INSPECTION.name, {});
    const title = !inspection.isError && chromeWindowTitle(inspection);
    if (!title) return chromeClickMessage('Chrome could not be inspected.', true);
    const runFile = options.runFile || execFile;
    if (action === 'select') {
      const page = await runSurveyQuestion(runFile, title);
      const matches = page?.choices?.filter((choice) => choice.toLowerCase() === label.toLowerCase());
      if (matches?.length !== 1) return manager.callTool(CHROME_OPTION.name, { label });
      action = 'answer';
      label = matches[0];
      expectedPage = page;
    }
    if (action === 'zip') {
      if (!toolAllowed(policy, 'peekaboo__type')) return chromeClickMessage('Entering a ZIP code is unavailable.', true);
      const result = await runSurveyZip(runFile, title, label);
      diagnostics.noteToolAttempt({ tool: 'peekaboo__type', dispatched: result === 'entered' || result === 'unconfirmed', is_error: result !== 'entered' });
      if (result === 'entered') return chromeClickMessage('I entered your ZIP code. Ready to advance? Reply “Continue” when you’re ready.');
      return chromeClickMessage('I could not verify a ZIP entry in Chrome. Would you like me to read the current question?', true);
    }
    if (action === 'answer') {
      const result = await runSurveyAnswer(runFile, title, expectedPage, label);
      const selected = surveyOptionSelected(result);
      diagnostics.noteToolAttempt({ tool: CHROME_OPTION.name,
        dispatched: ['selected', 'checkbox_selected', 'unconfirmed'].includes(result), is_error: !selected });
      if (selected) {
        let status = '';
        try { memory?.save(login, expectedPage, label); } catch { status = ' I could not save this answer for future surveys.'; }
        const confirmation = `I selected ${JSON.stringify(label)}.${status}`;
        if (autoAdvance && !expectedPage.multiple && !result.startsWith('checkbox_')) {
          const advanced = await navigate('click', JSON.stringify(label), expectedPage);
          return chromeClickMessage(`${confirmation}\n\n${advanced.content[0].text}`, advanced.isError);
        }
        const next = result.startsWith('checkbox_')
          ? `You can select another choice or say “Click Continue” when ready.\n\n${surveyQuestionMessage(expectedPage)}`
          : 'Ready to continue?';
        return chromeClickMessage(`${confirmation} ${next}`);
      }
      if (result === 'question_changed') return chromeClickMessage('Chrome shows a different survey question. Ask for the current question before choosing an answer.', true);
      return chromeClickMessage('Chrome could not verify that choice was selected. Check the current question before trying again.', true);
    }
    if (action === 'question') {
      const page = await runSurveyQuestion(runFile, title);
      return page ? chromeClickMessage(ask(page))
        : chromeClickMessage(`Chrome is on ${JSON.stringify(title)}. I could not identify a current Swagbucks question with choices.`, true);
    }
    return navigate(action, label, expectedPage);

    async function navigate(operation, confirmedLabel, page) {
      const previous = operation === 'click' ? await runSurveyQuestion(runFile, title) : null;
      const result = await runSurveyContinue(runFile, title, operation, confirmedLabel, page);
      diagnostics.noteToolAttempt({ tool: operation === 'click' ? CHROME_CLICK.name : CHROME_INSPECTION.name,
        dispatched: operation === 'click' && ['clicked', 'unconfirmed'].includes(result),
        is_error: ['unavailable', 'wrong_page', 'unconfirmed', 'answer_required', 'selection_changed', 'disabled'].includes(result) });
      if (result === 'clicked') {
        await delay(900);
        const after = await manager.callTool(CHROME_INSPECTION.name, {}).catch(() => null);
        const afterTitle = !after?.isError && chromeWindowTitle(after);
        const next = afterTitle && await runSurveyQuestion(runFile, afterTitle);
        diagnostics.noteToolAttempt({ tool: CHROME_CLICK.name, dispatched: 1, is_error: false });
        const opening = 'I clicked Continue once on the Swagbucks survey.';
        if (next && JSON.stringify(next) !== JSON.stringify(previous)) {
          return chromeClickMessage(`${opening}\n\n${ask(next)}`);
        }
        if (afterTitle && afterTitle !== title) return chromeClickMessage(`${opening} Chrome now shows ${JSON.stringify(afterTitle)}.`);
        return chromeClickMessage(`${opening} The next question is still unverified.`);
      }
      if (result === 'enabled_below') return chromeClickMessage('Continue is enabled below the visible part of the Swagbucks survey.');
      if (result === 'enabled_on_page') return chromeClickMessage('Continue is enabled on the Swagbucks survey.');
      if (result === 'answer_required' || result === 'selection_changed') {
        const question = previous ? `\n\n${ask(previous)}` : '';
        const status = result === 'selection_changed' ? 'The selected answer changed. Which answer should I use?' : 'Choose an answer before continuing.';
        return chromeClickMessage(`${status}${question}`, true);
      }
      if (result === 'disabled' || result.startsWith('disabled_')) return chromeClickMessage('I found Continue on the Swagbucks survey. It is disabled.', result === 'disabled');
      if (result === 'unconfirmed') return chromeClickMessage('Chrome did not confirm the action. Check the survey before asking again.', true);
      return chromeClickMessage(operation === 'click' ? 'No click was sent. I need the current Swagbucks survey with an answer selected and one enabled Continue button.'
        : 'I could not identify a unique Continue button on the current Swagbucks survey.', true);
    }
  });
  const openUpstream = options.openUpstream;
  const app = express();

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.locals.diag = {};
    diagnostics.runWithRequest(res.locals.diag, () => {
    res.on('finish', () => {
      log(diagnostics.record({
        method: req.method,
        path: diagnostics.requestPath(req),
        status: res.statusCode,
        ...res.locals.diag,
      }));
    });
    const decision = authorizeHttp(policy, req);
    if (!decision.ok) return forbid(res, decision.status, decision.reason);
    if (decision.route === 'mutation') return forbid(res, 403, 'forbidden_configuration');
    if (decision.route === 'ollama-denied') return forbid(res, 403, 'forbidden_ollama');
    if (decision.route === 'ollama-disabled') return forbid(res, 404, 'ollama_disabled');
    if (decision.route === 'unknown') return forbid(res, 404, 'not_found');
    if (decision.route === 'ollama') {
      return proxyOllama(req, res, {
        ...(openUpstream ? { openUpstream } : {}),
        inspectChrome: () => manager.callTool(CHROME_INSPECTION.name, {}),
        ...(chromeAction ? { chromeAction: (messages, action, label, page, allowAutoAdvance) =>
          chromeAction(decision.login, messages, action, label, page, allowAutoAdvance) } : {}),
        ...(chromeAction && options.classifySurveyIntent ? { surveyPage, classifySurveyIntent: options.classifySurveyIntent } : {}),
        onDiagnostic(meta) { Object.assign(res.locals.diag, meta); },
      });
    }
    return next();
    });
  });
  app.use(express.json({ limit: '256kb' }));

  app.get('/health', (_req, res) => {
    const servers = manager.getStatus();
    const allOk = Object.values(servers).every((state) => state === 'connected');
    res.status(allOk ? 200 : 207).json({
      status: allOk ? 'ok' : 'degraded',
      servers,
    });
  });

  app.get('/tools', async (_req, res) => {
    try {
      const tools = await manager.getTools();
      res.locals.diag.tools = tools.length;
      res.locals.diag.tool_names = tools.map((tool) => tool.name);
      res.json({ tools });
    } catch (err) {
      logError('GET /tools failed', err);
      res.status(500).json({ error: 'Failed to retrieve tools' });
    }
  });

  app.get('/tools/openai', async (_req, res) => {
    try {
      const tools = await manager.getToolsOpenAI();
      res.locals.diag.tools = tools.length;
      res.locals.diag.tool_names = tools.map((tool) => tool.function && tool.function.name);
      res.json(tools);
    } catch (err) {
      logError('GET /tools/openai failed', err);
      res.status(500).json({ error: 'Failed to retrieve OpenAI tools' });
    }
  });

  app.post('/call', async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ error: 'Bad request', detail: 'JSON object required' });
    }
    const { name, arguments: args } = body;
    if (typeof name === 'string') res.locals.diag.tool = name;
    if (!name || typeof name !== 'string') {
      return res.status(400).json({
        error: 'Bad request',
        detail: 'Body must include "name" (string) field',
      });
    }
    if (args !== undefined && (typeof args !== 'object' || args === null || Array.isArray(args))) {
      return res.status(400).json({ error: 'Bad request', detail: '"arguments" must be an object' });
    }
    try {
      const result = await manager.callTool(name, args || {});
      return res.json(result);
    } catch (err) {
      if (err.denied) {
        return res.status(403).json({ error: 'Tool denied', isError: true });
      }
      const statusCode = err.statusCode || 500;
      logError(`POST /call failed`, err);
      return res.status(statusCode).json({
        error: statusCode === 403 ? 'Tool denied' : 'Tool call failed',
        isError: true,
      });
    }
  });

  const sse = createSSEHandler(manager, log);
  app.get('/sse', sse.handleSSE);
  app.post('/messages', sse.handleMessages);

  const streamable = createStreamableHandler(manager);
  app.post('/mcp', streamable.handlePost);
  app.get('/mcp', (req, res) => {
    const accept = req.get('accept') || '';
    const requestsSSE = accept.split(',').some((range) =>
      range.split(';', 1)[0].trim().toLowerCase() === 'text/event-stream') && req.accepts('text/event-stream');
    const version = req.get('mcp-protocol-version');
    const session = req.get('mcp-session-id');
    const resume = req.get('last-event-id');
    // A legacy probe can reuse the configured URL without changing HTTP POST.
    if (requestsSSE && (!version || version === '2024-11-05') && !session && !resume) {
      return sse.handleSSE(req, res);
    }
    log(`MCP GET declined: sse=${Boolean(requestsSSE)} protocol=${Boolean(version)} session=${Boolean(session)} resume=${Boolean(resume)}`);
    return streamable.handleGet(req, res);
  });
  app.delete('/mcp', streamable.handleDelete);

  app.use((err, _req, res, _next) => {
    if (err && (err.type === 'entity.parse.failed' || err.type === 'entity.too.large')) {
      return res.status(400).json({ error: 'Bad request' });
    }
    logError('Unhandled express error', err);
    return res.status(500).json({ error: 'Internal server error' });
  });

  return { app, policy, manager, inner };
}

function listenHttp(app, options = {}) {
  const host = assertLoopbackHost(options.host === undefined ? '127.0.0.1' : options.host);
  const port = options.port === undefined ? 3100 : options.port;
  if (typeof port !== 'number' || !Number.isInteger(port) || port < 0 || port > 65535) {
    throw new PolicyError('port must be an integer from 0 to 65535');
  }
  return new Promise((resolve, reject) => {
    const server = app.listen(port, host);
    const onError = (err) => {
      server.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve(server);
    };
    server.once('error', onError);
    server.once('listening', onListening);
  });
}

function resolvePolicy(policyPath) {
  if (fs.existsSync(policyPath)) return loadPolicyFile(policyPath);
  if (process.env.BRIDGE_POLICY || process.argv.includes('--config')) {
    throw new PolicyError(`Policy file not found: ${policyPath}`);
  }
  log(`No policy file at ${policyPath} — fail-closed defaults (no logins, Peekaboo disabled)`);
  return defaultPolicy();
}

function setupShutdown(manager, server) {
  const shutdown = (signal) => {
    log(`${signal} received — shutting down`);
    manager.stopAll();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

async function main() {
  const cli = parseArgs();
  const policyPath = cli.config || process.env.BRIDGE_POLICY || path.join(__dirname, 'bridge-policy.json');
  log('MCP-to-HTTP bridge starting');
  log(`Policy: ${policyPath}`);

  const policy = resolvePolicy(policyPath);
  if (cli.port) policyStrictPort(policy, cli.port);
  const host = assertLoopbackHost(cli.host || policy.bindHost);
  const port = cli.port || policy.port;

  const surveyMemory = createSurveyMemory(path.join(homedir(), 'Library', 'Application Support', 'OllamaChatBridge', 'survey-memory'));
  const { app, manager } = createApp({ policy, surveyMemory, classifySurveyIntent });
  await manager.startAll();

  const server = await listenHttp(app, { host, port });
  const bound = server.address();
  log(`HTTP server listening on ${bound.address}:${bound.port}`);
  log('Remote access is only via a private Tailscale Serve proxy to this loopback port.');
  setupShutdown(manager, server);
}

function policyStrictPort(policy, port) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new PolicyError('Refusing --port value');
  }
  return policy;
}

if (require.main === module) {
  main().catch((err) => {
    logError('Fatal startup error', err);
    process.exit(1);
  });
}

module.exports = {
  createApp,
  listenHttp,
  guardManager,
  resolvePolicy,
  parseArgs,
};
