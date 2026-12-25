#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""תבנית נקייה לסריקה אינקרמנטלית של תיקיות קורסים מקומיות עם הפרדת קו בסיס ואימות SHA-256.

אינו כולל מזהי Google Drive פרטיים, שמות קבצים אישיים או נתיבים פרטיים.
קובץ המניפסט (data/sync-state.json) נשמר מקומית בלבד ואין להוסיף אותו לענף הציבורי.

שימוש:
    python3 sync_scan_template.py --local "../courses-folder" --update   # קביעת קו בסיס ראשוני
    python3 sync_scan_template.py --local "../courses-folder"            # סריקת שינויי תוכן מול קו הבסיס
"""

import argparse
import hashlib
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


def file_sha256(fp: Path) -> str:
    h = hashlib.sha256()
    with fp.open("rb") as f:
        while True:
            chunk = f.read(65536)
            if not chunk:
                break
            h.update(chunk)
    return h.hexdigest()


def load_state(state_path: Path):
    if state_path.exists():
        return json.loads(state_path.read_text(encoding="utf-8"))
    return {"lastScanAt": None, "courses": {}, "driveFiles": [], "localFiles": []}


def scan_local(local_root: Path, prev_local_files=None):
    prev_map = {x["key"]: x for x in (prev_local_files or [])}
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
                key = f"{cdir.name}/{rel}"
                size = st.st_size
                mtime = int(st.st_mtime)
                prev = prev_map.get(key)
                # סינון ראשוני לפי גודל וזמן שינוי; אם שונה או חדש — אימות תוכן ב-SHA-256
                if prev and prev.get("sha256") and prev.get("size") == size and prev.get("mtime") == mtime:
                    digest = prev["sha256"]
                else:
                    digest = file_sha256(fp)
                c_count += 1
                files.append({
                    "key": key,
                    "courseId": cid,
                    "relPath": rel,
                    "size": size,
                    "mtime": mtime,
                    "sha256": digest,
                })
        counts[cid] = c_count
    return files, counts


def diff_with_sha256(old_list, new_list):
    old_map = {x["key"]: x for x in old_list}
    new_map = {x["key"]: x for x in new_list}
    old_hashes = {}
    for x in old_list:
        if x.get("sha256"):
            old_hashes.setdefault(x["sha256"], []).append(x["key"])

    added = []
    modified = []
    renamed_only = []
    mtime_only = []
    matched_old = set()

    for k, nv in new_map.items():
        if k not in old_map:
            h = nv.get("sha256")
            if h and h in old_hashes:
                orig = old_hashes[h][0]
                renamed_only.append((orig, nv))
                matched_old.add(orig)
            else:
                added.append(nv)
        else:
            ov = old_map[k]
            if ov.get("size") != nv.get("size") or ov.get("mtime") != nv.get("mtime"):
                if ov.get("sha256") and nv.get("sha256") and ov["sha256"] == nv["sha256"]:
                    mtime_only.append(nv)
                else:
                    modified.append(nv)

    removed = [v for k, v in old_map.items() if k not in new_map and k not in matched_old]
    return added, modified, renamed_only, mtime_only, removed


def main():
    parser = argparse.ArgumentParser(description="תבנית סריקה אינקרמנטלית לתיקיות קורסים מקומיות")
    parser.add_argument("--local", required=True, help="נתיב לתיקיית הקורסים המקומית")
    parser.add_argument("--update", action="store_true", help="שמור קו בסיס במניפסט הפרטי המקומי")
    parser.add_argument("--state", type=str, default=str(SYNC_STATE_PATH), help="נתיב לקובץ מניפסט פרטי")
    args = parser.parse_args()

    state_path = Path(args.state)
    state = load_state(state_path)
    has_baseline = bool(state.get("lastScanAt") and state.get("localFiles"))

    lroot = Path(args.local).resolve()
    scanned, counts = scan_local(lroot, state.get("localFiles", []))

    if not has_baseline:
        print("מצב סריקה: טרם נקבע קו בסיס.")
        print(f"נמצאו {len(scanned)} קבצים רלוונטיים (לא מדווחים כ'חדשים' לפני קביעת קו בסיס ראשוני).")
        if not args.update:
            print("הריצו עם --update כדי לשמור את קו הבסיס במניפסט הפרטי (אין להוסיף את data/sync-state.json לענף הציבורי).")
    else:
        print(f"קו בסיס אחרון: {state.get('lastScanAt')}")
        added, modified, renamed_only, mtime_only, removed = diff_with_sha256(state.get("localFiles", []), scanned)
        print(
            f"תוכן חדש: {len(added)} | תוכן השתנה: {len(modified)} | "
            f"שינוי שם בלבד (SHA-256 זהה): {len(renamed_only)} | זמן שינוי בלבד (SHA-256 זהה): {len(mtime_only)} | הוסרו: {len(removed)}"
        )
        for x in added:
            print(f"  + [תוכן חדש] {x['key']}")
        for x in modified:
            print(f"  ~ [תוכן השתנה] {x['key']}")
        for old_k, nv in renamed_only:
            print(f"  = [שינוי שם בלבד — אין צורך לחדש שיעור] {old_k} -> {nv['key']}")
        for x in mtime_only:
            print(f"  = [זמן שינוי בלבד — אין צורך לחדש שיעור] {x['key']}")
        for x in removed:
            print(f"  - [הוסר] {x['key']}")

    if args.update:
        updated = {
            "lastScanAt": datetime.now(timezone.utc).isoformat(),
            "hashAlgorithm": "sha256",
            "courses": {cid: {"name": cid, "driveCount": 0, "localCount": counts.get(cid, 0)} for cid in LOCAL_COURSE_DIRS},
            "driveFiles": state.get("driveFiles", []),
            "localFiles": scanned,
        }
        state_path.parent.mkdir(parents=True, exist_ok=True)
        state_path.write_text(json.dumps(updated, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"✓ נשמר קו בסיס פרטי ב-{state_path.name} (אין להוסיף קובץ זה לענף הציבורי).")


if __name__ == "__main__":
    main()
