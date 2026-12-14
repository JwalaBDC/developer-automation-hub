# Setup guide

## GitHub setup

1. Push this repository to GitHub.
2. Enable GitHub Actions.
3. Add the secrets listed in README.md.
4. Add repository variable `ENABLE_AI_REVIEW=true` only after reviewing the AI workflow and setting `OPENAI_API_KEY`.
5. Configure branch protection to require CI checks.
6. Set the default branch name in workflow triggers if it is not `main` or `develop`.

## Jira API token

Create an Atlassian API token for a dedicated automation account where possible. Give it only the project permissions required to read issues. Add the token as `JIRA_API_TOKEN`; never commit it.

The report uses Jira Cloud REST API v3 and searches issues updated in the configured lookback window. Confirm your Jira plan and organization policies permit API access.

## Performance URLs

Edit `config/automation.config.json` and replace `https://example.com` with public staging or production URLs. Avoid URLs that require authentication or expose private environments.

## AI review

AI review sends a bounded pull request diff to the OpenAI API. Obtain internal approval before sending proprietary source code to an external AI service. The workflow is advisory and uploads an artifact; it does not post comments, approve, or merge.

## Production hardening

Before organization-wide use:
- Pin Actions to verified full commit SHAs.
- Configure dependency update automation.
- Review API data retention and privacy requirements.
- Set concurrency and rate limits appropriate to your repositories.
- Add language-specific checks for PHP/Shopify projects.
