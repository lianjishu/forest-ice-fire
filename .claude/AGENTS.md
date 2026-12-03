# Repository Guidelines

## Project Structure & Module Organization

Use this structure for the Forest Ice and Fire game:

- `client/`: H5 + TypeScript + Phaser 4 game client, Socket.IO integration, UI, and static assets.
- `server/`: Node.js + TypeScript authoritative game server, room management, synchronization, and level logic.
- `shared/`: Versioned level data, Socket.IO message types, protocol constants, and validation schemas used by both sides.
- `tests/`: Client and server tests, including two-player integration scenarios.
- `deploy/`: Nginx configuration and deployment examples.
- `.claude/docs/`: Architecture notes, protocol documentation, and operating instructions.
- `.claude/skills/`: Project-local development skill guides and indexes.

Keep gameplay rules on the server. The client should render state and send player input rather than determine match outcomes.

## Architecture & Scope

Build a two-player Fireboy and Watergirl browser game using Phaser 4 and Socket.IO over WebSocket. Use Fastify for the Node.js HTTP/Socket.IO server. Require two connected players before starting, implement 2–3 levels, and deploy the static client through Nginx. Keep state server-authoritative with ordered messages, sequence numbers, heartbeats, timeouts, and explicit disconnect handling.

The client may predict local movement for responsiveness, but the server remains authoritative for collisions, hazards, deaths, pickups, and level completion.

## Build, Test, and Development Commands

The repository is currently unscaffolded, so no build scripts are available yet. Initialize the pnpm workspace and package manifests before using these planned commands from the repository root:

```bash
corepack enable
pnpm install
pnpm dev
pnpm test
pnpm build
pnpm typecheck

# Run one workspace package independently
pnpm -F @forest-ice-fire/client dev
pnpm -F @forest-ice-fire/server dev
```

Validate deployment configuration with `nginx -t`. Document any additional commands in the relevant package README.

Use pnpm for all dependency management. Commit only `pnpm-lock.yaml`; do not add `package-lock.json` or `yarn.lock`. CI must use `pnpm install --frozen-lockfile`, and `client`/`server` must consume `shared` through `workspace:*`. The test runner has not been selected yet; do not assume Vitest or Jest. Once selected, document package-specific and single-test commands in the relevant package README.

## Coding Style & Naming Conventions

Use two-space indentation, semicolons, ES modules, `camelCase`, and TypeScript types in both client and server code. Keep shared protocol types in `shared/` and avoid duplicating message shapes.

Define Socket.IO events consistently, for example:

```json
{ "type": "player_input", "seq": 42, "payload": { "action": "jump" } }
```

Validate event names, payloads, sequence numbers, and payload sizes at network boundaries.

## Testing Guidelines

Name frontend and server tests `*.test.ts`. Cover room joining, two-player start gating, disconnect and reconnect behavior, duplicate or out-of-order messages, level completion, and invalid input. Run multiplayer smoke tests with two browser sessions and include results in change descriptions.

## Commit & Pull Request Guidelines

This repository uses Git. Inspect `git status` and `git diff` before changing files, and preserve unrelated user changes. Follow the commit conventions defined in [docs/commit-conventions.md](docs/commit-conventions.md). Pull requests should describe behavior changes, list tests run, explain protocol or deployment impact, and include screenshots for UI changes.

## Security & Configuration

Never commit credentials or server secrets. Load configuration from environment variables, use `wss://` in production, rate-limit client messages, and keep Nginx static hosting separate from the Node.js service.
