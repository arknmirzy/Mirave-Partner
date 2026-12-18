#!/usr/bin/env bash
cd "$(dirname "$0")/app"
# XWayland dipakai agar overlay, posisi jendela, dan pintasan bekerja di Wayland.
exec npx electron . --ozone-platform=x11 "$@"
