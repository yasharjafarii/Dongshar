# AGENTS.md — Dongshar (دنگشار)

## Scope and existing instructions

Apply these repository-wide instructions to Codex work in this repository. Respect any more specific instructions in subdirectories and the user's current request. Preserve the existing product behavior, Persian UX, data formats and release procedures unless the user explicitly requests a change.

Read the relevant sections of `README.md`, `CHANGELOG.md`, `scripts/WEB-BUILD.md`, `server/README.md`, `LINUX.md` and `SETUP-EMAIL-AND-DOMAIN.md` before changing their respective areas. Check `package.json`, `playwright.config.mjs` and `wrangler.jsonc` for the current commands and configuration; do not assume this document supersedes future updates to them.

## Architecture (current v8 baseline)

- Persian, RTL, responsive PWA using native browser JavaScript ES modules, HTML and CSS; Vazirmatn fonts. Source UI lives in `public/*.js`, CSS, and shell templates under `scripts/`. There is no React, Next.js, TypeScript, Supabase or PostgreSQL dependency in the current package.
- `src/worker.js` provides the Cloudflare Worker API, auth and scheduled tasks. Domain modules in `src/` cover participants, expenses/items, personal ledgers, statements, backup/restore and email auth. Shared accounting logic is in `public/ledger.js`; calendar conversion, imports and other shared helpers are in `public/`.
- Cloudflare D1 (SQLite-compatible) is bound as `DB`; ordered SQL migrations are in `migrations/`. The self-hosted path uses Node.js 24+, `server/server.mjs` (the npm start and Docker entry point), and `server/database.mjs` with node:sqlite and a D1-compatible adapter. There is also an alternate entry point in `server/index.mjs`; do not assume identical configuration. Keep both supported runtime paths compatible when modifying shared code.
- `scripts/build-web.mjs` uses esbuild to produce versioned web assets, shell HTML, service worker and generated security policy. See the build contract below.
- `tests/*.test.mjs` use Node's built-in test runner and real in-memory SQLite fixtures; `tests/browser/*.spec.mjs` use Playwright Test. Existing deployment targets are Cloudflare and self-hosted Docker/Linux/Coolify, not Vercel.

## Codex Web Development Pro — skill routing

At the start of substantive work, identify the task, existing conventions, and relevant locally available skills. Invoke the matching skills explicitly (e.g. `$frontend-design`) or load them through Codex's skill selection. Use only the ones needed; names can be prefixed by an installed plugin or vary with upstream releases. Do not invent availability. If a skill is missing, disabled, or incompatible, state that and follow this repository's equivalent workflow. Do not install additional tools, plugins or packages without a concrete need and the user's authorization.

| Situation | Skill / workflow |
| --- | --- |
| New or changed visual interface | `frontend-design` (Anthropic): design direction and implementation using existing native JS/CSS. Preserve product identity. |
| UX, responsiveness and accessibility review | `web-design-guidelines` (Vercel): audit the resulting UI, not a second competing redesign. Apply framework-independent guidance. |
| Browser interaction and visual QA | `playwright-cli` (Microsoft) when available for exploratory checks; use this repo's existing `@playwright/test` suite for repeatable regressions. |
| Feature planning and development | Superpowers: brainstorming / writing-plans for substantial requests; test-driven-development for behavior changes, requesting-code-review and verification-before-completion before claiming success. Explicitly confirm unresolved product decisions. |
| Bugs and failing tests | Superpowers systematic-debugging: reproduce, collect evidence, isolate root cause, then make the smallest fix and add a failing-before/passing-after regression. |
| Security-sensitive work or requested audit | Codex Security plugin / threat-model workflow when available; review trust boundaries, server-side authorization, privacy and abuse resistance. Use only authorized local or staging targets. |
| React component performance / composition | **Not applicable now.** `vercel-react-best-practices` / `react-best-practices` and `vercel-composition-patterns` / `composition-patterns` only if React is actually adopted with user approval. |
| Next.js caching | **Not applicable now.** `next-cache-components-optimizer` only if Next.js and the relevant caching features are actually adopted. |
| Supabase and Postgres | **Not applicable now.** `supabase` and `supabase-postgres-best-practices` only if that stack is adopted; D1 and SQLite are not Postgres. |
| Deployment | Use existing Cloudflare or self-hosted release docs; `deploy-to-vercel` only for an explicitly authorized Vercel migration. Never change providers to satisfy a skill. |

Do not stack overlapping UI-builder or browser workflows merely because they are installed. Use the existing project constraints and test runner as the source of truth. Superpowers guides the engineering process; it does not authorize a deploy, destructive action, unrelated refactor, plugin installation, or delegation.

## Workflow and code quality

1. Inspect git status, relevant files, existing tests and the actual failing behavior. Keep unrelated user changes intact.
2. For substantial features, state requirements, acceptance criteria, impacted modules, persistence implications and a small test plan before coding. For a bug, collect reproducible evidence first.
3. Prefer extending existing modules and patterns to broad rewrites. Avoid new dependencies or frameworks without a clear reason and approval. Use the existing npm lockfile and Node 24 LTS.
4. For a behavior change, add or adapt a regression test that exercises the observed behavior, verify it fails for the right reason, implement the fix, then rerun it. Prefer the existing test fixtures and shared calculation functions.
5. Run the relevant quality gates below; inspect diffs, check unrelated behavior and report exact results. Review generated changes separately.
6. Do not automatically commit, push, merge, publish, deploy, run remote migrations or modify external accounts just because the implementation is complete.

## Accounting and data integrity

- Preserve integer minor-unit money calculations (including toman/rial distinction, currency precision, Persian/Arabic digits) and tested rounding/remainder handling. Do not introduce floating-point shortcuts or sum unrelated currencies. Validate that split shares add exactly to the original total.
- Keep expense payer/split/settlement behavior, item allocations, personal accounts and multi-user balances consistent across UI, API, export/import and statements. Cover edge cases and repeated operations.
- Keep authorization, idempotency, optimistic concurrency/version checks and atomic writes intact. Test retries, duplicate clicks, stale edits and partial failure.
- Add new numbered migrations rather than editing already-applied ones. Validate clean installs and upgrades from representative previous schema using disposable fixtures, maintaining compatibility with D1 and the self-hosted SQLite adapter. Never use or overwrite a production database, backup or financial record during tests.

## UI/UX and PWA

- Keep `lang="fa"`, RTL, Persian copy, Vazirmatn, existing design tokens/themes and Jalali/locale conventions. Use native semantic elements and accessible names; maintain keyboard navigation, visible focus, logical RTL layout, contrast, touch targets and reduced motion.
- Preserve mobile, tablet and desktop usability, including dialogs, long Persian text, large values and mixed RTL/LTR content. Check at representative widths (e.g. 390, 768 and 1440 px). Do not hide useful actions or introduce horizontal overflow.
- Check loading, empty, error, retry, offline, expired-session and disabled states. Do not lose unsaved drafts or leave write controls associated with a previously selected group/person after navigation.
- Follow `scripts/WEB-BUILD.md`: edit source, not hashed assets directly; after JS/CSS/shell changes run `npm run build:web` and include corresponding generated `public/assets/`, `public/build.json`, `public/index.html`, `public/sw.js`, `public/_headers`, and `src/shell-policy.js` changes.
- Preserve content-addressed asset compatibility, coherent service-worker releases, CSP hashes and safe shell caching. Never cache private API data in the service worker or persistent browser storage.

## Local quality gates

Use the existing scripts; do not fabricate a lint/typecheck script or replace the test runner. Node 24+, lockfile-matched dependencies and an isolated local environment are prerequisites.

```sh
npm ci
npm run check
npm test
npm run build:web
```

Run syntax checks and appropriate targeted unit/API tests during implementation, then the full `npm test` for substantive changes. Run the web build when frontend source or shell assets change. For documentation-only changes, review the text and diff; rebuilding or running application tests is unnecessary unless otherwise requested.

### Real browser checks

For behavior, visual, auth, API, storage or PWA changes impacting the rendered application, use the existing local Wrangler workflow (not the public website):

Terminal A:
```sh
npm run db:local
npm run dev
```

Terminal B:
```sh
npx playwright test
```

The current Playwright config targets `http://127.0.0.1:8787`, a single worker, and the installed Microsoft Edge Chromium channel. Start the local server before the run and verify that the target is local and uses a disposable test database. The suite can create accounts and mutate data. Do not redirect it to a live site or personal database. If Edge is unavailable, use an isolated config without the `msedge` channel and installed Playwright Chromium (see README); do not silently change the committed browser configuration.

- Select focused existing specs while developing, then run the full suite for cross-cutting changes. For example: `npx playwright test tests/browser/reliability.spec.mjs`. Add regressions under `tests/browser/` as needed.
- Exercise relevant existing flows: demo and registration/login; group creation and invitation with separated browser contexts; expenses, rounding and receipts; comments, settlement and export/import; personal accounts and permissions; backup/restore; interrupted requests, retry and PWA/cache behavior.
- Use role/label locators and observable assertions instead of arbitrary sleeps. Check unexpected browser exceptions, failed network calls, responsive overflow and meaningful desktop/mobile screenshots. Never upload traces/screenshots containing real financial data, credentials or invitations.
- Optional targeted local diagnostics: `node scripts/probe-browser.mjs http://127.0.0.1:8787` and `node scripts/smoke-browser.mjs http://127.0.0.1:8787`. Always pass the local URL explicitly; the probe defaults to the public origin, and smoke creates a test account.
- Report failures and environment blockers. Never imply a browser test passed if it was not executed. For changes to the self-hosted path, also exercise that path using an explicitly isolated database and loopback host, with no production credentials.

## Security, privacy and release boundaries

- Check server-side ownership/group membership and action authorization independently of UI controls. Test cross-user access and negative paths, input validation, parameterized SQL, origin/CSRF protections, secure session cookies, escaping and safe errors. Maintain password/recovery token hashing, rate limiting, invite confidentiality and backup/restore protections.
- Treat email credentials, session cookies, recovery keys, invite links, financial records, receipts and backups as sensitive. Do not log them, commit them, copy them into agent prompts or transmit them to an unapproved service. Use synthetic fixtures and redacted evidence.
- Review applicable dependency/security findings and validate fixes with tests. Document confirmed issues by severity and evidence; do not claim a complete security audit or guarantee without actually performing one.
- Treat all live operations as separately authorized: `npm run deploy`, `deploy.cmd`, Wrangler remote migrations/exports, Docker/Coolify updates, server restart, DNS/TLS/email configuration, and production smoke tests. Confirm the target, backup/rollback plan, and user approval before performing them. No automatic merge or production deploy.

## Completion report

Summarize the task, files changed, skills actually used and why, commands run with pass/fail/skip results, remaining risks, and any manual verification needed. For UI work include the checked flows and viewport sizes; for accounting/security changes include the invariants and negative cases verified. Label unexecuted checks as not run.
