#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""תבנית נקייה לסריקה אינקרמנטלית של תיקיות קורסים מקומיות עם הפרדת קו בסיס ובדיקת SHA-256 מלאה כברירת מחדל.

אינו כולל מזהי Google Drive פרטיים, שמות קבצים אישיים או נתיבים פרטיים.
קובץ המניפסט (data/sync-state.json) נשמר מקומית בלבד ואין להוסיף אותו לענף הציבורי.

שימוש:
    python3 sync_scan_template.py --local "../courses-folder"                     # השוואת SHA-256 מלאה מול קו בסיס (או 'טרם נקבע קו בסיס')
    python3 sync_scan_template.py --local "../courses-folder" --update            # שמירה מפורשת של קו בסיס חדש עם SHA-256
    python3 sync_scan_template.py --local "../courses-folder" --fast-prefilter    # בדיקה ראשונית מהירה (עלולה להחמיץ עריכה בלי שינוי גודל/זמן)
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
    "sync-state.json", "תפיסת נסיבות.pdf",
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


def scan_local(local_root: Path, prev_local_files=None, fast_prefilter: bool = False):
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
                # ברירת מחדל: בדיקת SHA-256 מלאה לכל קובץ (מזהה גם עריכה בלי שינוי גודל וזמן).
                # רק בדגל --fast-prefilter (בדיקה ראשונית בלבד) מדלגים על חישוב מחדש כשגודל+זמן זהים.
                if fast_prefilter and prev and prev.get("sha256") and prev.get("size") == size and prev.get("mtime") == mtime:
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
    """Exact 6-way classification:
    modified, mtime_only, added, duplicate, renamed (ONLY when old path no longer exists), removed (even when 0 files remain).
    """
    old_map = {x["key"]: x for x in old_list}
    new_map = {x["key"]: x for x in new_list}

    modified = []
    mtime_only = []
    unchanged = []
    existing_hashes = set()

    # 1. Keys present in both old and new
    for k, nv in new_map.items():
        if k in old_map:
            ov = old_map[k]
            old_h = ov.get("sha256")
            new_h = nv.get("sha256")
            if old_h and new_h and old_h != new_h:
                modified.append(nv)
            elif ov.get("size") != nv.get("size"):
                modified.append(nv)
            elif abs(int(ov.get("mtime", 0)) - int(nv.get("mtime", 0))) > 2:
                mtime_only.append(nv)
            else:
                unchanged.append(nv)
            if new_h:
                existing_hashes.add(new_h)

    # 2. Missing old keys (old path NO LONGER EXISTS in new_map)
    missing_old_keys = [k for k in old_map if k not in new_map]
    missing_by_hash = {}
    for k in missing_old_keys:
        h = old_map[k].get("sha256")
        if h:
            missing_by_hash.setdefault(h, []).append(k)

    # 3. New keys not present in old_map -> renamed (if old path gone & same hash) | duplicate (if hash exists at another live path) | added
    added = []
    duplicate = []
    renamed = []
    matched_missing = set()

    for k, nv in new_map.items():
        if k in old_map:
            continue
        h = nv.get("sha256")
        if h and missing_by_hash.get(h):
            old_k = missing_by_hash[h].pop(0)
            renamed.append((old_k, nv))
            matched_missing.add(old_k)
            existing_hashes.add(h)
        elif h and h in existing_hashes:
            duplicate.append(nv)
        else:
            added.append(nv)
            if h:
                existing_hashes.add(h)

    # 4. Remaining missing old keys -> removed (works even when new_list is completely empty!)
    removed = [old_map[k] for k in missing_old_keys if k not in matched_missing]

    return {
        "unchanged": unchanged,
        "modified": modified,
        "mtime_only": mtime_only,
        "added": added,
        "duplicate": duplicate,
        "renamed": renamed,
        "removed": removed,
    }


def main():
    parser = argparse.ArgumentParser(description="תבנית סריקה אינקרמנטלית לתיקיות קורסים מקומיות (SHA-256 מלא כברירת מחדל)")
    parser.add_argument("--local", required=True, help="נתיב לתיקיית הקורסים המקומית")
    parser.add_argument("--update", action="store_true", help="שמור או עדכן קו בסיס במניפסט הפרטי (פעולה מפורשת בלבד)")
    parser.add_argument("--fast-prefilter", action="store_true", help="מצב בדיקה מהירה ראשונית בלבד (עלול להחמיץ עריכות כשגודל וזמן שינוי נשארים זהים)")
    parser.add_argument("--state", type=str, default=str(SYNC_STATE_PATH), help="נתיב לקובץ מניפסט פרטי")
    args = parser.parse_args()

    state_path = Path(args.state)
    state = load_state(state_path)
    has_baseline = bool(state.get("lastScanAt") is not None and "localFiles" in state and state.get("baselineEstablished", bool(state.get("localFiles"))))

    lroot = Path(args.local).resolve()
    if args.fast_prefilter:
        print("⚠ מצב בדיקה מהירה ראשונית פעיל (סינון לפי גודל וזמן שינוי — עלול להחמיץ עריכות כשהגודל וחותמת הזמן נשארים זהים).")
    else:
        print("מצב בדיקה: אימות SHA-256 מלא כברירת מחדל (בודק תוכן לכל קובץ).")

    scanned, counts = scan_local(lroot, state.get("localFiles", []), fast_prefilter=args.fast_prefilter)

    if not has_baseline:
        print("מצב סריקה: טרם נקבע קו בסיס.")
        print(f"נמצאו {len(scanned)} קבצים מתאימים (לא מדווחים כחדשים לפני קביעת קו בסיס ראשוני, ולא מוחקים או משנים שיעורים).")
        if not args.update:
            print("קו הבסיס לא נשמר אוטומטית. הריצו עם --update כדי לשמור קו בסיס מקומי מפורש (אין להעלות את data/sync-state.json לענף הציבורי).")
    else:
        print(f"קו בסיס אחרון: {state.get('lastScanAt')} ({len(state.get('localFiles', []))} קבצים בקו הבסיס)")
        res = diff_with_sha256(state.get("localFiles", []), scanned)
        print(
            f"ללא שינוי: {len(res['unchanged'])} | עריכת תוכן: {len(res['modified'])} | "
            f"חותמת זמן בלבד: {len(res['mtime_only'])} | קובץ חדש: {len(res['added'])} | "
            f"עותק כפול: {len(res['duplicate'])} | שינוי שם אמיתי: {len(res['renamed'])} | הוסרו: {len(res['removed'])}"
        )
        for x in res["added"]:
            print(f"  + [קובץ חדש] {x['key']}")
        for x in res["modified"]:
            print(f"  ~ [עריכת תוכן — SHA-256 שונה] {x['key']}")
        for x in res["duplicate"]:
            print(f"  = [עותק כפול — תוכן זהה לנתיב קיים] {x['key']}")
        for old_k, nv in res["renamed"]:
            print(f"  > [שינוי שם אמיתי — הנתיב הישן הוסר] {old_k} -> {nv['key']}")
        for x in res["mtime_only"]:
            print(f"  = [חותמת זמן בלבד — SHA-256 זהה] {x['key']}")
        for x in res["removed"]:
            print(f"  - [הוסר — לא מוחק שיעור אוטומטית] {x['key']}")
        print("הערה: סריקה זו אינה מוחקת ואינה משנה שיעורים אוטומטית ואינה מפרסמת את האתר.")

    if args.update:
        updated = {
            "lastScanAt": datetime.now(timezone.utc).isoformat(),
            "baselineEstablished": True,
            "hashAlgorithm": "sha256",
            "courses": {cid: {"name": cid, "driveCount": 0, "localCount": counts.get(cid, 0)} for cid in LOCAL_COURSE_DIRS},
            "driveFiles": state.get("driveFiles", []),
            "localFiles": scanned,
        }
        state_path.parent.mkdir(parents=True, exist_ok=True)
        state_path.write_text(json.dumps(updated, ensure_ascii=False, indent=2), encoding="utf-8")
        print(f"✓ נשמר קו בסיס פרטי במפורש ב-{state_path.name} (אין להוסיף קובץ זה לענף הציבורי).")


if __name__ == "__main__":
    main()
