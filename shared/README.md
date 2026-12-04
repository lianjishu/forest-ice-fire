# Shared package

Contains protocol constants, Zod schemas, level data, and deterministic gameplay types used by the client and server.

```bash
pnpm --filter @forest-ice-fire/shared build
pnpm --filter @forest-ice-fire/shared typecheck
```

All tests use `*.test.ts`. Run the full suite with `pnpm test`, or one file with `pnpm exec vitest run shared/src/levels/levels.test.ts`.
