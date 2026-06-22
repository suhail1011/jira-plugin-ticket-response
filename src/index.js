import { requestConfluence, requestJira, fetch } from '@forge/api';

const LANGDOCK_API_KEY = process.env.LANGDOCK_API_KEY;
const LANGDOCK_ENDPOINT = process.env.LANGDOCK_ENDPOINT;
const LANGDOCK_MODEL = process.env.LANGDOCK_MODEL;

const CONFLUENCE_SPACE = 'IT SERVICE DELIVERY';
const MAX_PAGES = 5;
const MAX_PAGE_CHARS = 2000;

function adfToText(node) {
  if (!node) return '';
  if (node.type === 'text') return node.text || '';
  if (node.content) return node.content.map(adfToText).join(' ');
  return '';
}

function stripHtml(html) {
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function buildCql(summary, description) {
  const raw = [summary, description]
    .join(' ')
    .replace(/["\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
  return `space = "${CONFLUENCE_SPACE}" AND text ~ "${raw}" ORDER BY relevance DESC`;
}

async function searchConfluence(summary, description) {
  const cql = buildCql(summary, description);
  const path = `/wiki/rest/api/content/search?cql=${encodeURIComponent(cql)}&limit=${MAX_PAGES}&expand=body.storage`;

  const response = await requestConfluence(path);
  if (!response.ok) return [];

  const data = await response.json();
  const baseUrl = data._links?.base || '';

  return (data.results || []).map(page => ({
    title: page.title,
    url: `${baseUrl}${page._links?.webui || ''}`,
    content: stripHtml(page.body?.storage?.value || '').slice(0, MAX_PAGE_CHARS),
  }));
}

async function callLangdock(summary, description, pages) {
  const docsContext = pages.length > 0
    ? pages.map((p, i) => `--- Page ${i + 1}: "${p.title}" ---\n${p.content}`).join('\n\n')
    : 'No relevant pages were found in the IT SERVICE DELIVERY Confluence space.';

  const prompt = `You are an IT helpdesk assistant responding to a newly created Jira issue on behalf of the IT department.

Issue Summary: ${summary}
Issue Description: ${description}

Relevant Confluence documentation from the IT SERVICE DELIVERY space:
${docsContext}

Instructions:
- If IT is responsible and the documentation contains relevant guidance or a solution, provide a clear and concise summary of the steps or information needed to resolve the issue. Be professional and formal.
- If this issue clearly does not fall under IT's responsibility, write a polite, formal comment explaining that, and suggest the reporter contact the appropriate team if you can reasonably infer who that is.
- Do not include URLs or source links in your response — they will be appended automatically.
- Respond with only the comment text, no preamble.`;

  const response = await fetch(LANGDOCK_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${LANGDOCK_API_KEY}`,
    },
    body: JSON.stringify({
      model: LANGDOCK_MODEL,
      messages: [{ role: 'user', content: prompt }],
      temperature: 0.2,
    }),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Langdock error ${response.status}: ${err}`);
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content?.trim() || 'Unable to generate a response at this time.';
}

function buildAdfComment(text, pages) {
  const content = [
    {
      type: 'paragraph',
      content: [{ type: 'text', text }],
    },
  ];

  if (pages.length > 0) {
    content.push({
      type: 'paragraph',
      content: [{ type: 'text', text: 'Relevant documentation:', marks: [{ type: 'strong' }] }],
    });

    content.push({
      type: 'bulletList',
      content: pages.map(page => ({
        type: 'listItem',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'inlineCard', attrs: { url: page.url } }],
          },
        ],
      })),
    });
  }

  return { version: 1, type: 'doc', content };
}

async function postComment(issueKey, text, pages) {
  await requestJira(`/rest/api/3/issue/${issueKey}/comment`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: buildAdfComment(text, pages) }),
  });
}

export async function run(event) {
  const issue = event.issue;
  const issueKey = issue.key;
  const summary = issue.fields?.summary || '';
  const description = adfToText(issue.fields?.description);

  try {
    const pages = await searchConfluence(summary, description);
    const commentText = await callLangdock(summary, description, pages);
    await postComment(issueKey, commentText, pages);
  } catch (err) {
    console.error(`Failed to process issue ${issueKey}:`, err);
  }
}
