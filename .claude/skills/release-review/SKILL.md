---
name: release-review
description: Review Peaks of Pakistan before a merge or release. Use when asked to check, review or prepare a release. Runs the project's own checks, reviews the diff for the risks listed here, and stops before any deployment.
---

# Release review: Peaks of Pakistan

Input: a branch or commit to compare with (default `origin/main`).

## Steps

1. Run `git status --short` and `git diff <base>...HEAD`. Name any uncommitted files; they are not part of the release.
2. Run the checks:

   ```
   npm run verify
   npm run test:e2e
   ```

   `test:e2e` needs Playwright's browsers (`npx playwright install`, a download: ask first).

3. Review the diff for the risks below, and for secrets or personal data. Give a secret's file and line, never its value.
4. Report findings by severity with file and line, then each command with its real result. List skipped checks as not checked.

## Look closely at

- Peak heights, routes and safety text: each changed fact needs a source.
- Page weight: new fonts, terrain pictures or scripts that load before the page is readable.
- `functions/api/ab.ts` looks unused but is the optional A/B endpoint in the README. Keep it.
- A push to `main` updates the live site.

## Limits

- Stop after the report. Pushing, deploying, migrations and messages each need the user's go-ahead.
- If a check fails, report the output. Do not skip the test or loosen it.
- To remove this skill, delete this folder. Nothing runs it automatically.
