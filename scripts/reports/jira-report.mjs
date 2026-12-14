import { writeFile, mkdir } from "node:fs/promises";

const required = ["JIRA_BASE_URL", "JIRA_EMAIL", "JIRA_API_TOKEN", "JIRA_PROJECT_KEYS"];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`Missing required environment variable: ${key}`);
    process.exit(1);
  }
}

const base = process.env.JIRA_BASE_URL.replace(/\/+$/, "");
const auth = Buffer.from(`${process.env.JIRA_EMAIL}:${process.env.JIRA_API_TOKEN}`).toString("base64");
const projectKeys = process.env.JIRA_PROJECT_KEYS.split(",").map(x => x.trim()).filter(Boolean);
const lookbackDays = Math.max(1, Math.min(Number(process.env.JIRA_LOOKBACK_DAYS || 7), 90));
const jql = `project in (${projectKeys.map(k => `"${k.replace(/"/g, '\\"')}"`).join(",")}) AND updated >= -${lookbackDays}d ORDER BY updated DESC`;

async function jira(pathname) {
  const response = await fetch(`${base}${pathname}`, {
    headers: { Authorization: `Basic ${auth}`, Accept: "application/json" }
  });
  if (!response.ok) throw new Error(`Jira API returned ${response.status}: ${response.statusText}`);
  return response.json();
}

async function main() {
  const params = new URLSearchParams({ jql, maxResults: "100", fields: "summary,status,assignee,updated,issuetype" });
  const data = await jira(`/rest/api/3/search?${params}`);
  const issues = data.issues || [];
  const lines = issues.map(issue => {
    const f = issue.fields || {};
    const assignee = f.assignee?.displayName || "Unassigned";
    const status = f.status?.name || "Unknown";
    return `| [${issue.key}](${base}/browse/${issue.key}) | ${String(f.summary || "").replace(/\|/g, "\\|")} | ${status} | ${assignee} |`;
  });
  const report = [
    "# Jira Activity Report",
    "",
    `Generated: ${new Date().toISOString()}`,
    `Projects: ${projectKeys.join(", ")}`,
    `Lookback: ${lookbackDays} days`,
    "",
    "| Issue | Summary | Status | Assignee |",
    "|---|---|---|---|",
    ...(lines.length ? lines : ["| — | No matching updated issues | — | — |"]),
    "",
    `Total issues: ${issues.length}`,
    ""
  ].join("\n");
  await mkdir("reports", { recursive: true });
  const filename = `reports/jira-report-${new Date().toISOString().slice(0,10)}.md`;
  await writeFile(filename, report, "utf8");
  console.log(`Created ${filename} (${issues.length} issues)`);
}
main().catch(err => { console.error(`Jira report failed: ${err.message}`); process.exit(1); });
