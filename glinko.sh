#!/usr/bin/env sh
# Glinko by Altumptic — web mode launcher for Linux/macOS. Same as lemonsees.sh (the old name keeps working).
set -e
exec "$(dirname "$0")/lemonsees.sh" "$@"
