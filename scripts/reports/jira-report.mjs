import {
  writeFile,
  mkdir
} from "node:fs/promises";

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

for (const key of projectKeys) {
  if (!/^[A-Z][A-Z0-9_]*$/.test(key)) {
    throw new Error(`Invalid Jira project key: ${key}`);
  }
}

// Project workflow classification
const COMPLETED_STATUSES = new Set([
  "tested on live",
  "taken live",
  "not applicable",
]);

const TESTING_STATUSES = new Set([
  "ready for testing on staging",
]);

const HIGH_PRIORITIES = new Set([
  "highest",
  "high",
  "critical",
  "blocker",
]);

const jql = `project in (${projectKeys
  .map((key) => `"${key}"`)
  .join(", ")}) ORDER BY updated DESC`;

function escapeMarkdown(value) {
  return String(value ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\r?\n/g, " ");
}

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
      responseText.slice(0, 500)
    );
  }

  try {
    return JSON.parse(responseText);
  } catch {
    throw new Error(
      `Jira returned non-JSON response: ${responseText.slice(0, 300)}`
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
      ...(nextPageToken ? {
        nextPageToken
      } : {}),
    };

    const data = await jira("/rest/api/3/search/jql", params);

    if (!Array.isArray(data.issues)) {
      throw new Error("Jira response does not contain an issues array.");
    }

    issues.push(...data.issues);

    console.log(`Fetched ${issues.length} issues...`);

    const token = data.nextPageToken;

    if (!token || data.isLast === true) {
      break;
    }

    if (usedTokens.has(token)) {
      throw new Error("Repeated Jira pagination token detected.");
    }

    usedTokens.add(token);
    nextPageToken = token;
  }

  return issues;
}

function getStatus(issue) {
  return issue.fields?.status?.name || "Unknown";
}

function isCompleted(issue) {
  return COMPLETED_STATUSES.has(getStatus(issue).toLowerCase());
}

function getAssignee(issue) {
  return issue.fields?.assignee?.displayName || "Unassigned";
}

function getPriority(issue) {
  return issue.fields?.priority?.name || "Not set";
}

function isHighPriority(issue) {
  return HIGH_PRIORITIES.has(getPriority(issue).toLowerCase());
}

function isOverdue(issue, today) {
  const dueDate = issue.fields?.duedate;

  if (!dueDate || isCompleted(issue)) {
    return false;
  }

  return dueDate < today;
}

function createTable(headers, rows) {
  return [
    `| ${headers.join(" | ")} |`,
    `| ${headers.map(() => "---").join(" | ")} |`,
    ...(rows.length ?
      rows.map((row) => `| ${row.join(" | ")} |`) :
      [`| ${headers.map(() => "—").join(" | ")} |`]),
  ].join("\n");
}

async function main() {
  console.log("Starting Jira Project Health Report...");
  console.log(`Projects: ${projectKeys.join(", ")}`);

  const issues = await fetchAllIssues();

  const today = new Date().toISOString().slice(0, 10);

  // Project summary
  const completedIssues = issues.filter(isCompleted);
  const openIssues = issues.filter((issue) => !isCompleted(issue));

  const overdueIssues = issues.filter((issue) =>
    isOverdue(issue, today)
  );

  const highPriorityIssues = openIssues.filter(isHighPriority);

  const testingIssues = issues.filter((issue) =>
    TESTING_STATUSES.has(getStatus(issue).toLowerCase())
  );

  // Status distribution
  const statusCounts = {};

  for (const issue of issues) {
    const status = getStatus(issue);
    statusCounts[status] = (statusCounts[status] || 0) + 1;
  }

  const statusRows = Object.entries(statusCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([status, count]) => [
      escapeMarkdown(status),
      count,
    ]);


  // Developer workload: Frontend Dev Team only
  const FRONTEND_TEAM = "Frontend Dev Team";

  const frontendOpenIssues = openIssues.filter(
    (issue) => getAssignee(issue).trim().toLowerCase() ===
    FRONTEND_TEAM.toLowerCase()
  );

  const developerWorkload = {
    [FRONTEND_TEAM]: frontendOpenIssues.length,
  };

  const developerRows = frontendOpenIssues.length ?
    [
      [escapeMarkdown(FRONTEND_TEAM), frontendOpenIssues.length]
    ] :
    [];


  // Overdue tickets
  const overdueRows = overdueIssues.map((issue) => {
    const fields = issue.fields || {};

    return [
      `[${issue.key}](${base}/browse/${issue.key})`,
      escapeMarkdown(fields.summary),
      escapeMarkdown(getAssignee(issue)),
      escapeMarkdown(fields.duedate),
      escapeMarkdown(getPriority(issue)),
    ];
  });

  // High-priority unresolved tickets
  const highPriorityRows = highPriorityIssues.map((issue) => {
    const fields = issue.fields || {};

    return [
      `[${issue.key}](${base}/browse/${issue.key})`,
      escapeMarkdown(fields.summary),
      escapeMarkdown(getStatus(issue)),
      escapeMarkdown(getAssignee(issue)),
      escapeMarkdown(getPriority(issue)),
    ];
  });

  // Tickets waiting for staging testing
  const testingRows = testingIssues.map((issue) => {
    const fields = issue.fields || {};

    return [
      `[${issue.key}](${base}/browse/${issue.key})`,
      escapeMarkdown(fields.summary),
      escapeMarkdown(getAssignee(issue)),
      escapeMarkdown(getPriority(issue)),
    ];
  });

  const report = [
    "# Jira Project Health Report",
    "",
    `Generated: ${new Date().toISOString()}`,
    `Projects: ${projectKeys.join(", ")}`,
    "Scope: All project issues",
    "",
    "## 1. Project Overview",
    "",
    `- Total issues: **${issues.length}**`,
    `- Open issues: **${openIssues.length}**`,
    `- Completed issues: **${completedIssues.length}**`,
    `- Overdue issues: **${overdueIssues.length}**`,
    `- High-priority open issues: **${highPriorityIssues.length}**`,
    `- Waiting for staging testing: **${testingIssues.length}**`,
    "",
    "### Completion Progress",
    "",
    `**${issues.length ? ((completedIssues.length / issues.length) * 100).toFixed(1) : 0}%** completed`,
    "",
    "## 2. Issues by Status",
    "",
    createTable(["Status", "Count"], statusRows),
    "",
    "## 3. Developer Workload",
    "",
    "Active/open issues assigned to Frontend Dev Team only.",
    "",
    createTable(["Developer / Team", "Open Issues"], developerRows),
    "",
    "## 4. Overdue Tickets",
    "",
    createTable(
      ["Issue", "Summary", "Assignee", "Due Date", "Priority"],
      overdueRows
    ),
    "",
    "## 5. High-Priority Open Tickets",
    "",
    createTable(
      ["Issue", "Summary", "Status", "Assignee", "Priority"],
      highPriorityRows
    ),
    "",
    "## 6. Waiting for Staging Testing",
    "",
    createTable(
      ["Issue", "Summary", "Assignee", "Priority"],
      testingRows
    ),
    "",
    "## 7. Completion Rules",
    "",
    "The following statuses count as completed:",
    ...[...COMPLETED_STATUSES].map((status) => `- ${status}`),
    "",
    "All other statuses count as open.",
    "",
    "Overdue means the due date is before today's UTC date and the issue is not completed.",
    "",
  ].join("\n");

  await mkdir("reports", {
    recursive: true
  });

  const filename =
    `reports/jira-report-${new Date().toISOString().slice(0, 10)}.md`;

  await writeFile(filename, report, "utf8");

  console.log("--------------------------------");
  console.log("Jira Project Health Report created");
  console.log(`Total issues: ${issues.length}`);
  console.log(`Open: ${openIssues.length}`);
  console.log(`Completed: ${completedIssues.length}`);
  console.log(`Overdue: ${overdueIssues.length}`);
  console.log(`High priority: ${highPriorityIssues.length}`);
  console.log(`Waiting for testing: ${testingIssues.length}`);
  console.log(`Report: ${filename}`);
  console.log("--------------------------------");
}

main().catch((error) => {
  console.error(`Jira report failed: ${error.message}`);
  process.exit(1);
});