# Testing

KnockScout runs three automated layers on every pull request. CI is defined in [`.github/workflows/ci.yml`](../.github/workflows/ci.yml).

## Lint

```bash
npm run lint
```

Oxlint is the first CI step. The config in [`.oxlintrc.json`](../.oxlintrc.json) matches the current tree: correctness rules fail the build, and noisy unused-code warnings stay warnings. Client files under `src/` must not import server-only modules from `api/`. Vitest also enforces that with [`src/__tests__/noServerImports.test.js`](../src/__tests__/noServerImports.test.js). Test files may import `api/` helpers.

## Unit and API tests

```bash
npm test
```

Vitest covers `src/` and `api/`. [`api/_lib/__tests__/concurrentCollectionDeletes.test.js`](../api/_lib/__tests__/concurrentCollectionDeletes.test.js) checks store-level parallel deletes. [`api/_lib/__tests__/concurrentApiDeletes.test.js`](../api/_lib/__tests__/concurrentApiDeletes.test.js) uses an in-memory KV fake to assert that 10 parallel API deletes leave no survivors for lists, quotes, forms, paths, tasks, and outreach templates, and that concurrent list creates all persist.

## Browser tests

```bash
npm run test:e2e:install
npm run test:e2e
```

Playwright builds the app with `VITE_E2E=1`, serves that local production bundle, and drives Chromium and WebKit at phone (`390x844`) and desktop (`1440x900`) sizes. Auth is a localhost-only stub. `/api/*` is mocked in the browser: no Firebase, Landstats, Google tiles, or email. Failed runs keep traces under `test-results/`.

Covered flows: signed-out Sign In shell, restricted vs owner menus, desktop Home and sidebar icons, share-link revoke, and create/delete for a lead, list, and quote.
