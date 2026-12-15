{
  lib,
  writeShellApplication,
  nodejs,
}:

let
  # The checker is the page's own parser, run by Node as TypeScript.
  src = lib.fileset.toSource {
    root = ../.;
    fileset = lib.fileset.unions [
      ../tools/check-config.mjs
      ../src/lib/config.ts
      ../src/lib/types.ts
    ];
  };
in
writeShellApplication {
  name = "foyer-check-config";

  runtimeInputs = [ nodejs ];

  text = ''
    exec node ${src}/tools/check-config.mjs "$@"
  '';

  meta = {
    description = "Lists what Foyer would ignore in a /config.json";
    homepage = "https://github.com/kleinbem-dev/foyer";
    license = lib.licenses.mit;
    inherit (nodejs.meta) platforms;
  };
}
