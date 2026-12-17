#!/bin/sh
# Links the access-email command and its skill for coding agents on this machine, for local testing.
# With --remove, it removes both links.
set -eu

root="$(cd "$(dirname "$0")/.." && pwd)"
bin_dir="${ACCESS_EMAIL_BIN_DIR:-$HOME/.local/bin}"
link="$bin_dir/access-email"
shim="$root/scripts/access-email"

if [ "${1:-}" = "--remove" ]; then
  if [ -L "$link" ] && [ "$(readlink "$link")" = "$shim" ]; then
    rm "$link"
  fi
  rm -f "$root/.claude/skills/access-email" "$root/.agents/skills/access-email"
  echo "Removed the access-email command link and the skill links."
  exit 0
fi

if [ -e "$link" ] && [ ! -L "$link" ]; then
  echo "error: $link exists and is not a link. Remove it, or set ACCESS_EMAIL_BIN_DIR to another folder on your PATH." >&2
  exit 1
fi

cd "$root"
pnpm run --silent build
pnpm run --silent skill:link
mkdir -p "$bin_dir"
ln -sfn "$shim" "$link"

echo "Linked $link to $shim."
echo "Agents now run this repository's build, with the settings in $root/.access-email/."
case ":$PATH:" in
  *":$bin_dir:"*) ;;
  *) echo "warning: $bin_dir is not on your PATH. Add it, or set ACCESS_EMAIL_BIN_DIR to a folder on your PATH." >&2 ;;
esac
