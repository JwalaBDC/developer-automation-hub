# Developer Automation Hub

Reusable GitHub-based automation toolkit with four modules:

1. **Codebase Audit** — architecture, quality, dependency/security checks.
2. **PR Automation** — CI validation and AI-assisted review artifact.
3. **Performance Audit** — scheduled Lighthouse CI audits and reports.
4. **Jira Reports** — scheduled Jira issue summaries and Markdown reports.

## Does it run automatically?

Yes, after you add the repository to GitHub, configure the required secrets, and enable Actions:

| Automation | Trigger |
|---|---|
| Codebase audit | Push, pull request, weekly schedule |
| PR validation | Every pull request and push to `main`/`develop` |
| AI PR review | Pull request opened/synchronized, when API key is configured |
| Performance audit | Weekdays on schedule, plus manual dispatch |
| Jira report | Weekdays on schedule, plus manual dispatch |

**One-time setup is required.** GitHub needs permission to run Actions, Jira needs an API token, and AI review needs an OpenAI API key. This ZIP cannot connect accounts or add secrets for you. After setup, the configured workflows run without manually starting them.

## Quick start

1. Create a new GitHub repository named `developer-automation-hub`.
2. Extract this ZIP and push its contents to the repository's default branch.
3. In GitHub, open **Settings → Actions → General** and allow the workflows you trust.
4. Add repository secrets under **Settings → Secrets and variables → Actions**:
   - `OPENAI_API_KEY` — optional; enables AI review.
   - `JIRA_BASE_URL` — e.g. `https://your-company.atlassian.net`
   - `JIRA_EMAIL` — Jira account email.
   - `JIRA_API_TOKEN` — Jira API token.
   - `JIRA_PROJECT_KEYS` — comma-separated keys, e.g. `WEB,VIP`.
5. Edit `config/automation.config.json` for your repository URLs, performance URLs, and project settings.
6. Protect `main`/`develop` with required status checks and review rules.

## Important project compatibility

This starter detects npm projects and PHP Composer projects for audit purposes. The PR workflow runs npm commands only when a `package-lock.json` exists. For PHP-only projects, extend `.github/workflows/ci.yml` with your Composer, PHPStan/Psalm and PHPUnit commands. Shopify themes can use the npm workflow when they have a lockfile and valid scripts.

## Local commands

Requires Node.js 20+.

```bash
npm ci
npm run audit
npm run report:local
```

`report:local` creates a report from local Git commits. It does not claim to read Jira.

## Security notes

- Workflows use read-only permissions unless a job needs otherwise.
- AI review is advisory and does not approve or merge PRs.
- Never expose secrets to untrusted fork pull requests.
- Review third-party GitHub Actions and pin them to verified full commit SHAs before production adoption.
- Do not give automation production deployment permissions by default.
- Review dependency audit findings before applying upgrades.
# automation-repo

## Automation Test

Testing Gemini AI PR Review integration.
Testing 2nd time

