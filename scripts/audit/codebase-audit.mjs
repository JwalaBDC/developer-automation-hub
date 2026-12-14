import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const root = process.cwd();
const findings = [];
const exists = async (p) => { try { await stat(path.join(root, p)); return true; } catch { return false; } };

async function walk(dir, excluded, output = []) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return output; }
  for (const entry of entries) {
    if (excluded.has(entry.name) || entry.name.startsWith(".")) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, excluded, output);
    else if (/\.(js|jsx|ts|tsx|mjs|cjs|php|css|scss)$/.test(entry.name)) output.push(full);
  }
  return output;
}

async function main() {
  const packageExists = await exists("package.json");
  const composerExists = await exists("composer.json");
  if (!packageExists && !composerExists) {
    findings.push({ severity: "WARN", title: "No package.json or composer.json found", detail: "Add project manifests or adapt the audit for this repository." });
  }

  if (packageExists) {
    try {
      const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
      if (!pkg.scripts?.build) findings.push({ severity: "WARN", title: "Missing build script", detail: "Consider defining a production build command." });
      if (!pkg.scripts?.lint) findings.push({ severity: "WARN", title: "Missing lint script", detail: "Consider adding ESLint or the project's linter." });
      if (!await exists("package-lock.json") && !await exists("pnpm-lock.yaml") && !await exists("yarn.lock")) {
        findings.push({ severity: "WARN", title: "No recognized lockfile", detail: "Commit the package manager lockfile for reproducible CI installs." });
      }
    } catch {
      findings.push({ severity: "ERROR", title: "Invalid package.json", detail: "The package manifest is not valid JSON." });
    }
  }

  if (composerExists && !await exists("composer.lock")) {
    findings.push({ severity: "WARN", title: "Missing composer.lock", detail: "Commit composer.lock for reproducible PHP dependency installs." });
  }

  const files = await walk(root, new Set(["node_modules", "vendor", ".next", "dist", "build", "coverage", ".git"]));
  const secretPatterns = [
    { name: "Possible private key", regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
    { name: "Possible hard-coded token assignment", regex: /(?:api[_-]?key|access[_-]?token|client[_-]?secret)\s*[:=]\s*["'][A-Za-z0-9_\-]{16,}["']/i }
  ];

  for (const file of files) {
    let content;
    try { content = await readFile(file, "utf8"); } catch { continue; }
    for (const pattern of secretPatterns) {
      if (pattern.regex.test(content)) {
        findings.push({ severity: "ERROR", title: pattern.name, detail: `${path.relative(root, file)} may contain a credential. Verify and rotate if real.` });
      }
    }
  }

  let gitBranch = "unknown";
  try {
    const { stdout } = await execFileAsync("git", ["branch", "--show-current"]);
    gitBranch = stdout.trim() || "detached";
  } catch {}

  const counts = Object.fromEntries(["ERROR", "WARN", "INFO"].map(level => [level, findings.filter(f => f.severity === level).length]));
  console.log("# Codebase Audit");
  console.log(`Branch: ${gitBranch}`);
  console.log(`Files scanned: ${files.length}`);
  console.log(`Findings: ${counts.ERROR} error(s), ${counts.WARN} warning(s)`);
  for (const f of findings) console.log(`\n[${f.severity}] ${f.title}\n${f.detail}`);
  if (counts.ERROR > 0) process.exitCode = 1;
}

main().catch(error => {
  console.error("Audit failed:", error.message);
  process.exitCode = 1;
});
