# Client package

Vite + TypeScript + Phaser 4 browser client. Rendering and input prediction never become authoritative.

```bash
pnpm --filter @forest-ice-fire/client dev
pnpm --filter @forest-ice-fire/client build
pnpm --filter @forest-ice-fire/client typecheck
```

Browser tests live in `../tests/e2e/*.spec.ts` and run with `pnpm test:e2e`. Unit tests can be filtered with `pnpm exec vitest run client/src`.

## Art preview (dev only)

`http://127.0.0.1:5273/art-preview.html?level=ice-cave-01` renders any level's full art from the
shared level data - no server, no room, no playthrough. Keys: `1/2/3` switch levels, arrows/WASD
pan, `Q/E` zoom, `R` recentre on the spawn, `G`/`C` toggle the collected-gems / activated-checkpoint
overlays. The page is served by `vite dev` from disk but is not a build entry, so it never ships.
