'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const test = require('node:test');

test('SSE sessions accept requests until their connection closes', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'] });
  const { createSSEHandler } = require('../sse-handler');
  const logs = [];
  const handler = createSSEHandler({}, (line) => logs.push(line));
  const stream = new EventEmitter();
  const messages = [];
  stream.writeHead = () => {};
  stream.write = (text) => messages.push(text);
  handler.handleSSE({}, stream);
  const sessionId = messages[0].match(/sessionId=([^\n]+)/)[1];

  async function send(body) {
    const response = {
      status(code) { this.code = code; return this; },
      json() { this.headersSent = true; },
      end() { this.headersSent = true; },
    };
    await handler.handleMessages({ query: { sessionId }, body }, response);
    return response;
  }

  t.mock.timers.tick(5000);
  assert.equal(messages.at(-1), ': ping\n\n');
  t.mock.timers.tick(6 * 60 * 1000 - 5000);
  assert.ok(messages.some((line) => line === ': ping\n\n'));
  assert.equal((await send({ id: 1, method: 'ping' })).code, 202);
  assert.deepEqual(JSON.parse(messages.at(-1).slice('data: '.length)), {
    jsonrpc: '2.0', id: 1, result: {},
  });
  assert.equal((await send({ id: 2, method: 'tools/call' })).code, 202);
  assert.equal(JSON.parse(messages.at(-1).slice('data: '.length)).error.code, -32602);

  stream.emit('close');
  assert.equal((await send({ id: 3, method: 'ping' })).code, 404);
  assert.deepEqual(logs, [
    'MCP SSE stream 1 opened on /sse',
    'MCP SSE stream 1 closed after 360000 ms',
  ]);
});
