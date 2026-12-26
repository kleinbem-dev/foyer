# Architecture

Foyer is a pure static SvelteKit 5 SPA (`ssr = false`, `prerender = true`, `200.html` fallback) backed by an optional NixOS Caddy module and a standalone GitHub attention-feed collector.

## Module Boundaries

| Layer | Path | Responsibility |
|---|---|---|
| Schema & config | `src/lib/types.ts`, `src/lib/config.ts` | Runtime `/config.json` types, parser (`parsePortalConfig`), loader (`loadPortalConfig`), URL allowlisting, and unknown-key diagnostics. Must stay free of Svelte/browser value imports so Node runs `src/lib/config.ts` directly. |
| Deploy validator | `tools/check-config.mjs`, `nix/check-config.nix` | `foyer-check-config` CLI that executes `parsePortalConfig` directly against deployment JSON before Caddy serves it. |
| Domain logic | `src/lib/portal.ts` | Pure bookmark validation, `⌘K` multi-token search (`#host`, `@category`, `!network`, `>`), category grouping, health aggregation, and Open-Meteo response parsing. |
| Telemetry & polling | `src/lib/poll.ts`, `src/lib/data/gatus.ts`, `src/lib/data/attention.ts` | Visibility-aware request poller (`startPolling`) with per-call `AbortController` ownership, Gatus `/api/v1/endpoints/statuses` snapshot decoding (`fetchGatusSnapshot`), and attention-feed validation (`parseAttentionFeed`, `parseAttentionFeedTime`). |
| UI & page coordinator | `src/routes/+layout.svelte`, `src/routes/+page.svelte`, `src/lib/components/` | Svelte 5 runes UI (`Header.svelte`, `WeatherWidget.svelte`, `HostBar.svelte`, `LayoutToggle.svelte`, `BookmarksSection.svelte`, `AttentionPanel.svelte`, `CategorySection.svelte`, `ServiceCard.svelte`, `CommandPalette.svelte`) styled with Tailwind CSS v4 and `@kleinbem/web-config`. Modals use native `<dialog>` (`showModal()`). |
| Packaging & NixOS | `nix/package.nix`, `nix/module.nix`, `nix/module-test.nix`, `nix/attention-github/` | Sandboxed `buildNpmPackage` SPA build with Caddy smoke test, `services.foyer` NixOS module with same-origin Gatus proxy and `/feed/`, and `foyer-attention-github` feed generator (`nix/attention-github/attention-github.sh`). |

## Key Invariants

- **Direct Node execution for config**: `src/lib/config.ts` and `src/lib/types.ts` must never import Svelte runtime modules or Vite-only aliases so `tools/check-config.mjs` and `test/` run under plain `node --test`.
- **Single config schema**: Every new config key must be registered in the `*_KEYS` sets inside `src/lib/config.ts`; unknown keys are surfaced by both the browser UI and `foyer-check-config`.
- **Safe URLs & accessible tokens**: All user-supplied or config-supplied URLs pass scheme allowlisting before rendering as links. Semantic tokens from `@kleinbem/web-config` are used consistently (`text-fg` on `bg-surface-high`, `text-accent-soft-fg` for accent text links) so both dark and light themes pass WCAG AA contrast.
- **Attention-feed contract**: Items emitted by `nix/attention-github/attention-github.sh` must always satisfy `parseAttentionFeed` in `src/lib/data/attention.ts`.
