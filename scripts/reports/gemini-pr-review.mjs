import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";

const apiKey = process.env.GEMINI_API_KEY;
const prNumber = process.env.PR_NUMBER;
const repository = process.env.GITHUB_REPOSITORY;

if (!apiKey || !prNumber || !repository) {
  throw new Error("Missing GEMINI_API_KEY, PR_NUMBER or GITHUB_REPOSITORY.");
}

const diff = execFileSync(
  "gh",
  ["pr", "diff", prNumber, "--repo", repository],
  {
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
    env: process.env,
  }
);

if (!diff.trim()) {
  throw new Error("The pull request diff is empty.");
}

const prompt = `
You are a senior software engineer performing a careful pull request review.

Review the following Git diff.

Look for:
1. Bugs and incorrect logic.
2. Security vulnerabilities.
3. Performance problems.
4. Accessibility issues.
5. Maintainability and code quality problems.
6. Missing error handling.

Rules:
- Report only actionable findings.
- Do not invent problems.
- Mention the affected file and relevant code.
- Explain the impact and suggest a fix.
- If no issues are found, say so.
- This is advisory feedback, not an approval.

GIT DIFF:
${diff.slice(0, 90000)}
`;

const response = await fetch(
  "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent",
  {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { maxOutputTokens: 4096 },
    }),
  }
);

const result = await response.json();

if (!response.ok) {
  throw new Error(
    `Gemini API error ${response.status}: ${JSON.stringify(result)}`
  );
}

const review =
  result.candidates?.[0]?.content?.parts
    ?.map((part) => part.text ?? "")
    .join("\n") || "Gemini returned no review text.";

writeFileSync("gemini-pr-review.md", `# Gemini PR Review\n\n${review}\n`);

if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    `# Gemini PR Review\n\n${review}\n`
  );
}

console.log("Gemini PR review generated successfully.");