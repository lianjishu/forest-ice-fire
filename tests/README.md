# Integration and browser tests

Protocol and two-player integration tests use `*.test.ts` and run with Vitest. Browser tests use `*.spec.ts` and run with Playwright.

```bash
pnpm test
pnpm test:e2e
pnpm exec playwright install chromium firefox
```

The Playwright configuration starts the server and client automatically. Filter integration tests with `pnpm exec vitest run tests/server-scaffold.test.ts` or browser tests with `pnpm exec playwright test -g "loads the game shell"`.
