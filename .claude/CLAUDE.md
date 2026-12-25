# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Repository status

The pnpm workspace is scaffolded with `client/`, `server/`, `shared/`, and `tests/` packages. The implementation is in progress; consult `.claude/plans/forest-ice-fire-implementation.md` for the current phase and acceptance status.

## Where to pick up

Session handoffs live in `.claude/docs/`, newest first. When one exists for the work at hand, read it before touching code — it records the measured root cause, what has already been fixed, and what remains.

| Document | Covers |
|---|---|
| `.claude/docs/session-handoff-2026-12-25-room-canvas-overlay.md` | 房间画布垫底、房间信息与选角 UI 叠加；森林关只读动态英雄预览；短视口内部滚动与房间零移动输入 |
| `.claude/docs/session-handoff-2026-12-22-lobby-hero-prompt.md` | 2026-12-22 大厅移除「选择元素」、房间新增「请选择你的英雄！」提示；元素改为选英雄决定（房主火/客人冰，加入自动重试），重连持久化实际元素；E2E 适配与验证 |
| `.claude/docs/session-handoff-2026-12-21-character-selection.md` | Character selection complete: 6 characters (3 art sets × fire/ice), `room:select-character` protocol with legacy compatibility, per-character rendering/animation, room selection panel with live previews, unit/integration/E2E coverage |
| `.claude/docs/session-handoff-2026-12-04-phase6-sync-security.md` | Phase 6 complete: epoch/duplicate-snapshot sync fixes, origin allowlist, trust-proxy IP, control-message limits, structured redacted logging, deterministic weak-network and hostile-payload tests |
| `.claude/docs/session-handoff-2026-12-04-phase5-complete.md` | Phase 5 complete: three client-sync bugs fixed (gems, checkpoints, countdown), render integration tests added, basic E2E green 3x |
| `.claude/docs/session-handoff-2026-12-04-art-pass.md` | Kenney art for all three levels; character size and camera fixes |
| `.claude/docs/art-assets-research.md` | CC0 asset selection for the three levels, sources, and rendering pitfalls |
| `.claude/docs/session-handoff-2026-12-03-standing-takeoff.md` | Standing-takeoff routes: all three levels pass in the browser; remaining work is repeat-run stability |
| `.claude/docs/session-handoff-2026-12-03-route-calibration.md` | Offline verifier and closed-loop jump (done); superseded failure-recovery analysis |
| `.claude/docs/session-handoff-2026-12-02-input-sequence-fix.md` | Server input-sequence fix (done) and the remaining three-level E2E route recalibration (superseded) |
| `.claude/docs/how-to-test-multiplayer.md` | Testing the two-player mode without a second person |
| `.claude/docs/session-handoff-2026-12-02-phase-5-full-run.md` | Root-cause analysis of the earlier full-run failure (superseded) |

Each handoff ends with a checklist for the next session.

## Commands

```bash
corepack enable
pnpm install
pnpm dev          # shared build, then client and server in parallel
pnpm build        # build all packages
pnpm test         # Vitest unit and integration tests
pnpm test:e2e     # Playwright browser tests
pnpm typecheck    # strict TypeScript checks
pnpm lint         # ESLint
pnpm format:check # Prettier check
```

Run a workspace independently:

```bash
pnpm -F @forest-ice-fire/client dev
pnpm -F @forest-ice-fire/server dev
pnpm -F @forest-ice-fire/shared build
pnpm -F @forest-ice-fire/client test
pnpm -F @forest-ice-fire/server test
```

Tests are named `*.test.ts`; browser tests are named `*.spec.ts`. Each package README documents its single-test filter syntax. Deployment configuration should be checked with `nginx -t`. Use `pnpm install --frozen-lockfile` in CI, commit only `pnpm-lock.yaml`, and link the shared package with `workspace:*`.

## Planning files

All project plan files live under `.claude/plans/`. Keep `.claude/plans/forest-ice-fire-implementation.md` as the canonical implementation plan; do not create a second copy in the user's global plan directory.

## Architecture

The monorepo has three runtime packages plus integration tests and deployment configuration:

- `client/`: Vite + TypeScript + Phaser 4 browser game. Renders authoritative state, sends input, and may predict local movement for responsiveness.
- `server/`: Node.js + TypeScript with Fastify and Socket.IO. Owns room management, the two-player start gate, fixed-timestep simulation, input validation, snapshots, sequence numbers, heartbeats, timeouts, and disconnect/reconnect behavior.
- `shared/`: Socket.IO message types, protocol constants, level data, and validation schemas used by both client and server. Add or change message shapes here rather than duplicating them in either package.
- `tests/`: Protocol and two-player integration tests.
- `deploy/`: Nginx configuration. Nginx serves the static client build and reverse-proxies WebSocket/WSS separately from the Node.js service.

The central invariant is **server authority**: the client may send input and predict rendering, but must not determine collisions, hazards, deaths, pickups, or level completion. Client predictions must accept server correction.

Messages use Socket.IO over WebSocket with ordered events, sequence numbers, and snapshots. Validate event names, payloads, sequence numbers, and payload sizes at network boundaries, and rate-limit client messages. Production uses `wss://`; Nginx must correctly handle WebSocket upgrade requests.

## Conventions

Use two-space indentation, semicolons, ES modules, `camelCase`, and TypeScript types in both client and server code. Keep gameplay rules and protocol definitions on the server/shared side. Project documentation under `.claude/docs/` and `.claude/skills/` is written in Chinese; keep additions consistent.

Follow the commit conventions in [docs/commit-conventions.md](docs/commit-conventions.md). Multiplayer changes should include two-browser smoke-test results in the change description.

## Project skills

`.claude/skills/README.md` is the index for project-local Phaser and game-development skills. Load relevant guides from their `SKILL.md` rather than retyping their advice:

- Client setup: `phaser-core` → `phaser-arcade-physics` → `input-systems`
- Movement: `platformer` → `physics-tuning` → `phaser-arcade-physics`
- Levels: `platformer` → `level-design` → `camera-systems`
- UI and feedback: `game-ui-ux` → `game-feel`

`.claude/skills/superpowers/` contains general implementation workflow skills such as brainstorming, writing/executing plans, TDD, debugging, and code review. Gameplay/feel skills do not override the server-authoritative networking rules above.

`.claude/docs/参考.md` documents the Phaser 4 docs MCP (`search_phaser_docs`, `read_phaser_doc`, `list_phaser_docs`). Use it to verify Phaser 4 APIs when available; Phaser 4 and Phaser 3 APIs are not interchangeable.
