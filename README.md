<div align="center">

# OrangeHRM · Playwright & TypeScript

**Can a new employee sign in, see the right menus, and leave no test data behind?**

[Onboarding walkthrough](#one-employee-two-sessions) · [Test coverage](#test-coverage) · [Run locally](#run-locally) · [About me](#about-me)

</div>

I built this suite to follow an employee from the administrator’s first click to the employee’s first sign-in. The browser shows what each person sees. API checks tell me whether the application saved the right records and removed them during cleanup.

| Playwright scenarios | Spec files | Offline helper tests | Browser smoke test |
| :---: | :---: | :---: | :---: |
| **12** | **5** | **6** | **1** local replay of an existing scenario |

## One employee, two sessions

The [nine-step onboarding test](tests/e2e.spec.ts) starts with a practical problem. An administrator can see a new employee in the directory, but that alone tells us very little about whether the employee can use the account.

| Stage | What the test does | What could go wrong |
| --- | --- | --- |
| **1 · Create** | Creates an employee with login access and captures the employee and user IDs. | The personnel record exists, but the login was never created. |
| **2 · Find** | Searches by name and employee ID, then compares the user record with the captured ID. | A stale row or a similar name makes the search look successful. |
| **3 · Switch roles** | Checks the Employee Self-Service (ESS) role, signs out the administrator and signs in as the employee. | The new credentials fail or the user has the wrong role. |
| **4 · Check access** | Checks that Admin, PIM, Recruitment and Maintenance are absent from the employee menu. | The employee sees privileged navigation. [Separate ESS cases](tests/ess.spec.ts) also check direct navigation. |
| **5 · Clean up** | Signs out, removes the test user before the employee and searches for both again. | A leftover account interferes with the next run. |

### Why I check twice

A validation error can look correct in the UI while a record still gets saved. In [TC-API-006 and TC-API-009](tests/api.spec.ts), I check both the HTTP response and the result of a follow-up search. The request must return **422** and the search must find **zero** matching records.

That distinction matters during cleanup too. If the lookup fails, we don’t know whether the record exists. The [cleanup helpers](support/api-helpers.ts) stop the deletion and report the failure. The [offline tests](unit/helpers.test.ts) exercise this behavior with simulated responses.

## Test coverage

| Spec | Cases | Main checks |
| --- | ---: | --- |
| [Employee and user APIs](tests/api.spec.ts) | 5 | Create, retrieve and delete an employee. Reject a missing first name and a short password. |
| [Sessions](tests/auth.spec.ts) | 2 | Redirect a signed-out visitor. Revisit the dashboard after logout and check that the side panel is gone. |
| [Employee self-service](tests/ess.spec.ts) | 3 | Show feedback for an incorrect password and check access to two admin pages. |
| [Employee form](tests/pim.spec.ts) | 1 | Block submission without a first name. |
| [Onboarding](tests/e2e.spec.ts) | 1 | Follow one account across the admin and employee sessions. |

## Run locally

Use **Node.js 24** and npm. The first check needs no OrangeHRM account or browser installation.

```sh
git clone https://github.com/hussieny/orangehrm-playwright.git
cd orangehrm-playwright
npm ci
npm test
```

Look for **6 passing helper tests** and **12 tests in 5 files**. This command checks TypeScript, runs the helper tests and lists the Playwright cases. It does not run the 12 cases against OrangeHRM.

### Try one browser test without an account

```sh
npx playwright install chromium
npm run test:smoke
```

The [local smoke test](unit/redirect-smoke.mjs) starts a temporary server on your machine and runs **TC-AUTH-001** against a simulated sign-in redirect. To use an installed copy of Edge instead, set `$env:QA_BROWSER_CHANNEL = "msedge"` in PowerShell and run `npm run test:smoke`.

<details>
<summary><strong>Run all 12 scenarios on an OrangeHRM sandbox</strong></summary>

> [!WARNING]
> The live suite creates and deletes records. Use a disposable instance you’re authorized to test, synthetic data and a dedicated test administrator.

1. Install Chromium as shown above or choose Edge. Copy [`.env.example`](.env.example) to `.env` locally.
2. Set `ORANGEHRM_URL` to the application origin, with no path. Use HTTPS or local HTTP. Set `ORANGEHRM_USERNAME` and `ORANGEHRM_PASSWORD` locally.
3. Check that the instance uses `/web/index.php/api/v2` and ESS role ID `2`. Review the cases and set `ALLOW_TEST_WRITES=yes` when ready.
4. Run the suite from the repository root.

```sh
node --env-file=.env node_modules/@playwright/test/cli.js test
```

If you already exported the variables, use `npm run test:live`. The API cases share state, so run the complete spec in order.

**After a run**, check `artifacts/<run-id>/sc/` for cleanup outcomes and `artifacts/<run-id>/evidence-progress/` for the last completed steps. Interrupted runs can leave records behind. Keep the artifacts private. The [scanner](support/secret-scan.ts) checks for known passwords, but other sensitive data can remain.

</details>

## About me

I’m [Ahmed Elhussieny](https://github.com/hussieny), a Software Quality Engineer. I’ve automated **300+ scenarios** with Selenium WebDriver and SHAFT Engine using Java, TestNG and Maven. My manual testing work also includes reviewing requirements, testing APIs with Postman and checking data integrity with SQL.

In this project, I brought that experience to **Playwright and TypeScript**. One example is the [search helper](support/ui-search.ts). It waits for the loading indicator to clear, compares the row count with the API response and checks that each row contains the search term. That catches a table still showing the previous search, even when the table is already visible.

For the work that comes before automation, see my [AI QA Framework](https://github.com/hussieny/ai-qa-framework). It shows how I turn requirements into reviewed test cases and decide which ones to automate.
