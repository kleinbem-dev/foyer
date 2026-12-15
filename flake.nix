{
  description = "Lightweight static homelab portal and service launchpad";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  };

  outputs =
    { self, nixpkgs }:
    let
      inherit (nixpkgs) lib;
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
      forAllSystems = f: lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in
    {
      overlays.default = final: _: {
        foyer = final.callPackage ./nix/package.nix { };
        foyer-attention-github = final.callPackage ./nix/attention-github/package.nix { };
      };

      nixosModules.attention-github = ./nix/attention-github/module.nix;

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
        }
      );

      checks = forAllSystems (
        pkgs:
        let
          inherit (self.packages.${pkgs.stdenv.hostPlatform.system}) foyer;
        in
        {
          default = foyer;
          smoke = foyer.tests.smoke;
        }
        # NixOS VM test.
        // lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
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
