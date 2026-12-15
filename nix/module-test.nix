# VM test for module.nix: Caddy serves the SPA with its fallback, /config.json
# from `settings` or from a run-time file, the feed directory and the Gatus proxy.
#   nix build .#checks.x86_64-linux.module
{
  pkgs,
  module,
  package,
}:
let
  gatusRoot = pkgs.writeTextDir "api/v1/endpoints/statuses" (
    builtins.toJSON [
      {
        name = "Status";
        group = "Public";
        key = "public_status";
      }
    ]
  );
in
pkgs.testers.runNixOSTest {
  name = "foyer-module";

  nodes = {
    machine = {
      imports = [ module ];

      services.foyer = {
        enable = true;
        inherit package;
        settings = {
          title = "Test Foyer";
          gatusUrl = "/";
          attentionUrl = "/feed/attention.json";
          services = [
            {
              id = "status";
              name = "Status";
              url = "https://status.example.com";
            }
          ];
        };
        # A space: the Caddyfile must quote it.
        feedDir = "/run/foyer feed";
        gatusUrl = "http://127.0.0.1:8000";
      };

      systemd.services.fake-gatus = {
        wantedBy = [ "multi-user.target" ];
        serviceConfig.ExecStart = "${pkgs.python3}/bin/python3 -m http.server 8000 --bind 127.0.0.1 --directory ${gatusRoot}";
      };

      # What a generator would rewrite.
      systemd.tmpfiles.rules = [
        "d \"/run/foyer feed\" 0755 root root -"
        "f \"/run/foyer feed/attention.json\" 0644 root root - {\"items\":[{\"title\":\"first\"}]}"
      ];
    };

    # A config.json that appears at run time, under another file name.
    file = {
      imports = [ module ];

      services.foyer = {
        enable = true;
        inherit package;
        configFile = "/etc/foyer/my site.json";
      };

      environment.etc."foyer/my site.json".text = builtins.toJSON { title = "From a file"; };
    };
  };

  testScript = ''
    jq = "${pkgs.jq}/bin/jq -e "
    url = "http://localhost:8082"

    start_all()
    machine.wait_for_unit("caddy.service")
    machine.wait_until_succeeds(f"curl -sf {url}/", timeout=60)

    with subtest("the SPA and its fallback are served"):
        machine.succeed(f"curl -sf {url}/ | grep -q sveltekit")
        machine.succeed(f"curl -sf {url}/deep/spa/route | grep -q sveltekit")

    with subtest("hashed assets may be cached for good, the page may not"):
        asset = machine.succeed(
            "cd ${package} && find _app/immutable -name '*.js' | head -n 1"
        ).strip()
        assert asset, "the package has files under _app/immutable"
        machine.succeed(f"curl -sfI {url}/{asset} | grep -i '^cache-control: .*immutable'")
        machine.fail(f"curl -sfI {url}/ | grep -i '^cache-control: .*immutable'")

    with subtest("settings become the checked /config.json"):
        machine.succeed(
            f"curl -sf {url}/config.json | {jq} '.title == \"Test Foyer\" and .services[0].id == \"status\"'"
        )
        machine.succeed(f"curl -sfI {url}/config.json | grep -i '^cache-control: no-cache'")

    with subtest("Gatus statuses are proxied on the same origin"):
        machine.wait_for_unit("fake-gatus.service")
        machine.wait_for_open_port(8000)
        machine.succeed(f"curl -sf {url}/api/v1/endpoints/statuses | {jq} '.[0].key == \"public_status\"'")

    with subtest("the feed directory is served, also after a file is replaced"):
        feed = f"curl -sf {url}/feed/attention.json | {jq} "
        machine.succeed(feed + "'.items[0].title == \"first\"'")
        machine.succeed(
            "echo '{\"items\":[{\"title\":\"second\"}]}' > '/run/foyer feed/new'"
            " && mv '/run/foyer feed/new' '/run/foyer feed/attention.json'"
        )
        machine.succeed(feed + "'.items[0].title == \"second\"'")
        machine.fail(f"curl -sf {url}/feed/missing.json")

    with subtest("configFile serves a run-time file as /config.json, and only that file"):
        file.wait_for_unit("caddy.service")
        file.wait_until_succeeds(f"curl -sf {url}/", timeout=60)
        file.succeed(f"curl -sf {url}/config.json | {jq} '.title == \"From a file\"'")
        file.succeed(f"curl -sf {url}/site.json | grep -q sveltekit")
  '';
}
