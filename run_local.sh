#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
PORT="${1:-8765}"
echo "פותח שרת לימוד מקומי בכתובת: http://localhost:${PORT}"
echo "לעצירה לחצו Ctrl+C"
python3 -m http.server "${PORT}"
