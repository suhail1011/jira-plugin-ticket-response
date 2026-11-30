# IT Ticket Response: RAG for Jira

[![CI](https://github.com/suhail1011/jira-plugin-ticket-response/actions/workflows/ci.yml/badge.svg)](https://github.com/suhail1011/jira-plugin-ticket-response/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

An Atlassian Forge app that answers new Jira tickets automatically. When an issue is created, it retrieves matching pages from a Confluence space, asks an LLM to draft a reply grounded in those pages, and posts it as a comment with links to the sources.

It works with any OpenAI-compatible chat completions endpoint (Langdock, Azure OpenAI, OpenAI, a self-hosted vLLM or Ollama gateway).

## How it works

```mermaid
flowchart LR
    A[Issue created in Jira] -->|Forge trigger| B[handleIssue]
    B --> C[CQL search in Confluence space]
    C --> D[Top pages, cleaned and truncated]
    D --> E[LLM: grounded reply<br/>or not IT's responsibility]
    E --> F[ADF comment on the issue<br/>with source links]
```

1. **Trigger:** `avi:jira:created:issue` fires for every new issue.
2. **Retrieve:** the issue summary and description become a CQL full-text query against one Confluence space (top `MAX_PAGES` results, each cut to `MAX_PAGE_CHARS`).
3. **Generate:** the issue and pages are sent to the LLM inside delimited `<issue>` / `<documentation>` blocks. The system prompt marks them as untrusted data, which reduces prompt injection from ticket text.
4. **Respond:** the reply is posted as an Atlassian Document Format comment, followed by inline cards for the source pages. If the ticket isn't IT's job, the comment says so and suggests who to contact.

Failures are contained: if Confluence search fails, the app answers without documentation. If the LLM returns nothing, it doesn't comment. Errors are logged to `forge logs`.

## Project layout

| Path | Purpose |
| --- | --- |
| `src/index.js` | Forge entry point; wires `@forge/api` into the handler |
| `src/handler.js` | Orchestration (retrieve → generate → comment) with injected I/O |
| `src/lib.js` | Pure helpers: config, ADF ↔ text, CQL, prompt, response parsing |
| `test/` | Unit and end-to-end tests with mocked Jira, Confluence and LLM |
| `manifest.yml` | Forge trigger, scopes and egress permissions |

## Setup

Prerequisites: Node.js 18+, the [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/), admin access to a Jira and Confluence Cloud site, and an LLM endpoint with an API key.

```bash
npm install -g @forge/cli
forge login
forge register          # writes your app ID into manifest.yml
npm install

forge variables set --encrypt LANGDOCK_API_KEY  <api-key>
forge variables set --encrypt LANGDOCK_ENDPOINT https://<host>/v1/chat/completions
forge variables set LANGDOCK_MODEL <model-name>
forge variables set CONFLUENCE_SPACE "IT SERVICE DELIVERY"   # optional
```

Then replace `https://placeholder.langdock.com` under `permissions.external.fetch.backend` in `manifest.yml` with your LLM host, and deploy:

```bash
forge deploy
forge install           # pick your Jira site
```

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `LANGDOCK_API_KEY` | — | Bearer token for the LLM endpoint (required) |
| `LANGDOCK_ENDPOINT` | — | OpenAI-compatible `/chat/completions` URL (required) |
| `LANGDOCK_MODEL` | — | Model name (required) |
| `CONFLUENCE_SPACE` | `IT SERVICE DELIVERY` | Space key or name to search |
| `MAX_PAGES` | `5` | Pages passed to the LLM |
| `MAX_PAGE_CHARS` | `2000` | Characters kept per page |

## Development

```bash
npm test                # node:test, no extra dependencies
forge tunnel            # run locally against your site
forge logs              # inspect production runs
```

## Ideas for extension

- Restrict to certain issue types (e.g. only *Service Request*) at the top of `handleIssue`.
- Swap CQL keyword search for embedding search over a vector index for better recall.
- Auto-assign to the IT queue when the model judges the ticket in scope.

## License

[MIT](LICENSE)
