#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
PORT="${1:-8765}"
echo "פותח שרת לימוד מקומי בכתובת: http://localhost:${PORT}"
echo "לעצירה סגרו חלון זה או לחצו Ctrl+C"
(sleep 1 && open "http://localhost:${PORT}" >/dev/null 2>&1 || true) &
python3 -m http.server "${PORT}"
