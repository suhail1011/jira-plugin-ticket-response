import api, { assumeTrustedRoute, fetch } from '@forge/api';
import { handleIssue } from './handler.js';
import { loadConfig } from './lib.js';

// @forge/api requires routes built with `route` or `assumeTrustedRoute`, not plain strings.
// The handler builds paths from encoded components, so they are safe to trust here.
const requestConfluence = (path, options) => api.asApp().requestConfluence(assumeTrustedRoute(path), options);
const requestJira = (path, options) => api.asApp().requestJira(assumeTrustedRoute(path), options);

// Forge entry point for the avi:jira:created:issue trigger.
export async function run(event) {
  const issueKey = event?.issue?.key;
  try {
    const result = await handleIssue(event?.issue, {
      requestConfluence,
      requestJira,
      fetch,
      config: loadConfig(process.env),
      logger: console,
    });
    console.log(`Issue ${issueKey}: ${result.status}`);
  } catch (err) {
    console.error(`Failed to process issue ${issueKey}:`, err);
  }
}
