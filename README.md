# Foyer

Lightweight static homelab portal and service launchpad built with SvelteKit 5, Tailwind CSS 4, and [`@kleinbem/web-config`](https://github.com/kleinbem/web-config).

Foyer compiles to a pure static SPA (`index.html`, `200.html`, `_app/`) with zero backend process or database, and loads its service and host catalogue at runtime from `/config.json`.

## Features

- **Runtime `/config.json` Catalogue**: Deploy one immutable static build anywhere and mount or serve `/config.json` per environment with runtime config normalization and strict URL validation.
- **Command Palette (`⌘K` / `/`)**: Multi-token keyboard search across services, pinned bookmarks, and host nodes with `#host`, `@category`, `!network`, and `>` web-search prefixes. Matches in the name come first. With `typeToSearch`, typing a letter or digit anywhere on the page opens it.
- **Network Reachability Badges**: Distinct indicators for `public`, `mesh`, and `lan` endpoints plus one-click filter chips.
- **Live Gatus Health**: Optional client-side polling against a [Gatus](https://gatus.io) `/api/v1/endpoints/statuses` endpoint with visibility-aware refresh and stale-data indication. Each card shows the response time, the outcome of the last 20 checks, and why a failing check failed; the tab title counts the services that are down.
- **Needs Attention**: A panel that lists every service that is down, plus the items of an optional JSON feed (`attentionUrl`), most severe first. It is hidden when there is nothing to show.
- **Host Node Bar**: One row of hosts with service counts and health, one-click host filtering, and a details view with role, architecture and IP clipboard copy.
- **Instant Start**: The last loaded `/config.json` is kept in the browser, so the page renders at once and stays usable when fetching fails (except HTTP 404, which resets to the default).
- **Shared Pinned Links**: Optional `links` in `/config.json` show the same pinned links to every visitor, ahead of their own bookmarks.
- **Local Quick Bookmarks**: Browser-stored personal links (`localStorage`) in a dedicated native `<dialog>` modal, immediately searchable from `⌘K`.
- **Optional Weather & Clock**: Minute-aligned UTC/local header clock and optional [Open-Meteo](https://open-meteo.com) telemetry widget.

## Runtime Configuration (`/config.json`)

Serve a `/config.json` file at the web root alongside Foyer's static assets (an empty neutral config ships by default):

```json
{
  "title": "Foyer",
  "subtitle": "Homelab Launchpad",
  "gatusUrl": "https://status.example.com",
  "searchUrlTemplate": "https://duckduckgo.com/?q=%s",
  "typeToSearch": true,
  "attentionUrl": "/attention.json",
  "attentionMaxAgeMinutes": 60,
  "weather": {
    "latitude": 51.5072,
    "longitude": -0.1276,
    "label": "London"
  },
  "categoryOrder": ["Infrastructure", "Media"],
  "hosts": [
    {
      "id": "core-01",
      "name": "core-01",
      "ip": "192.0.2.10",
      "role": "Edge & Ingress"
    }
  ],
  "services": [
    {
      "id": "grafana",
      "name": "Grafana",
      "description": "Metrics and dashboards",
      "url": "https://grafana.example.com",
      "icon": "📊",
      "category": "Infrastructure",
      "host": "core-01",
      "network": "mesh",
      "gatusEndpoint": "grafana",
      "tags": ["metrics", "observability"]
    }
  ],
  "links": [
    {
      "name": "Docs",
      "url": "https://docs.example.com",
      "icon": "📚"
    }
  ],
  "footerLinks": [
    {
      "label": "Status",
      "url": "https://status.example.com"
    }
  ]
}
```

### Checking a config

Foyer never fails on a bad `/config.json`: it drops what it cannot use, falls back to defaults, and lists each case in the browser console. `foyer-check-config` runs the same parser before a deploy and exits non-zero when anything would be ignored, an unknown key included:

```console
$ nix run github:kleinbem-dev/foyer#foyer-check-config -- config.json
config.json: gatusURL: unknown key
config.json: services[3].url: expected an http(s) URL or a /path
```

In a checkout, `node tools/check-config.mjs config.json` does the same (Node 22.18 or newer).

### Attention feed

`attentionUrl` points to a JSON file that anything can write: a cron job, a CI step, a script. Foyer fetches it every five minutes and never sends credentials of its own, so keep tokens in whatever generates the file.

```json
{
  "updatedAt": "2026-01-15T09:35:00Z",
  "items": [
    {
      "id": "pr-42",
      "title": "Review requested: fix the flux capacitor",
      "url": "https://git.example.com/lab/core/pulls/42",
      "detail": "Waiting for two days",
      "source": "Forgejo",
      "severity": "warning",
      "updatedAt": "2026-01-15T09:30:00Z"
    }
  ]
}
```

Only `title` is required. `severity` is `critical`, `warning` or `info` (the default). A bare array of items works too; at most 50 items are shown.

The top-level `updatedAt` is optional: with it, the panel tells how old the feed is. Set `attentionMaxAgeMinutes` in `/config.json` to a little more than the generator's interval, and the page warns once the feed is older than that, also while the feed is empty and the panel hidden: a generator that stopped does not go unnoticed. When the feed cannot be fetched, its last items stay and the page says that it is unreachable.

### GitHub attention feed

`foyer-attention-github` writes such a feed from public GitHub data, without a token: the open pull requests of one user that have failing checks, requested changes or an approval, those waiting for that user's review, and one critical item per watched repository whose default branch has a failing check. A failed request keeps the previous feed.

```bash
mkdir -p /srv/foyer/feed
FEED_DIR=/srv/foyer/feed GITHUB_USER=octocat WATCH_REPOS="octocat/hello-world" \
  nix run github:kleinbem-dev/foyer#foyer-attention-github
```

On NixOS, the flake's `nixosModules.attention-github` runs it on a timer as a sandboxed unit:

```nix
{
  imports = [ foyer.nixosModules.attention-github ];

  services.foyer.attention.github = {
    enable = true;
    user = "octocat";
    watchRepos = [ "octocat/hello-world" ];
    # feedDir = "/run/foyer-feed"; interval = "10min";
  };
}
```

Serve `feedDir` next to Foyer and set `attentionUrl` to its `attention.json`.

## Development

```bash
just dev      # Start Vite development server
just test     # Run Node + Svelte SSR unit & component tests
just check    # Run svelte-check and TypeScript checks (--fail-on-warnings)
just build    # Build production static assets to build/
just preview  # Preview production build locally
```

## Nix & Deployment

Foyer builds reproducibly in the Nix sandbox via `buildNpmPackage` (`nix/package.nix`):

```bash
nix build .#default
nix flake check
```

Serve the resulting store path with any static file server—for example Caddy (`try_files {path} /200.html`) or nginx (`try_files $uri /200.html;`)—and mount your site-specific `/config.json` over the web root.

On NixOS, the flake's `nixosModules.default` does that with Caddy:

```nix
{
  imports = [ foyer.nixosModules.default ];

  services.foyer = {
    enable = true;
    virtualHost = "home.example.com"; # default ":8082": plain HTTP behind another proxy
    settings = {
      title = "Home";
      gatusUrl = "/";
      attentionUrl = "/feed/attention.json";
      services = [
        {
          id = "grafana";
          name = "Grafana";
          url = "https://grafana.example.com";
        }
      ];
    };
    gatusUrl = "http://127.0.0.1:8080"; # proxied on the same origin: Gatus sends no CORS headers
    feedDir = "/run/foyer-feed"; # served under /feed/
  };

  services.caddy.openFirewall = true; # the module leaves the firewall alone
}
```

`settings` becomes `/config.json` and goes through `foyer-check-config`, so the system build fails on anything Foyer would ignore. For a file that is written or mounted at run time, set `configFile` instead.

## License

[MIT](./LICENSE)
