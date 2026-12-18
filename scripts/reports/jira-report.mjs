
import { writeFile, mkdir } from "node:fs/promises";

const required = [
  "JIRA_BASE_URL",
  "JIRA_EMAIL",
  "JIRA_API_TOKEN",
  "JIRA_PROJECT_KEYS",
];

for (const key of required) {
  if (!process.env[key]) {
    console.error(`Missing required environment variable: ${key}`);
    process.exit(1);
  }
}

const base = process.env.JIRA_BASE_URL.replace(/\/+$/, "");

const auth = Buffer.from(
  `${process.env.JIRA_EMAIL}:${process.env.JIRA_API_TOKEN}`
).toString("base64");

const projectKeys = process.env.JIRA_PROJECT_KEYS
  .split(",")
  .map((key) => key.trim().toUpperCase())
  .filter(Boolean);

const lookbackDays = Math.max(
  1,
  Math.min(Number(process.env.JIRA_LOOKBACK_DAYS || 7), 90)
);

// Validate project keys before inserting them into JQL.
for (const key of projectKeys) {
  if (!/^[A-Z][A-Z0-9_]*$/.test(key)) {
    throw new Error(`Invalid Jira project key: ${key}`);
  }
}

// const jql = `project in (${projectKeys
//   .map((key) => `"${key}"`)
//   .join(", ")}) AND updated >= -${lookbackDays}d ORDER BY updated DESC`;
const jql = `project in (${projectKeys
  .map((key) => `"${key}"`)
  .join(", ")}) ORDER BY updated DESC`;

async function jira(pathname, params) {
  const url = new URL(`${base}${pathname}`);

  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) {
      url.searchParams.set(key, String(value));
    }
  }

  const response = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Basic ${auth}`,
      Accept: "application/json",
    },
  });

  const responseText = await response.text();

  if (!response.ok) {
    throw new Error(
      `Jira API returned ${response.status}: ${response.statusText}. ` +
      `Response: ${responseText.slice(0, 500)}`
    );
  }

  try {
    return JSON.parse(responseText);
  } catch {
    throw new Error(
      `Jira returned a non-JSON response. Check JIRA_BASE_URL and authentication. ` +
      `Response: ${responseText.slice(0, 300)}`
    );
  }
}

async function fetchAllIssues() {
  const issues = [];
  let nextPageToken;
  const usedTokens = new Set();

  while (true) {
    const params = {
      jql,
      maxResults: 100,
      fields: "summary,status,assignee,updated,issuetype,priority,duedate",
      ...(nextPageToken ? { nextPageToken } : {}),
    };

    const data = await jira("/rest/api/3/search/jql", params);

    if (!Array.isArray(data.issues)) {
      throw new Error("Unexpected Jira API response: issues array is missing.");
    }

    issues.push(...data.issues);

    console.log(`Fetched ${issues.length} Jira issues...`);

    const newToken = data.nextPageToken;

    if (!newToken || data.isLast === true) {
      break;
    }

    if (usedTokens.has(newToken)) {
      throw new Error("Jira pagination returned a repeated nextPageToken.");
    }

    usedTokens.add(newToken);
    nextPageToken = newToken;
  }

  return issues;
}

function escapeMarkdown(value) {
  return String(value ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, " ");
}

async function main() {
  console.log("Starting Jira report generation...");
  console.log(`Projects: ${projectKeys.join(", ")}`);
  console.log(`Lookback: ${lookbackDays} days`);

  const issues = await fetchAllIssues();

  const lines = issues.map((issue) => {
    const fields = issue.fields || {};

    const assignee = fields.assignee?.displayName || "Unassigned";
    const status = fields.status?.name || "Unknown";
    const summary = escapeMarkdown(fields.summary);
    const priority = fields.priority?.name || "Not set";
    const issueType = fields.issuetype?.name || "Unknown";

    return (
      `| [${issue.key}](${base}/browse/${issue.key}) ` +
      `| ${summary} | ${status} | ${assignee} ` +
      `| ${issueType} | ${priority} |`
    );
  });

  const statusCounts = {};

  for (const issue of issues) {
    const status = issue.fields?.status?.name || "Unknown";
    statusCounts[status] = (statusCounts[status] || 0) + 1;
  }

  const statusSummary = Object.entries(statusCounts)
    .map(([status, count]) => `| ${escapeMarkdown(status)} | ${count} |`);

  const report = [
    "# Jira Activity Report",
    "",
    `Generated: ${new Date().toISOString()}`,
    `Projects: ${projectKeys.join(", ")}`,
    // `Lookback: ${lookbackDays} days`,
    "Scope: All project issues",
    "",
    "## Summary",
    "",
    `**Total issues updated:** ${issues.length}`,
    "",
    "## Issues by Status",
    "",
    "| Status | Count |",
    "|---|---:|",
    ...(statusSummary.length
      ? statusSummary
      : ["| No matching issues | 0 |"]),
    "",
    "## Issue Details",
    "",
    "| Issue | Summary | Status | Assignee | Type | Priority |",
    "|---|---|---|---|---|---|",
    ...(lines.length
      ? lines
      : ["| — | No matching updated issues | — | — | — | — |"]),
    "",
  ].join("\n");

  await mkdir("reports", { recursive: true });

  const filename =
    `reports/jira-report-${new Date().toISOString().slice(0, 10)}.md`;

  await writeFile(filename, report, "utf8");

  console.log(`Successfully created ${filename}`);
  console.log(`Total issues: ${issues.length}`);
}

main().catch((error) => {
  console.error(`Jira report failed: ${error.message}`);
  process.exit(1);
});
