# NixOS module: a timer that keeps a Foyer attention feed up to date from
# public GitHub data. Serve `feedDir` next to Foyer and point `attentionUrl`
# in /config.json at its attention.json.
{
  config,
  lib,
  pkgs,
  ...
}:
let
  cfg = config.services.foyer.attention.github;
in
{
  options.services.foyer.attention.github = {
    enable = lib.mkEnableOption "the GitHub generator for Foyer's attention feed";

    package = lib.mkOption {
      type = lib.types.package;
      default = pkgs.callPackage ./package.nix { };
      defaultText = lib.literalExpression "pkgs.callPackage ./package.nix { }";
      description = "The `foyer-attention-github` package to run.";
    };

    user = lib.mkOption {
      type = lib.types.str;
      example = "octocat";
      description = ''
        GitHub login. Its open pull requests with failing checks, requested
        changes or an approval are listed, and those waiting for its review.
      '';
    };

    watchRepos = lib.mkOption {
      type = lib.types.listOf (lib.types.strMatching "[^/ ]+/[^/ ]+");
      default = [ ];
      example = [ "octocat/hello-world" ];
      description = ''
        Public repositories (`owner/name`) that get a critical item while a
        check on their default branch fails.
      '';
    };

    feedDir = lib.mkOption {
      # Written at run time: a path literal would be copied to the read-only
      # store, and nothing under the store directory is writable either.
      type = lib.types.addCheck (lib.types.pathWith {
        inStore = false;
        absolute = true;
      }) (p: !lib.hasPrefix "${builtins.storeDir}/" "${toString p}/");
      default = "/run/foyer-feed";
      description = ''
        Directory that receives `attention.json`. It is created world-readable,
        so a web server or a container bind mount can serve it.
      '';
    };

    interval = lib.mkOption {
      type = lib.types.str;
      default = "10min";
      description = ''
        Time between two runs ({manpage}`systemd.time(7)`). A run sends four
        searches and at least one request per watched repository, without a
        token: GitHub allows 10 searches a minute and 60 other requests an hour.
      '';
    };
  };

  config = lib.mkIf cfg.enable {
    users = {
      users.foyer-feed = {
        isSystemUser = true;
        group = "foyer-feed";
      };
      groups.foyer-feed = { };
    };

    systemd = {
      # A bind mount of the directory needs it before the first run.
      tmpfiles.rules = [ "d ${cfg.feedDir} 0755 foyer-feed foyer-feed -" ];

      services.foyer-attention-github = {
        description = "Generate Foyer's attention feed from GitHub";
        wants = [ "network-online.target" ];
        after = [ "network-online.target" ];
        environment = {
          FEED_DIR = cfg.feedDir;
          GITHUB_USER = cfg.user;
          WATCH_REPOS = lib.concatStringsSep " " cfg.watchRepos;
        };
        serviceConfig = {
          Type = "oneshot";
          ExecStart = lib.getExe cfg.package;
          User = "foyer-feed";
          Group = "foyer-feed";
          ReadWritePaths = [ cfg.feedDir ];
          CapabilityBoundingSet = "";
          LockPersonality = true;
          MemoryDenyWriteExecute = true;
          NoNewPrivileges = true;
          PrivateDevices = true;
          PrivateTmp = true;
          ProtectClock = true;
          ProtectControlGroups = true;
          ProtectHome = true;
          ProtectHostname = true;
          ProtectKernelLogs = true;
          ProtectKernelModules = true;
          ProtectKernelTunables = true;
          ProtectSystem = "strict";
          RestrictAddressFamilies = [
            "AF_INET"
            "AF_INET6"
            "AF_UNIX"
          ];
          RestrictNamespaces = true;
          RestrictRealtime = true;
          SystemCallArchitectures = "native";
        };
      };

      timers.foyer-attention-github = {
        wantedBy = [ "timers.target" ];
        timerConfig = {
          OnBootSec = "2min";
          OnUnitActiveSec = cfg.interval;
          RandomizedDelaySec = "1min";
        };
      };
    };
  };
}
