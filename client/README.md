# Client package

Vite + TypeScript + Phaser 4 browser client. Rendering and input prediction never become authoritative.

```bash
pnpm --filter @forest-ice-fire/client dev
pnpm --filter @forest-ice-fire/client build
pnpm --filter @forest-ice-fire/client typecheck
```

Browser tests live in `../tests/e2e/*.spec.ts` and run with `pnpm test:e2e`. Unit tests can be filtered with `pnpm exec vitest run client/src`.
