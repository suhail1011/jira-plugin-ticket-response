# IT Ticket Response — Jira Forge App

A Jira Cloud Forge app that automatically responds to new issues by searching the **IT SERVICE DELIVERY** Confluence space and posting a comment with relevant guidance.

## How it works

1. A new issue is created in your Jira project.
2. The app searches the IT SERVICE DELIVERY Confluence space using the issue summary and description as keywords.
3. The top matching pages are passed to an LLM (Langdock) which determines whether IT is responsible and drafts a response.
4. A comment is posted on the issue:
   - **IT is responsible**: a summary of the relevant guidance, plus links to the source Confluence pages.
   - **Not IT's responsibility**: a polite, formal comment explaining that and suggesting the appropriate contact.

## Prerequisites

- [Node.js](https://nodejs.org/) v18+
- [Atlassian Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/)
- An Atlassian Cloud account with admin access to your Jira and Confluence sites
- A Langdock account with an API key, endpoint URL, and model name

## Setup

### 1. Install the Forge CLI

```bash
npm install -g @forge/cli
```

### 2. Log in

```bash
forge login
```

### 3. Register the app

This generates a unique app ID and updates `manifest.yml` automatically.

```bash
forge register
```

### 4. Install dependencies

```bash
npm install
```

### 5. Set your Langdock secrets

```bash
forge variables set LANGDOCK_API_KEY your-api-key --encrypt
forge variables set LANGDOCK_ENDPOINT https://your-langdock-endpoint/v1/chat/completions --encrypt
forge variables set LANGDOCK_MODEL your-model-name --encrypt
```

### 6. Update the external fetch domain in `manifest.yml`

Replace the placeholder domain with your actual Langdock domain:

```yaml
permissions:
  external:
    fetch:
      backend:
        - https://your-actual-langdock-domain.com   # replace this
```

### 7. Deploy the app

```bash
forge deploy
```

### 8. Install the app on your Jira site

```bash
forge install
```

Select your Jira Cloud site when prompted. The app will be active immediately — any new issue created in the selected project will trigger the automation.

## Updating the app

After making code changes, redeploy with:

```bash
forge deploy
```

No reinstall is needed for code-only changes.

## Viewing logs

```bash
forge logs
```

## Next steps

- [ ] **Replace the Langdock placeholders** — add your real API key, endpoint, and model name using `forge variables set`, and update the domain in `manifest.yml`.
- [ ] **Run `forge register`** — this replaces the placeholder app ID in `manifest.yml` with a real one tied to your Atlassian account.
- [ ] **Tune the prompt** — the system prompt in `src/index.js` (`callLangdock`) can be adjusted to better match your team's tone or the structure of your Confluence docs.
- [ ] **Adjust the search scope** — `MAX_PAGES` (default: 5) and `MAX_PAGE_CHARS` (default: 2000 chars per page) in `src/index.js` control how much Confluence content is passed to the LLM. Increase if responses feel shallow; decrease to reduce cost.
- [ ] **Scope to specific issue types** — currently triggers on all issue types. To limit to e.g. Service Requests only, add a check at the top of `run()`: `if (issue.fields?.issuetype?.name !== 'Service Request') return;`
- [ ] **Auto-assign issues** — if IT is responsible, you could additionally assign the issue to an IT team member or queue using the Jira `PUT /rest/api/3/issue/{issueKey}` endpoint.
- [ ] **Add a Jira Automation fallback** — for issues where the Forge trigger might not fire (e.g., issues created via bulk import), a native Jira Automation rule can serve as a backup.
