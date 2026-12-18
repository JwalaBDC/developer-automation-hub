
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const root = process.cwd();
const reportDir = path.join(root, "reports");
const reportPath = path.join(reportDir, "dependency-audit.md");

function getCounts(vulnerabilities = {}) {
  return {
    critical: Number(vulnerabilities.critical || 0),
    high: Number(vulnerabilities.high || 0),
    moderate: Number(vulnerabilities.moderate || 0),
    low: Number(vulnerabilities.low || 0),
    info: Number(vulnerabilities.info || 0),
  };
}

function getFixDetails(fixAvailable) {
  if (fixAvailable === true) {
    return "A fix is available. Run `npm audit fix` after reviewing the proposed changes.";
  }

  if (fixAvailable && typeof fixAvailable === "object") {
    const version = fixAvailable.version
      ? ` Suggested version: ${fixAvailable.version}.`
      : "";

    const major = fixAvailable.isSemVerMajor
      ? " This fix requires a potentially breaking major-version update."
      : "";

    return `A fix is available.${version}${major}`;
  }

  return "No automatic fix is currently identified. Review the advisory and update the affected dependency manually.";
}

function getRemediation(name, item) {
  const steps = [
    `Check the installed package: \`npm ls ${name}\`.`,
    `Find why the package is installed: \`npm explain ${name}\`.`,
  ];

  if (item.fixAvailable) {
    steps.push(
      "Preview available fixes: `npm audit fix --dry-run`.",
      "Apply compatible fixes: `npm audit fix`."
    );
  } else {
    steps.push(
      `Review the official advisory and update \`${name}\` to a patched compatible version.`,
      "If it is a transitive dependency, check whether its parent package needs updating."
    );
  }

  steps.push(
    "Review package.json and package-lock.json changes.",
    "Run `npm audit` again to verify the vulnerability is resolved.",
    "Run `npm run build` and your project tests."
  );

  return steps;
}

async function saveReport(lines) {
  await mkdir(reportDir, { recursive: true });
  await writeFile(reportPath, lines.join("\n"), "utf8");
  console.log(`Dependency audit report generated: ${reportPath}`);
}

async function runAudit() {
  const report = [
    "# Dependency Vulnerability Audit",
    "",
    `- **Project:** ${path.basename(root)}`,
    `- **Generated:** ${new Date().toISOString()}`,
    "- **Tool:** npm audit",
    "",
  ];

  try {
    await readFile(path.join(root, "package.json"), "utf8");
  } catch {
    report.push("## Result", "", "Skipped: package.json was not found.");
    await saveReport(report);
    return;
  }

  try {
    await readFile(path.join(root, "package-lock.json"), "utf8");
  } catch {
    report.push(
      "## Result",
      "",
      "Skipped: package-lock.json was not found.",
      "Run `npm install` and commit the generated lockfile."
    );
    await saveReport(report);
    return;
  }

  let auditData;

  try {
    const result = await execFileAsync("npm", ["audit", "--json"], {
      cwd: root,
      maxBuffer: 20 * 1024 * 1024,
    });

    auditData = JSON.parse(result.stdout);
  } catch (error) {
    try {
      auditData = JSON.parse(error.stdout || "");
    } catch {
      report.push(
        "## Result",
        "",
        "Dependency audit could not produce valid JSON.",
        "",
        `Details: ${error.message}`
      );
      await saveReport(report);
      process.exitCode = 1;
      return;
    }
  }

  const counts = getCounts(auditData.metadata?.vulnerabilities);
  const total = Object.values(counts).reduce((sum, value) => sum + value, 0);

  report.push(
    "## Summary",
    "",
    `- **Total vulnerabilities:** ${total}`,
    `- **Critical:** ${counts.critical}`,
    `- **High:** ${counts.high}`,
    `- **Moderate:** ${counts.moderate}`,
    `- **Low:** ${counts.low}`,
    `- **Info:** ${counts.info}`,
    ""
  );

  const vulnerabilities = Object.entries(auditData.vulnerabilities || {});

  report.push("## Vulnerability Details", "");

  if (vulnerabilities.length === 0) {
    report.push("No dependency vulnerabilities were reported.");
  }

  for (const [name, item] of vulnerabilities) {
    report.push(
      `### ${name}`,
      "",
      `- **Severity:** ${item.severity || "Unknown"}`,
      `- **Direct dependency:** ${item.isDirect ? "Yes" : "No"}`,
      `- **Installed version(s):** ${
        (item.nodes || []).join(", ") || "Not specified"
      }`,
      `- **Affected range:** ${item.range || "Not specified"}`,
      `- **Fix available:** ${item.fixAvailable ? "Yes" : "No"}`,
      "",
      "#### Problem",
      ""
    );

    const advisories = (item.via || []).filter(
      (via) => typeof via === "object"
    );

    if (advisories.length) {
      for (const advisory of advisories) {
        report.push(`- **Advisory:** ${advisory.title || advisory.name || name}`);

        if (advisory.range) {
          report.push(`- **Advisory affected range:** ${advisory.range}`);
        }

        if (advisory.url) {
          report.push(`- **Reference:** ${advisory.url}`);
        }

        if (advisory.url) report.push("");
      }
    } else {
      report.push("See the npm advisory information for this package.", "");
    }

    report.push(
      "#### Recommended Fix",
      "",
      getFixDetails(item.fixAvailable),
      "",
      "#### Step-by-Step Remediation",
      ""
    );

    getRemediation(name, item).forEach((step, index) => {
      report.push(`${index + 1}. ${step}`);
    });

    report.push(
      "",
      "#### Verification",
      "",
      "After applying the fix:",
      "",
      "```bash",
      "npm audit",
      "npm run build",
      "```",
      "",
      "---",
      ""
    );
  }

  report.push(
    "Generated automatically by Developer Automation Hub."
  );

  await saveReport(report);
}

runAudit().catch((error) => {
  console.error("Dependency audit failed:", error);
  process.exitCode = 1;
});
