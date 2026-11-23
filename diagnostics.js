'use strict';

/**
 * Request metadata for the local operator log.
 * Counts and tool names only. No query string, body, prompt, or account header.
 */

const { AsyncLocalStorage } = require('async_hooks');

const requestStore = new AsyncLocalStorage();
const recent = [];
const MAX_RECENT = 200;

function safeToken(value) {
  return String(value || '').replace(/[^A-Za-z0-9_.:-]/g, '').slice(0, 64);
}

function requestPath(req) {
  const raw = String((req && req.path) || '/').split('?')[0];
  if (raw.length > 1 && raw.endsWith('/')) return raw.slice(0, -1);
  return raw || '/';
}

function toolNamesFromList(tools) {
  if (!Array.isArray(tools)) return [];
  const names = [];
  for (const tool of tools) {
    const name = safeToken(tool && (tool.function?.name || tool.name));
    if (name) names.push(name);
  }
  return names;
}

function chatRequestTools(body) {
  let parsed;
  try {
    parsed = JSON.parse(Buffer.isBuffer(body) ? body.toString('utf8') : String(body || ''));
  } catch (_) {
    return { request_tools: 'unparsed' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { request_tools: 'unparsed' };
  }
  const results = Array.isArray(parsed.messages) ? parsed.messages.filter((message) => message?.role === 'tool') : [];
  const followup = {
    tool_results: results.length,
    tool_result_chars: results.reduce((total, message) => total + (typeof message.content === 'string' ? message.content.length : 0), 0),
  };
  if (!Object.prototype.hasOwnProperty.call(parsed, 'tools')) {
    return { request_tools: 'absent', ...followup };
  }
  if (!Array.isArray(parsed.tools)) return { request_tools: 'invalid' };
  const names = toolNamesFromList(parsed.tools);
  return { request_tools: parsed.tools.length, request_tool_names: names };
}

function ndjsonToolCalls() {
  let pending = '';
  const names = [];
  let answerChars = 0;
  let reasoningChars = 0;
  let finishReason = '';
  let done = false;
  const collect = (calls) => {
    if (!Array.isArray(calls)) return;
    for (const call of calls) {
      const name = safeToken(call && (call.function?.name || call.name));
      if (name) names.push(name);
    }
  };
  const takeLine = (line) => {
    let payload = String(line || '').trim();
    if (payload.startsWith('data:')) payload = payload.slice(5).trim();
    if (!payload) return;
    if (payload === '[DONE]') {
      done = true;
      return;
    }
    let obj;
    try { obj = JSON.parse(payload); } catch (_) { return; }
    collect(obj && obj.message && obj.message.tool_calls);
    collect(obj && obj.tool_calls);
    if (obj && Array.isArray(obj.choices)) {
      for (const choice of obj.choices) {
        const output = choice?.delta || choice?.message;
        if (typeof output?.content === 'string') answerChars += output.content.length;
        const reasoning = output?.reasoning ?? output?.reasoning_content;
        if (typeof reasoning === 'string') reasoningChars += reasoning.length;
        if (['stop', 'length', 'tool_calls', 'content_filter'].includes(choice?.finish_reason)) finishReason = choice.finish_reason;
        collect(choice && choice.delta && choice.delta.tool_calls);
        collect(choice && choice.message && choice.message.tool_calls);
      }
    }
  };
  return {
    push(chunk) {
      pending += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk || '');
      if (pending.length > 1024 * 1024) pending = pending.slice(-64 * 1024);
      let index = pending.indexOf('\n');
      while (index >= 0) {
        takeLine(pending.slice(0, index));
        pending = pending.slice(index + 1);
        index = pending.indexOf('\n');
      }
    },
    finish() {
      if (pending.trim()) takeLine(pending.trim());
      pending = '';
      return {
        response_tool_calls: names.length, response_tool_names: names.slice(),
        answer_chars: answerChars, reasoning_chars: reasoningChars, finish_reason: finishReason, stream_done: Number(done),
      };
    },
  };
}

function format(entry) {
  const method = safeToken(entry.method).toUpperCase() || 'UNKNOWN';
  const path = requestPath({ path: entry.path });
  const status = Number.isInteger(entry.status) ? String(entry.status) : '0';
  const parts = [`[diag] ${method} ${path} ${status}`];
  if (entry.tools !== undefined) parts.push(`tools=${entry.tools}`);
  if (Array.isArray(entry.tool_names) && entry.tool_names.length) {
    parts.push(`names=${entry.tool_names.map(safeToken).filter(Boolean).join(',')}`);
  }
  if (entry.tool) parts.push(`tool=${safeToken(entry.tool)}`);
  if (entry.dispatched !== undefined) parts.push(`dispatched=${entry.dispatched ? 1 : 0}`);
  if (entry.is_error !== undefined) parts.push(`is_error=${entry.is_error ? 1 : 0}`);
  if (entry.request_tools !== undefined) parts.push(`request_tools=${safeToken(entry.request_tools)}`);
  if (Array.isArray(entry.request_tool_names) && entry.request_tool_names.length) {
    parts.push(`request_tool_names=${entry.request_tool_names.map(safeToken).filter(Boolean).join(',')}`);
  }
  if (entry.response_tool_calls !== undefined) parts.push(`response_tool_calls=${entry.response_tool_calls}`);
  if (Array.isArray(entry.response_tool_names) && entry.response_tool_names.length) {
    parts.push(`response_tool_names=${entry.response_tool_names.map(safeToken).filter(Boolean).join(',')}`);
  }
  if (entry.chrome_route) parts.push(`chrome_route=${safeToken(entry.chrome_route)}`);
  for (const key of ['tool_results', 'tool_result_chars', 'answer_chars', 'reasoning_chars', 'stream_done',
    'last_user_text_chars', 'last_user_is_tail', 'max_output_tokens', 'direct_tool_allowed', 'direct_text_reply']) {
    if (Number.isSafeInteger(entry[key])) parts.push(`${key}=${entry[key]}`);
  }
  if (entry.finish_reason) parts.push(`finish_reason=${safeToken(entry.finish_reason)}`);
  return parts.join(' ');
}

function record(entry) {
  const line = format(entry);
  recent.push(line);
  if (recent.length > MAX_RECENT) recent.shift();
  return line;
}

function snapshot() {
  return recent.slice();
}

function reset() {
  recent.length = 0;
}

function runWithRequest(diag, fn) {
  return requestStore.run(diag, fn);
}

function noteToolAttempt(fields) {
  const diag = requestStore.getStore();
  if (!diag) return;
  if (fields.tool) diag.tool = safeToken(fields.tool);
  if (fields.dispatched !== undefined) diag.dispatched = fields.dispatched ? 1 : 0;
  if (fields.is_error !== undefined) diag.is_error = fields.is_error ? 1 : 0;
}

module.exports = {
  safeToken,
  requestPath,
  chatRequestTools,
  ndjsonToolCalls,
  format,
  record,
  snapshot,
  reset,
  runWithRequest,
  noteToolAttempt,
};
