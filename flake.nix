{
  description = "Necromunda battle report: dev tools";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { nixpkgs, ... }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "aarch64-darwin"
      ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});

      # Node for syntax checks, Playwright with the browsers nixpkgs pins for
      # it (the two must come from the same nixpkgs), Python for the static
      # server the README uses.
      tools = pkgs: [
        pkgs.nodejs
        pkgs.playwright-test
        pkgs.python3
      ];

      env = pkgs: {
        PLAYWRIGHT_BROWSERS_PATH = "${pkgs.playwright-driver.browsers}";
        PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS = "true";
        # Fonts for headless Chromium; without them (e.g. in aibox) text
        # renders as nothing in screenshots.
        FONTCONFIG_FILE = "${pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; }}";
      };
    in
    {
      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          packages = tools pkgs;
          env = env pkgs;
        };
      });

      # The same tools as one store path, for shells without nix (e.g. the
      # aibox VM, which sees the host's /nix read-only):
      #   nix build .#devenv -o .devenv
      #   . .devenv/env.sh
      packages = forAllSystems (pkgs: {
        devenv = pkgs.buildEnv {
          name = "battlereport-devenv";
          paths = tools pkgs ++ [
            (pkgs.writeTextDir "env.sh" ''
              PATH="$(cd "$(dirname "''${BASH_SOURCE[0]}")" && pwd)/bin:$PATH"
              ${pkgs.lib.concatStrings (
                pkgs.lib.mapAttrsToList (k: v: "export ${k}=${v}\n") (env pkgs)
              )}
            '')
          ];
        };
      });

      formatter = forAllSystems (pkgs: pkgs.nixfmt);
    };
}
