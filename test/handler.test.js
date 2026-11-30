import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleIssue } from '../src/handler.js';
import { loadConfig } from '../src/lib.js';

const config = loadConfig({
  LANGDOCK_API_KEY: 'test-key',
  LANGDOCK_ENDPOINT: 'https://llm.example/v1/chat/completions',
  LANGDOCK_MODEL: 'test-model',
});

const silent = { error() {}, warn() {}, log() {} };

const json = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
  text: async () => JSON.stringify(body),
});

const issue = {
  key: 'IT-42',
  fields: {
    summary: 'Cannot connect to VPN',
    description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Error 809' }] }] },
  },
};

function makeDeps(overrides = {}) {
  const calls = { confluence: [], jira: [], fetch: [] };
  const deps = {
    config,
    logger: silent,
    requestConfluence: async (path) => {
      calls.confluence.push(path);
      return json({
        _links: { base: 'https://acme.atlassian.net/wiki' },
        results: [{ title: 'VPN setup', _links: { webui: '/pages/1' }, body: { storage: { value: '<p>Use the new client.</p>' } } }],
      });
    },
    fetch: async (url, options) => {
      calls.fetch.push({ url, body: JSON.parse(options.body) });
      return json({ choices: [{ message: { content: 'Please install the new VPN client.' } }] });
    },
    requestJira: async (path, options) => {
      calls.jira.push({ path, body: JSON.parse(options.body) });
      return json({ id: '1' }, 201);
    },
    ...overrides,
  };
  return { deps, calls };
}

test('searches Confluence, calls the LLM and posts a comment', async () => {
  const { deps, calls } = makeDeps();
  const result = await handleIssue(issue, deps);

  assert.deepEqual(result, { status: 'commented', pages: 1 });
  assert.match(decodeURIComponent(calls.confluence[0]), /text ~ "Cannot connect to VPN Error 809"/);
  assert.equal(calls.fetch[0].body.model, 'test-model');
  assert.equal(calls.jira[0].path, '/rest/api/3/issue/IT-42/comment');
  const adf = calls.jira[0].body.body;
  assert.equal(adf.content[0].content[0].text, 'Please install the new VPN client.');
  assert.ok(adf.content.some((n) => n.type === 'bulletList'));
});

test('continues without docs when Confluence search fails', async () => {
  const { deps, calls } = makeDeps({ requestConfluence: async () => json({}, 500) });
  const result = await handleIssue(issue, deps);
  assert.deepEqual(result, { status: 'commented', pages: 0 });
  assert.match(calls.fetch[0].body.messages[1].content, /No relevant pages were found/);
});

test('does not comment when the LLM returns no text', async () => {
  const { deps, calls } = makeDeps({ fetch: async () => json({ choices: [] }) });
  const result = await handleIssue(issue, deps);
  assert.equal(result.status, 'skipped:no-reply');
  assert.equal(calls.jira.length, 0);
});

test('throws when the LLM request fails', async () => {
  const { deps } = makeDeps({ fetch: async () => json({ error: 'rate limited' }, 429) });
  await assert.rejects(handleIssue(issue, deps), /LLM request failed with 429/);
});

test('throws when posting the Jira comment fails', async () => {
  const { deps } = makeDeps({ requestJira: async () => json({ error: 'forbidden' }, 403) });
  await assert.rejects(handleIssue(issue, deps), /Jira comment failed with 403/);
});

test('skips unconfigured installs and empty issues', async () => {
  const { deps, calls } = makeDeps({ config: loadConfig({}) });
  assert.equal((await handleIssue(issue, deps)).status, 'skipped:not-configured');
  assert.equal(calls.confluence.length, 0);

  const { deps: deps2 } = makeDeps();
  assert.equal((await handleIssue({ key: 'IT-1', fields: {} }, deps2)).status, 'skipped:empty');
  assert.equal((await handleIssue({}, deps2)).status, 'skipped:no-key');
});
