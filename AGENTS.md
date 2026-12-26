# AGENTS.md

Guidance for AI assistants working on Foyer.

## Architecture

See `docs/architecture.md` for module boundaries and invariants.

Foyer is a pure static SvelteKit 5 SPA (`ssr = false`, `prerender = true`, `200.html` fallback) styled with Tailwind CSS 4 and `@kleinbem/web-config`.

- **`src/lib/config.ts`**: Runtime `/config.json` parser and loader (`parsePortalConfig`, `loadPortalConfig`, URL scheme sanitization, duplicate-ID filtering). Upstream ships a neutral default in `static/config.json`; fleet deployments inject site inventory via `/config.json`. `parsePortalConfig(raw, problems)` also describes everything it drops or does not know; a new config key goes into its `*_KEYS` list, or it is reported as unknown.
- **`tools/check-config.mjs`** + **`nix/check-config.nix`**: `foyer-check-config`, the same parser as a CLI for deploy pipelines (Node runs `src/lib/config.ts` directly, so that file and `types.ts` must stay free of value imports Node cannot resolve).
- **`src/lib/portal.ts`**: Pure domain logic for bookmark validation/creation, multi-token `⌘K` palette search (`#host`, `@category`, `!network`, `>`), category grouping, health metrics, and Open-Meteo parsing.
- **`src/lib/data/gatus.ts`**: Optional client-side Gatus `/api/v1/endpoints/statuses` health polling and endpoint resolution (`fetchGatusSnapshot`: status plus response time, check history and failure reason per endpoint).
- **`src/lib/poll.ts`**: `startPolling`, the visibility-aware poller behind the Gatus and attention-feed refresh; each call owns and aborts its own requests.
- **`src/lib/data/attention.ts`**: The "Needs attention" list: services that are down plus the optional `attentionUrl` JSON feed (`parseAttentionFeed` validates it; `parseAttentionFeedTime` reads when the feed was written).
- **`src/lib/components/`**: Svelte 5 runes UI components (`Header`, `WeatherWidget`, `HostBar`, `LayoutToggle`, `BookmarksSection`, `AttentionPanel`, `CategorySection`, `ServiceCard`, `CommandPalette`). Modals use native `<dialog>` (`showModal()`).
- **`test/`**: Hermetic Node `node:test` + Svelte 5 SSR test suite (`test/setup.ts` compiles `.svelte` and `.svelte.js`/`.svelte.ts` on the fly with zero extra npm dependencies).
- **`nix/package.nix`**: `nixpkgs`-compliant `buildNpmPackage` derivation (`fetchNpmDeps`, `strictDeps = true`, `__structuredAttrs = true`, `checkPhase`, `installCheckPhase`, and offline Caddy `passthru.tests.smoke`).
- **`nix/module.nix`**: `nixosModules.default` (`services.foyer`): the package behind Caddy with the SPA fallback, `/config.json` from checked `settings` or a run-time `configFile`, `/feed/` and the same-origin Gatus proxy. VM test: `nix/module-test.nix` (`checks.<linux>.module`).
- **`nix/attention-github/`**: `foyer-attention-github`, a shell script (curl + jq) that writes an attention feed from public GitHub data, with its package, the NixOS module `nixosModules.attention-github` (`services.foyer.attention.github`) and a VM test against a stand-in API (`checks.<linux>.attention-github`). Its items must stay valid for `parseAttentionFeed`.

## Development & Verification

```bash
just dev          # Run Vite dev server
just test         # Run unit and SSR component tests
just check        # Run svelte-check and TypeScript checks (--fail-on-warnings)
just build        # Build static production assets
nix flake check   # Run sandboxed package build, checks, installCheck, and Caddy smoke test
```

When editing `.svelte` files, verify with the `svelte-code-writer` skill (`npx -y @sveltejs/mcp svelte-autofixer <file>`).

## TypeScript

`typescript` is aliased to `@typescript/typescript6` and TypeScript 7 sits beside it as
`@typescript/native`: `svelte-check` and the Svelte tooling need the TS 6 JavaScript API, which the
native TS 7 compiler does not ship. Same setup in every fleet Svelte repo.
