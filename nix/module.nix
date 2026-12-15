# NixOS module: Foyer's static files behind Caddy, with the three things a
# deployment adds: its /config.json, an attention feed directory and a
# same-origin proxy to Gatus.
{
  config,
  lib,
  pkgs,
  ...
}:
let
  cfg = config.services.foyer;

  # `settings` as /config.json in a directory of its own, refused at build
  # time if Foyer would ignore any of it.
  settingsDir =
    pkgs.runCommand "foyer-config"
      {
        nativeBuildInputs = [ (pkgs.callPackage ./check-config.nix { }) ];
        json = builtins.toJSON cfg.settings;
        passAsFile = [ "json" ];
      }
      ''
        mkdir $out
        cp "$jsonPath" $out/config.json
        foyer-check-config $out/config.json
      '';

  configFile = if cfg.settings != null then "${settingsDir}/config.json" else cfg.configFile;

  # One Caddyfile token, whatever the path contains (a space would split it).
  token = path: ''"${lib.escape [ "\\" ''"'' ] (toString path)}"'';
in
{
  options.services.foyer = {
    enable = lib.mkEnableOption "Foyer, served by Caddy";

    package = lib.mkOption {
      type = lib.types.package;
      default = pkgs.callPackage ./package.nix { };
      defaultText = lib.literalExpression "pkgs.callPackage ./package.nix { }";
      description = "The Foyer build to serve.";
    };

    virtualHost = lib.mkOption {
      type = lib.types.str;
      default = ":8082";
      example = "home.example.com";
      description = ''
        Caddy site address. A host name gets HTTPS from Caddy; `:8082` is plain
        HTTP on that port, for use behind another proxy.
      '';
    };

    settings = lib.mkOption {
      type = lib.types.nullOr (pkgs.formats.json { }).type;
      default = null;
      example = lib.literalExpression ''
        {
          title = "Home";
          gatusUrl = "/";
          services = [
            {
              id = "grafana";
              name = "Grafana";
              url = "https://grafana.example.com";
            }
          ];
        }
      '';
      description = ''
        Content of `/config.json` (see the Foyer README). `foyer-check-config`
        runs over it, so the build fails on anything Foyer would ignore.
      '';
    };

    configFile = lib.mkOption {
      type = lib.types.nullOr lib.types.path;
      default = null;
      example = "/run/foyer/config.json";
      description = ''
        Path of a `config.json` that exists at run time, served as
        `/config.json`: for a file that something else writes or mounts.
        Use this or `settings`; with neither, the package's empty default is served.
      '';
    };

    feedDir = lib.mkOption {
      type = lib.types.nullOr lib.types.path;
      default = null;
      example = "/run/foyer-feed";
      description = ''
        Directory of JSON files served under `/feed/`. With an
        `attention.json` in it (`services.foyer.attention.github` writes one),
        `attentionUrl = "/feed/attention.json"` fills the "Needs attention" panel.
      '';
    };

    # Same-origin, because Gatus sends no CORS headers and the browser would
    # block a direct call.
    gatusUrl = lib.mkOption {
      # Caddy rejects an upstream with a path, a trailing slash included.
      type = lib.types.nullOr (lib.types.strMatching "https?://[^/]+");
      default = null;
      example = "http://127.0.0.1:8080";
      description = ''
        Gatus base URL (scheme, host and port, no path). Its endpoint statuses
        are proxied at `/api/v1/endpoints/statuses`, so `gatusUrl = "/"` in the
        settings gives Foyer live health.
      '';
    };
  };

  config = lib.mkIf cfg.enable {
    assertions = [
      {
        assertion = cfg.settings == null || cfg.configFile == null;
        message = "services.foyer: set either settings or configFile, not both.";
      }
    ];

    services.caddy = {
      enable = true;
      virtualHosts.${cfg.virtualHost}.extraConfig = ''
        encode zstd gzip

        # File names under immutable/ carry a content hash.
        @immutable path /_app/immutable/*
        header @immutable Cache-Control "public, max-age=31536000, immutable"
      ''
      + lib.optionalString (configFile != null) ''
        handle /config.json {
          root * ${token (dirOf configFile)}
          rewrite * ${token "/${baseNameOf configFile}"}
          header Cache-Control no-cache
          file_server
        }
      ''
      + lib.optionalString (cfg.feedDir != null) ''
        handle_path /feed/* {
          root * ${token cfg.feedDir}
          header Cache-Control no-cache
          file_server
        }
      ''
      + lib.optionalString (cfg.gatusUrl != null) ''
        handle /api/v1/endpoints/statuses {
          reverse_proxy ${cfg.gatusUrl}
        }
      ''
      + ''
        handle {
          root * ${cfg.package}
          try_files {path} {path}/ /200.html
          file_server
        }
      '';
    };
  };
}
