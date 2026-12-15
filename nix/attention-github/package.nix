{
  lib,
  writeShellApplication,
  coreutils,
  curl,
  jq,
}:

writeShellApplication {
  name = "foyer-attention-github";

  runtimeInputs = [
    coreutils
    curl
    jq
  ];

  text = builtins.readFile ./attention-github.sh;

  meta = {
    description = "Writes a Foyer attention feed from public GitHub data";
    homepage = "https://github.com/kleinbem-dev/foyer";
    license = lib.licenses.mit;
    platforms = lib.platforms.unix;
  };
}
