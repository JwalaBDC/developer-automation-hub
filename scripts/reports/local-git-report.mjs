import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { writeFile } from "node:fs/promises";

const execFileAsync = promisify(execFile);

async function main() {
  const { stdout } = await execFileAsync("git", [
    "log", "--since=midnight", "--date=short",
    "--pretty=format:%h%x09%ad%x09%s"
  ]);
  const rows = stdout.split("\n").filter(Boolean);
  const body = rows.length
    ? rows.map(line => {
        const [hash, date, ...subject] = line.split("\t");
        return `- ${subject.join("\t")} (\`${hash}\`, ${date})`;
      }).join("\n")
    : "- No commits found in the current local Git timezone window.";
  const report = `# Local Development Report\n\nGenerated: ${new Date().toISOString()}\n\n## Git commits\n\n${body}\n\n## Reminder\n\nGit commits are not a complete record of work. Reconcile this report with Jira before sharing.\n`;
  const file = `reports-local-${new Date().toISOString().slice(0,10)}.md`;
  await writeFile(file, report, "utf8");
  console.log(`Created ${file}`);
}
main().catch(err => { console.error(err.message); process.exitCode = 1; });
