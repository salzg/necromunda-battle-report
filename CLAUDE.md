# CLAUDE.md

Static site: plain HTML, CSS and ES modules, no build step. See README.md.

## Tools

`flake.nix` pins the dev tools (Node, Playwright with its Chromium, Python).
On the host, direnv loads them and keeps `.devenv` pointing at them in
`/nix/store`. Inside aibox there is no nix, but the host's `/nix` is mounted
read-only, so load the same tools with:

    . /project/.devenv/env.sh

If `.devenv` is missing or dangling, ask the person to run `direnv allow`
(or `nix build .#devenv -o .devenv`) on the host.

## Testing

- Syntax check: `for f in js/*.js; do node --check "$f"; done`
- Serve: `python3 -m http.server 8000` (or `busybox httpd -f -p 8000`)
- Screenshot: `playwright screenshot --browser chromium http://localhost:8000/ /tmp/shot.png`
