# OrangeHRM · Playwright

A standalone TypeScript suite for employee onboarding, session handling and employee self-service (ESS). It uses the browser for user actions and the API to check what changed. No AI framework or external project workspace is required.

## Run locally

Use Node.js 24 and npm. Start with the offline checks.

```sh
npm ci
npm test
```

This type-checks the project, runs six helper tests and lists the Playwright scenarios. Listing tests does not execute them.

To try a browser test without OrangeHRM, run the following commands. A temporary server on the loopback interface redirects the browser to a mock sign-in page.

```sh
npx playwright install chromium
npm run test:smoke
```

With Edge installed, you can skip the browser download and set `$env:QA_BROWSER_CHANNEL = "msedge"` in PowerShell before running the smoke test.

## Coverage

| Spec | Cases | Behavior |
| --- | ---: | --- |
| [API](tests/api.spec.ts) | 5 | Create, retrieve and remove an employee, check invalid inputs |
| [Sessions](tests/auth.spec.ts) | 2 | Redirect signed-out visitors and end sessions |
| [Self-service](tests/ess.spec.ts) | 3 | Check invalid login and role restrictions |
| [Employee form](tests/pim.spec.ts) | 1 | Require a first name |
| [Onboarding](tests/e2e.spec.ts) | 1 | Create an employee with a login and verify first sign-in |

## Run against an authorized sandbox

**The live suite creates and deletes records.** Use an isolated, disposable OrangeHRM test instance with synthetic data and a dedicated test administrator. The suite expects the application at the root of the origin, API v2 under `/web/index.php/api/v2`, and ESS role ID 2.

1. Copy `.env.example` to `.env` and fill in the origin, username and password locally. Use HTTPS or HTTP on localhost.
2. Review the test cases, then set `ALLOW_TEST_WRITES=yes` in that file.
3. Run `node --env-file=.env node_modules/@playwright/test/cli.js test`. If the variables are already exported, use `npm run test:live`.

The API scenarios share state. Run the complete spec in order. A single worker uses a random marker for each run. [Cleanup helpers](support/api-helpers.ts) check record ownership before deletion. An interrupted run may leave records behind.

Local evidence goes into `artifacts/`. Review cleanup outcomes there and keep the directory private. Screenshots, traces and video are disabled. The text scanner checks for known passwords and cannot guarantee that every sensitive field is detected.
