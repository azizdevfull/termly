#!/usr/bin/env bash
# Type-checks and lints the Tauri app crate on Linux/WSL without installing
# GTK/WebKit dev packages. `cargo check` never links, so stub pkg-config
# files are enough for the -sys build scripts. Not for building binaries.
set -euo pipefail
cd "$(dirname "$0")/.."

stubs=target/pkgconfig-stubs
mkdir -p "$stubs"
for lib in gtk+-3.0 gdk-3.0 gtk+-x11-3.0 gdk-x11-3.0 cairo cairo-gobject pango \
  pangocairo atk gdk-pixbuf-2.0 libsoup-3.0 javascriptcoregtk-4.1 \
  webkit2gtk-4.1 webkit2gtk-web-extension-4.1 xdo dbus-1; do
  if ! pkg-config --exists "$lib" 2>/dev/null; then
    printf 'Name: %s\nDescription: stub\nVersion: 99.0.0\nLibs:\nCflags:\n' "$lib" >"$stubs/$lib.pc"
  fi
done

test -d app/dist || (cd app && npm run build)
PKG_CONFIG_PATH="$PWD/$stubs:${PKG_CONFIG_PATH:-$(pkg-config --variable pc_path pkg-config)}" \
  cargo clippy -p termly-app --all-targets -- -D warnings
