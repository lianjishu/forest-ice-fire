# Server package

Authoritative Fastify + Socket.IO service. The server owns room state, simulation, validation, and gameplay results.

```bash
pnpm --filter @forest-ice-fire/server dev
pnpm --filter @forest-ice-fire/server build
pnpm --filter @forest-ice-fire/server typecheck
```

Health endpoints:

- `GET /healthz`: process liveness.
- `GET /readyz`: protocol and service readiness.

Run all tests with `pnpm test`, or filter with `pnpm exec vitest run server/src`.
