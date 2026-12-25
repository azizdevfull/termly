#!/bin/sh
# Installs (or updates) Termly on macOS.
#
#   curl -fsSL https://raw.githubusercontent.com/azizdevfull/termly/main/install.sh | sh
#
# A specific version:  curl -fsSL .../install.sh | TERMLY_VERSION=0.7.0 sh
# Another folder:      curl -fsSL .../install.sh | TERMLY_INSTALL_DIR="$HOME/Applications" sh
#
# Installs into /Applications when it is writable, otherwise ~/Applications,
# so no sudo is needed. Windows: see install.ps1.
set -eu

REPO="https://github.com/azizdevfull/termly"

say() { printf '%s\n' "$*"; }
fail() {
  printf 'Termly: %s\n' "$*" >&2
  exit 1
}

if [ "$(uname -s)" != "Darwin" ]; then
  fail "this installer is for macOS. On Windows, run in PowerShell:
  irm https://raw.githubusercontent.com/azizdevfull/termly/main/install.ps1 | iex"
fi
for tool in curl tar; do
  command -v "$tool" >/dev/null 2>&1 || fail "$tool is required."
done

# Which version: the one asked for, or the newest release with a macOS build.
# Windows builds can be released first, so the latest release may lack one.
version="${TERMLY_VERSION:-}"
if [ -n "$version" ]; then
  version="${version#v}"
  case "$version" in
    *[!0-9.]* | "" | .* | *. | *..*) fail "'$version' is not a version like 0.7.0." ;;
  esac
else
  say "Looking for the latest version..."
  releases="$(curl -fsSL "https://api.github.com/repos/azizdevfull/termly/releases?per_page=20")" ||
    fail "could not reach GitHub."
  version="$(printf '%s' "$releases" | sed -n 's|.*"browser_download_url":.*/download/v\([0-9.]*\)/Termly_universal\.app\.tar\.gz".*|\1|p' | head -n 1)"
  [ -n "$version" ] || fail "no release with a macOS build was found."
fi
url="$REPO/releases/download/v$version/Termly_universal.app.tar.gz"

# Where to put Termly.app.
dest="${TERMLY_INSTALL_DIR:-}"
if [ -z "$dest" ]; then
  if [ -w /Applications ]; then
    dest="/Applications"
  else
    dest="$HOME/Applications"
  fi
fi
mkdir -p "$dest" || fail "could not create $dest."
[ -w "$dest" ] || fail "$dest is not writable. Set TERMLY_INSTALL_DIR to another folder."
app="$dest/Termly.app"

# Nothing to download when this version is already there.
installed="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist" 2>/dev/null || true)"
if [ "$installed" = "$version" ] && [ "${TERMLY_FORCE:-}" != "1" ]; then
  say "Termly $version is already installed in $app. Nothing to do."
  say "(To reinstall it: curl -fsSL .../install.sh | TERMLY_FORCE=1 sh)"
  exit 0
fi
if [ -n "$installed" ]; then
  say "Installed: $installed. Installing: $version."
fi

# The app cannot be replaced while it runs.
if pgrep -f "$app/Contents/MacOS/" >/dev/null 2>&1; then
  fail "Termly is running. Quit it (Cmd+Q) and run this command again."
fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT INT TERM

say "Downloading Termly $version..."
curl -fL --progress-bar "$url" -o "$tmp/termly.tar.gz" ||
  fail "download failed. Is $version a released version?"

# A truncated download or an HTML error page does not unpack into an app.
tar -xzf "$tmp/termly.tar.gz" -C "$tmp" 2>/dev/null ||
  fail "the download is damaged. Try again later."
[ -d "$tmp/Termly.app/Contents/MacOS" ] ||
  fail "the download does not contain Termly.app."

say "Installing into $dest..."
rm -rf "$app"
mv "$tmp/Termly.app" "$app"
# Files fetched with curl are not quarantined, but clear the flag in case.
xattr -dr com.apple.quarantine "$app" 2>/dev/null || true

say "Termly $version is installed in $app."
say "Open it from Launchpad, or run: open \"$app\""
say "Later versions install themselves from inside the app."
