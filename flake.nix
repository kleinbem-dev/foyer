{
  description = "Lightweight static homelab portal and service launchpad";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  };

  outputs =
    { self, nixpkgs }:
    let
      inherit (nixpkgs) lib;
      # No x86_64-darwin: nixpkgs dropped the platform in 26.11
      # (https://nixos.org/manual/nixpkgs/unstable/release-notes#x86_64-darwin-26.11).
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];
      forAllSystems = f: lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in
    {
      overlays.default = final: _: {
        foyer = final.callPackage ./nix/package.nix { };
        foyer-attention-github = final.callPackage ./nix/attention-github/package.nix { };
        foyer-check-config = final.callPackage ./nix/check-config.nix { };
      };

      nixosModules = {
        default = ./nix/module.nix;
        attention-github = ./nix/attention-github/module.nix;
      };

      formatter = forAllSystems (pkgs: pkgs.nixfmt);

      packages = forAllSystems (
        pkgs:
        let
          foyer = pkgs.callPackage ./nix/package.nix { };
        in
        {
          inherit foyer;
          default = foyer;
          foyer-attention-github = pkgs.callPackage ./nix/attention-github/package.nix { };
          foyer-check-config = pkgs.callPackage ./nix/check-config.nix { };
        }
      );

      checks = forAllSystems (
        pkgs:
        let
          inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) foyer foyer-check-config;
        in
        {
          default = foyer;
          smoke = foyer.tests.smoke;
          # The packaged checker runs, and accepts the config the package ships.
          check-config = pkgs.runCommand "foyer-check-config-test" { } ''
            ${lib.getExe foyer-check-config} ${foyer}/config.json > $out
          '';
        }
        # NixOS VM tests.
        // lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
          module = import ./nix/module-test.nix {
            inherit pkgs;
            module = self.nixosModules.default;
            package = foyer;
          };
          attention-github = import ./nix/attention-github/test.nix {
            inherit pkgs;
            module = self.nixosModules.attention-github;
          };
        }
      );

      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          packages = with pkgs; [
            nodejs
            just
          ];
        };
      });
    };
}
