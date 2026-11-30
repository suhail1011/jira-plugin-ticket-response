// Orchestration with injected I/O, so the whole flow can be tested without Forge.
import {
  adfToText,
  buildAdfComment,
  buildCql,
  buildMessages,
  parseCompletion,
  parseConfluenceResults,
} from './lib.js';

/**
 * Handle one "issue created" event.
 * @param {object} issue Jira issue from the Forge event.
 * @param {object} deps  { requestConfluence, requestJira, fetch, config, logger }
 * @returns {Promise<{status: string, pages?: number}>}
 */
export async function handleIssue(issue, deps) {
  const { requestConfluence, requestJira, fetch, config, logger = console } = deps;
  const issueKey = issue?.key;
  const summary = issue?.fields?.summary || '';
  const description = adfToText(issue?.fields?.description);

  if (!issueKey) return { status: 'skipped:no-key' };
  if (!summary && !description) return { status: 'skipped:empty' };
  if (!config.apiKey || !config.endpoint || !config.model) {
    logger.error('Missing LANGDOCK_API_KEY, LANGDOCK_ENDPOINT or LANGDOCK_MODEL; skipping.');
    return { status: 'skipped:not-configured' };
  }

  const pages = await searchConfluence(summary, description, { requestConfluence, config, logger });
  const reply = await complete(buildMessages(summary, description, pages, config), { fetch, config });
  if (!reply) {
    logger.warn(`LLM returned no text for ${issueKey}; not commenting.`);
    return { status: 'skipped:no-reply', pages: pages.length };
  }

  const response = await requestJira(`/rest/api/3/issue/${encodeURIComponent(issueKey)}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ body: buildAdfComment(reply, pages) }),
  });
  if (!response.ok) {
    throw new Error(`Jira comment failed with ${response.status}: ${await response.text()}`);
  }
  return { status: 'commented', pages: pages.length };
}

async function searchConfluence(summary, description, { requestConfluence, config, logger }) {
  const cql = buildCql(summary, description, config);
  const path = `/wiki/rest/api/content/search?cql=${encodeURIComponent(cql)}&limit=${config.maxPages}&expand=body.storage`;
  const response = await requestConfluence(path, { headers: { Accept: 'application/json' } });
  if (!response.ok) {
    logger.warn(`Confluence search failed with ${response.status}; continuing without docs.`);
    return [];
  }
  return parseConfluenceResults(await response.json(), config);
}

async function complete(messages, { fetch, config }) {
  const response = await fetch(config.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey}` },
    body: JSON.stringify({ model: config.model, messages, temperature: config.temperature }),
  });
  if (!response.ok) {
    throw new Error(`LLM request failed with ${response.status}: ${await response.text()}`);
  }
  return parseCompletion(await response.json());
}
