
import {
  readFile,
  readdir,
  stat,
  mkdir,
  writeFile,
} from "node:fs/promises";

import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const root = process.cwd();
const findings = [];

const exists = async (filePath) => {
  try {
    await stat(path.join(root, filePath));
    return true;
  } catch {
    return false;
  }
};

async function walk(dir, excluded, output = []) {
  let entries;

  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return output;
  }

  for (const entry of entries) {
    if (excluded.has(entry.name) || entry.name.startsWith(".")) {
      continue;
    }

    const fullPath = path.join(dir, entry.name);

    if (entry.isDirectory()) {
      await walk(fullPath, excluded, output);
    } else if (/\.(js|jsx|ts|tsx|mjs|cjs|php|css|scss)$/.test(entry.name)) {
      output.push(fullPath);
    }
  }

  return output;
}

function addFinding(severity, title, detail) {
  findings.push({ severity, title, detail });
}

async function main() {
  const packageExists = await exists("package.json");
  const composerExists = await exists("composer.json");

  // 1. Project manifest checks
  if (!packageExists && !composerExists) {
    addFinding(
      "WARN",
      "No package.json or composer.json found",
      "Add project manifests or adapt the audit for this repository."
    );
  }

  if (packageExists) {
    try {
      const packageJson = JSON.parse(
        await readFile(path.join(root, "package.json"), "utf8")
      );

      if (!packageJson.scripts?.build) {
        addFinding(
          "WARN",
          "Missing build script",
          "Consider defining a production build command."
        );
      }

      if (!packageJson.scripts?.lint) {
        addFinding(
          "WARN",
          "Missing lint script",
          "Consider adding ESLint or the project's linter."
        );
      }

      const hasLockfile =
        await exists("package-lock.json") ||
        await exists("pnpm-lock.yaml") ||
        await exists("yarn.lock");

      if (!hasLockfile) {
        addFinding(
          "WARN",
          "No recognized lockfile",
          "Commit the package manager lockfile for reproducible CI installs."
        );
      }
    } catch {
      addFinding(
        "ERROR",
        "Invalid package.json",
        "The package manifest is not valid JSON."
      );
    }
  }

  if (composerExists && !(await exists("composer.lock"))) {
    addFinding(
      "WARN",
      "Missing composer.lock",
      "Commit composer.lock for reproducible PHP dependency installs."
    );
  }

  // 2. Source code scanning
  const excludedDirectories = new Set([
    "node_modules",
    "vendor",
    ".next",
    "dist",
    "build",
    "coverage",
    ".git",
    ".automation-hub",
  ]);

  const files = await walk(root, excludedDirectories);

  const secretPatterns = [
    {
      name: "Possible private key",
      regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
    },
    {
      name: "Possible hard-coded token assignment",
      regex:
        /(?:api[_-]?key|access[_-]?token|client[_-]?secret)\s*[:=]\s*["'][A-Za-z0-9_\-]{16,}["']/i,
    },
  ];

  for (const file of files) {
    let content;

    try {
      content = await readFile(file, "utf8");
    } catch {
      continue;
    }

    for (const pattern of secretPatterns) {
      if (pattern.regex.test(content)) {
        addFinding(
          "ERROR",
          pattern.name,
          `${path.relative(root, file)} may contain a credential. Verify and rotate if real.`
        );
      }
    }
  }

  // 3. Git branch
  let gitBranch = "unknown";

  try {
    const { stdout } = await execFileAsync("git", [
      "branch",
      "--show-current",
    ]);

    gitBranch = stdout.trim() || "detached";
  } catch {
    // Git information is optional.
  }

  // 4. Project information
  const packageJsonExists = packageExists;
  const projectName = path.basename(root);

  let counts = {
    ERROR: 0,
    WARN: 0,
    INFO: 0,
  };

  for (const finding of findings) {
    counts[finding.severity]++;
  }

  const generatedAt = new Date().toISOString();

  // 5. Generate Markdown report
  const reportLines = [
    "# Codebase Audit Report",
    "",
    `- **Project:** ${projectName}`,
    `- **Branch:** ${gitBranch}`,
    `- **Generated:** ${generatedAt}`,
    `- **Files scanned:** ${files.length}`,
    `- **Package manifest:** ${packageJsonExists ? "package.json found" : "Not found"}`,
    "",
    "## Summary",
    "",
    `- **Errors:** ${counts.ERROR}`,
    `- **Warnings:** ${counts.WARN}`,
    `- **Info:** ${counts.INFO}`,
    "",
    "## Findings",
    "",
  ];

  if (findings.length === 0) {
    reportLines.push("No findings. The audit completed without errors or warnings.");
  } else {
    for (const finding of findings) {
      reportLines.push(
        `### [${finding.severity}] ${finding.title}`,
        "",
        finding.detail,
        ""
      );
    }
  }

  reportLines.push(
    "---",
    "",
    "Generated automatically by Developer Automation Hub."
  );

  const reportDirectory = path.join(root, "reports");

  await mkdir(reportDirectory, { recursive: true });

  const reportPath = path.join(
    reportDirectory,
    "codebase-audit.md"
  );

  await writeFile(
    reportPath,
    reportLines.join("\n"),
    "utf8"
  );

  // 6. Print results in GitHub Actions logs
  console.log("# Codebase Audit");
  console.log(`Project: ${projectName}`);
  console.log(`Branch: ${gitBranch}`);
  console.log(`Files scanned: ${files.length}`);
  console.log(
    `Findings: ${counts.ERROR} error(s), ${counts.WARN} warning(s)`
  );
  console.log(`Report generated: ${reportPath}`);

  for (const finding of findings) {
    console.log(
      `\n[${finding.severity}] ${finding.title}\n${finding.detail}`
    );
  }

  // 7. Fail workflow when errors exist
  if (counts.ERROR > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error("Audit failed:", error.message);
  process.exitCode = 1;
});
