#!/usr/bin/env python3
"""תבנית נקייה לסריקה אינקרמנטלית של תיקיות קורסים מקומיות.

אינו כולל מזהי Google Drive פרטיים, שמות קבצים אישיים או נתיבים פרטיים.
התאימו את `LOCAL_COURSE_DIRS` לתיקיות הקורסים שלכם והריצו:
    python3 sync_scan_template.py --local "../path-to-courses"
    python3 sync_scan_template.py --local "../path-to-courses" --update
"""

import argparse
import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path

APP_DIR = Path(__file__).resolve().parent
SYNC_STATE_PATH = APP_DIR / "data" / "sync-state.json"

# עדכנו כאן את שמות התיקיות המקומיות שלכם (קוד קורס -> שם תיקייה)
LOCAL_COURSE_DIRS = {
    "51102": "51102",
    "6116": "6116",
    "6141": "6141",
    "6112": "6112",
    "51101": "51101",
    "51033": "51033",
    "6164": "6164",
    "6110": "6110",
    "51184": "51184",
}

ID_RE = re.compile(r"\b\d{8,9}\b")
EXCLUDED_KEYWORDS = [
    "~$", "דוח קריאה", "מטלות", "מבחני עבר", "בחנים לדוגמא",
    "פתרון", "with_answers", "אישור לימודים", "תשלום",
]


def is_excluded(path_str: str) -> bool:
    if ID_RE.search(path_str):
        return True
    return any(kw in path_str for kw in EXCLUDED_KEYWORDS)


def load_state():
    if SYNC_STATE_PATH.exists():
        return json.loads(SYNC_STATE_PATH.read_text(encoding="utf-8"))
    return {"lastScanAt": None, "courses": {}, "driveFiles": [], "localFiles": []}


def scan_local(local_root: Path):
    files = []
    counts = {}
    for cid, folder_name in LOCAL_COURSE_DIRS.items():
        cdir = local_root / folder_name
        if not cdir.exists():
            counts[cid] = 0
            continue
        c_count = 0
        for root, dirs, fnames in os.walk(cdir):
            dirs[:] = [d for d in sorted(dirs) if not d.startswith(".") and "מטלות" not in d and "מבחני עבר" not in d]
            for fn in sorted(fnames):
                if fn.startswith(".") or fn.startswith("~$"):
                    continue
                fp = Path(root) / fn
                rel = str(fp.relative_to(cdir))
                if is_excluded(rel):
                    continue
                st = fp.stat()
                c_count += 1
                files.append({
                    "key": f"{cdir.name}/{rel}",
                    "courseId": cid,
                    "relPath": rel,
                    "size": st.st_size,
                    "mtime": int(st.st_mtime),
                })
        counts[cid] = c_count
    return files, counts


def diff_lists(old_list, new_list):
    old_map = {x["key"]: x for x in old_list}
    new_map = {x["key"]: x for x in new_list}
    added = [v for k, v in new_map.items() if k not in old_map]
    removed = [v for k, v in old_map.items() if k not in new_map]
    modified = [
        nv for k, nv in new_map.items()
        if k in old_map and (old_map[k].get("size") != nv.get("size") or old_map[k].get("mtime") != nv.get("mtime"))
    ]
    return added, modified, removed


def main():
    parser = argparse.ArgumentParser(description="תבנית סריקה אינקרמנטלית לתיקיות קורסים מקומיות")
    parser.add_argument("--local", required=True, help="נתיב לתיקיית הקורסים המקומית")
    parser.add_argument("--update", action="store_true", help="שמור נקודת סריקה ב-data/sync-state.json")
    args = parser.parse_args()

    state = load_state()
    lroot = Path(args.local).resolve()
    scanned, counts = scan_local(lroot)
    added, modified, removed = diff_lists(state.get("localFiles", []), scanned)

    print(f"נקודת סריקה קודמת: {state.get('lastScanAt') or 'אין'}")
    print(f"חדשים: {len(added)} | עודכנו: {len(modified)} | הוסרו: {len(removed)}")
    for x in added:
        print(f"  + [חדש] {x['key']}")
    for x in modified:
        print(f"  ~ [עודכן] {x['key']}")
    for x in removed:
        print(f"  - [הוסר] {x['key']}")

    if args.update:
        updated = {
            "lastScanAt": datetime.now(timezone.utc).isoformat(),
            "courses": {cid: {"name": cid, "driveCount": 0, "localCount": counts.get(cid, 0)} for cid in LOCAL_COURSE_DIRS},
            "driveFiles": state.get("driveFiles", []),
            "localFiles": scanned,
        }
        SYNC_STATE_PATH.parent.mkdir(parents=True, exist_ok=True)
        SYNC_STATE_PATH.write_text(json.dumps(updated, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"נשמרה נקודת סריקה חדשה ב-{SYNC_STATE_PATH.relative_to(APP_DIR)}")


if __name__ == "__main__":
    main()
