
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const root = process.cwd();
const reportDir = path.join(root, "reports");
const reportPath = path.join(reportDir, "dependency-audit.md");

function formatSeverity(value = 0) {
  return Number(value || 0);
}

function getSeverityCounts(vulnerabilities = {}) {
  return {
    critical: formatSeverity(vulnerabilities.critical),
    high: formatSeverity(vulnerabilities.high),
    moderate: formatSeverity(vulnerabilities.moderate),
    low: formatSeverity(vulnerabilities.low),
    info: formatSeverity(vulnerabilities.info),
  };
}

async function runAudit() {
  let report = [];
  let auditData = null;

  report.push("# Dependency Vulnerability Audit");
  report.push("");
  report.push(`- **Project:** ${path.basename(root)}`);
  report.push(`- **Generated:** ${new Date().toISOString()}`);
  report.push("- **Tool:** npm audit");
  report.push("");

  try {
    await readFile(path.join(root, "package.json"), "utf8");
  } catch {
    report.push("## Result");
    report.push("");
    report.push("Skipped: package.json was not found.");
    await saveReport(report);
    return;
  }

  try {
    await readFile(path.join(root, "package-lock.json"), "utf8");
  } catch {
    report.push("## Result");
    report.push("");
    report.push("Skipped: package-lock.json was not found.");
    report.push("Run `npm install` and commit the package-lock.json file.");
    await saveReport(report);
    return;
  }

  try {
    const result = await execFileAsync("npm", ["audit", "--json"], {
      cwd: root,
      maxBuffer: 20 * 1024 * 1024,
    });

    auditData = JSON.parse(result.stdout);
  } catch (error) {
    const output = error.stdout || "";

    try {
      auditData = JSON.parse(output);
    } catch {
      report.push("## Result");
      report.push("");
      report.push("Dependency audit could not produce valid JSON.");
      report.push("");
      report.push(`Details: ${error.message}`);
      await saveReport(report);
      return;
    }
  }

  const counts = getSeverityCounts(
    auditData.metadata?.vulnerabilities
  );

  const total = Object.values(counts).reduce(
    (sum, value) => sum + value,
    0
  );

  report.push("## Summary");
  report.push("");
  report.push(`- **Total vulnerabilities:** ${total}`);
  report.push(`- **Critical:** ${counts.critical}`);
  report.push(`- **High:** ${counts.high}`);
  report.push(`- **Moderate:** ${counts.moderate}`);
  report.push(`- **Low:** ${counts.low}`);
  report.push(`- **Info:** ${counts.info}`);
  report.push("");

  report.push("## Vulnerability Details");
  report.push("");

  const vulnerabilities = auditData.vulnerabilities || {};
  const entries = Object.entries(vulnerabilities);

  if (entries.length === 0) {
    report.push("No dependency vulnerabilities were reported.");
  } else {
    for (const [name, item] of entries) {
      report.push(`### ${name}`);
      report.push("");
      report.push(`- **Severity:** ${item.severity || "Unknown"}`);
      report.push(`- **Direct dependency:** ${item.isDirect ? "Yes" : "No"}`);
      report.push(`- **Affected range:** ${item.range || "Not specified"}`);

      if (item.fixAvailable !== undefined) {
        report.push(
          `- **Fix available:** ${JSON.stringify(item.fixAvailable)}`
        );
      }

      const advisories = (item.via || [])
        .filter((via) => typeof via === "object")
        .map((via) => via.title || via.name)
        .filter(Boolean);

      if (advisories.length) {
        report.push(`- **Advisories:** ${advisories.join(", ")}`);
      }

      report.push("");
    }
  }

  report.push("---");
  report.push("");
  report.push("Generated automatically by Developer Automation Hub.");

  await saveReport(report);
}

async function saveReport(lines) {
  await mkdir(reportDir, { recursive: true });
  await writeFile(reportPath, lines.join("\n"), "utf8");

  console.log(`Dependency audit report generated: ${reportPath}`);
}

runAudit().catch((error) => {
  console.error("Dependency audit failed:", error);
  process.exitCode = 1;
});
