const test = require('node:test');
const assert = require('node:assert');
process.env.NEBIUS_API_KEY = 'test-only';
const { callNebius } = require('../server.js');

test('calls Token Factory and returns live telemetry shape', async () => {
  let url;
  const fake = async (u, opts) => {
    url = u;
    assert.match(opts.headers.Authorization, /^Bearer /);
    return { ok: true, json: async () => ({ model: 'm', usage: { completion_tokens: 50 }, choices: [{ message: { content: 'Q1?' } }] }) };
  };
  const out = await callNebius({ role: 'Dev', topic: 'React' }, fake);
  assert.equal(url, 'https://api.tokenfactory.nebius.com/v1/chat/completions');
  assert.equal(out.text, 'Q1?');
  assert.equal(out.telemetry.model, 'm');
  assert.ok(out.telemetry.latencyMs >= 0);
});

test('surfaces Nebius errors', async () => {
  await assert.rejects(() => callNebius({ role: 'x', topic: 'y' }, async () => ({ ok: false, status: 500 })));
});
