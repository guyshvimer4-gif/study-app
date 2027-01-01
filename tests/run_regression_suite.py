#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Full Offline Regression & Readiness Test Suite for the Static Hebrew RTL Study App.
Run from project root:
    python3 tests/run_regression_suite.py [--backup /path/to/backup.zip]
Covers:
  A. Baseline preservation & immutability (if --backup provided)
  B. Schema, readiness gate (js/readiness-check.js), calculation & Python sandbox code_runner checks across all 88 lessons + synthetic fixture
  C. Math & Bidi regression tests (synthetic bug-class vectors + every string in all 88 lessons via JSC)
  D. Sync & Baseline 7-scenario suite (sync_scan_template.py + js/sync-ui.js classifyFileChanges via JSC)
  E. Privacy, static-site invariants & JS syntax check across all public files
"""

import argparse
import ast
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
JSC = Path("/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc")

BANNED_FILES = {"data/sync-state.json", "sync_scan.py", "scan_updates.sh", ".DS_Store"}
BANNED_EXTS = {".pdf", ".docx", ".pptx", ".xlsx", ".xls", ".mov", ".mp4", ".csv", ".zip", ".rmd"}
ALLOWED_DOWNLOAD_DOCX = {
    "data/courses/51033/downloads/r-commands-by-lessons.docx",
    "data/courses/51033/downloads/r-commands-by-topics.docx",
    "data/courses/6141/downloads/python-commands-by-lessons.docx",
    "data/courses/6141/downloads/python-commands-by-topics.docx",
    "data/courses/51102/downloads/glossary-51102.docx",
    "data/courses/6116/downloads/glossary-6116.docx",
    "data/courses/6141/downloads/glossary-6141.docx",
    "data/courses/6112/downloads/glossary-6112.docx",
    "data/courses/51101/downloads/glossary-51101.docx",
    "data/courses/51033/downloads/glossary-51033.docx",
    "data/courses/6164/downloads/glossary-6164.docx",
    "data/courses/6110/downloads/glossary-6110.docx",
}
BINARY_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico"}
ORDER_DEP_RE = re.compile(r"כל התשובות נכונות|אף תשובה לא נכונה|אף אחת מהתשובות|כל הנ\"ל|כל הנ״ל|אף אחת מן התשובות|(?:^|[\s(])א׳\s*ו-?\s*ב׳|תשובות א׳ ו-ב׳")
VALID_Q_TYPES = {"single_choice", "multi_choice", "true_false", "tf_unknown", "fill_blank", "cloze_paragraph", "spot_error", "matching", "ordering", "calculation", "self_explain", "code_runner"}
VALID_DIFF = {"standard", "advanced", "exam_level"}
FORBIDDEN_REGEXES = [
    ("google_drive_url", re.compile(r"https?://(?:drive|docs)\.google\.com/", re.I)),
    ("moodle_url", re.compile(r"https?://[^/\s\"']*moodle[^/\s\"']*", re.I)),
    ("personal_email", re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")),
    ("local_os_path", re.compile(r"(?:^|[\s\"'`(])(?:/Users/[A-Za-z0-9_.-]+|/home/[A-Za-z0-9_.-]+|[A-Za-z]:\\Users\\[A-Za-z0-9_.-]+)")),
    ("icloud_path", re.compile(r"com~apple~[A-Za-z]+Docs|/Library/Mobile\x20Documents/", re.I)),
    ("api_key", re.compile(r"\b(?:AIza[0-9A-Za-z_-]{30,}|sk-[0-9A-Za-z]{20,}|ghp_[0-9A-Za-z]{30,}|github_pat_[0-9A-Za-z_]{30,})\b")),
]
ID_9_RE = re.compile(r"(?<![\d.])\d{9}(?!\d)")
XSS_PATTERNS = ("<script", "<iframe", "onerror=", "onload=", "javascript:")


def detect_zip_prefix(zf: zipfile.ZipFile) -> str:
    for name in zf.namelist():
        if name.endswith("data/catalog.json"):
            return name[: -len("data/catalog.json")]
    raise AssertionError("Backup ZIP does not contain data/catalog.json")


def strip_es_syntax(src: str) -> str:
    s = re.sub(r"^import\s+[\s\S]*?from\s+['\"][^'\"]+['\"];?\s*$", "", src, flags=re.M)
    s = re.sub(r"^export\s+(?=(?:async\s+)?(?:function|const|let|var|class)\b)", "", s, flags=re.M)
    return s


def test_baseline_immutability(backup_zip: Path):
    zf = zipfile.ZipFile(backup_zip, "r")
    zip_prefix = detect_zip_prefix(zf)
    b_cat = json.loads(zf.read(zip_prefix + "data/catalog.json").decode("utf-8"))
    c_cat = json.loads((ROOT / "data/catalog.json").read_text(encoding="utf-8"))

    b_cids = [c["id"] for c in b_cat["courses"]]
    c_cids = [c["id"] for c in c_cat["courses"]]
    assert b_cids == c_cids, f"Course order/IDs changed: {b_cids} vs {c_cids}"

    orig_core_total = 0
    new_core_total = 0
    orig_reinf_total = 0
    new_reinf_total = 0

    for cid in b_cids:
        b_idx = json.loads(zf.read(zip_prefix + f"data/courses/{cid}/index.json").decode("utf-8"))
        c_idx = json.loads((ROOT / f"data/courses/{cid}/index.json").read_text(encoding="utf-8"))
        assert [l["id"] for l in b_idx["lessons"]] == [l["id"] for l in c_idx["lessons"]], f"{cid}: lesson IDs/order changed!"

        for lm in b_idx["lessons"]:
            rel = lm["dataPath"]
            b_ld = json.loads(zf.read(zip_prefix + rel).decode("utf-8"))
            c_ld = json.loads((ROOT / rel).read_text(encoding="utf-8"))
            assert [u["id"] for u in b_ld["units"]] == [u["id"] for u in c_ld["units"]], f"{rel}: unit IDs/order changed!"

            for bu, cu in zip(b_ld["units"], c_ld["units"]):
                bq = bu["questions"]
                cq = cu["questions"]
                assert len(cq) >= len(bq), f"{rel}/{bu['id']}: questions shrank!"
                assert cq[:len(bq)] == bq, f"{rel}/{bu['id']}: existing core questions were modified or reordered!"
                orig_core_total += len(bq)
                new_core_total += len(cq) - len(bq)

            br = b_ld.get("reinforcementQuestions", [])
            cr = c_ld.get("reinforcementQuestions", [])
            assert len(cr) >= len(br), f"{rel}: reinforcement shrank!"
            assert cr[:len(br)] == br, f"{rel}: existing reinforcement questions were modified or reordered!"
            orig_reinf_total += len(br)
            new_reinf_total += len(cr) - len(br)

    print(
        f"[A] BASELINE_IMMUTABILITY: PASS | 0 existing courses/lessons/units/questions/options/keys altered | "
        f"appended +{new_core_total} core (base {orig_core_total}) & +{new_reinf_total} reinforcement (base {orig_reinf_total})"
    )


def test_schema_readiness_and_python():
    cat = json.loads((ROOT / "data/catalog.json").read_text(encoding="utf-8"))
    mr_src = strip_es_syntax((ROOT / "js/math-render.js").read_text(encoding="utf-8"))
    rc_src = strip_es_syntax((ROOT / "js/readiness-check.js").read_text(encoding="utf-8"))

    # Collect all 88 lessons + synthetic lesson and run evaluateLessonReadiness via JSC
    all_lessons = []
    tot_l = tot_u = tot_c = tot_r = tot_calc = tot_code = 0
    for c in cat["courses"]:
        idx = json.loads((ROOT / c["indexPath"]).read_text(encoding="utf-8"))
        assert c["lessonCount"] == len(idx["lessons"]), f"{c['id']}: catalog lessonCount mismatch"
        for lm in idx["lessons"]:
            ld = json.loads((ROOT / lm["dataPath"]).read_text(encoding="utf-8"))
            tot_l += 1
            tot_u += len(ld["units"])
            lc = sum(len(u["questions"]) for u in ld["units"])
            lr = len(ld.get("reinforcementQuestions", []))
            assert lm["unitCount"] == len(ld["units"]), f"{c['id']}/{lm['id']}: unitCount mismatch"
            assert lm["questionCount"] == lc, f"{c['id']}/{lm['id']}: questionCount mismatch ({lm['questionCount']} != {lc})"
            tot_c += lc
            tot_r += lr
            for u in ld["units"]:
                for q in u["questions"]:
                    if q["type"] == "calculation": tot_calc += 1
                    if q["type"] == "code_runner": tot_code += 1
            for rq in ld.get("reinforcementQuestions", []):
                if rq["type"] == "calculation": tot_calc += 1
                if rq["type"] == "code_runner": tot_code += 1
            all_lessons.append((f"{c['id']}/{lm['id']}", ld))

    syn_ld = json.loads((ROOT / "tests/synthetic_lesson.json").read_text(encoding="utf-8"))
    all_lessons.append(("SYNTHETIC", syn_ld))

    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as tf:
        tf.write(mr_src + "\n" + rc_src + "\n")
        tf.write("const lessons = " + json.dumps(all_lessons, ensure_ascii=False) + ";\n")
        tf.write("""
let hardFails = [];
let coverageShortfalls = [];
for (const [tag, ld] of lessons) {
  const rep = evaluateLessonReadiness(ld, { minCorePerUnit: 4, minReinfPerUnit: 2 });
  if (rep.status !== 'pending_review') hardFails.push([tag, 'bad status ' + rep.status]);
  for (const ch of rep.checks) {
    if (!ch.passed) {
      if (ch.id === 'coverage') coverageShortfalls.push([tag, ch.details]);
      else hardFails.push([tag, ch.id, ch.details.slice(0, 5)]);
    }
  }
}
print(JSON.stringify({ checked: lessons.length, hardFails, coverageShortfalls }));
""")
        js_path = tf.name

    try:
        p = subprocess.run([str(JSC), js_path], capture_output=True, text=True, check=True)
        res = json.loads(p.stdout.strip())
    finally:
        Path(js_path).unlink(missing_ok=True)

    assert not res["hardFails"], f"Readiness hard failures: {res['hardFails'][:5]}"
    assert not any(tag == "SYNTHETIC" for tag, _ in res["coverageShortfalls"]), f"Synthetic lesson failed coverage: {res['coverageShortfalls']}"

    # Verify Python sandbox worker (UTF-8 Hebrew, no trailing newline, append 'a'/'a+', mode enforcement, flush, lockdown, AST of all code_runner questions)
    py_src = (ROOT / "js/python-worker.js").read_text(encoding="utf-8")
    m = re.search(r"pyodide\.runPython\(`([\s\S]+?)`\);", py_src)
    assert m, "Cannot locate pyodide.runPython block"
    ns = {}
    exec(m.group(1), ns)
    run_sb = ns["_run_sandboxed"]

    r_utf8 = json.loads(run_sb(
        "def f():\n with open('h.txt','w',encoding='utf-8') as o:\n  o.write('שלום\\nבלי שורה חדשה')\n with open('h.txt','r',encoding='utf-8') as i:\n  l1=i.readline(); p=i.tell(); l2=i.readline(); eof=i.readline(); i.seek(p); a2=i.readline(); i.seek(0); a1=i.readline()\n return (l1,l2,eof,a2,a1)",
        '[{"label":"u","expr":"f()","expected":"(\'שלום\\\\n\', \'בלי שורה חדשה\', \'\', \'בלי שורה חדשה\', \'שלום\\\\n\')"}]',
        json.dumps({"h.txt": ""}),
    ))
    assert r_utf8["ok"] and r_utf8["allPassed"], r_utf8

    r_app = json.loads(run_sb(
        "import io\ndef g():\n with open('a.txt','a',encoding='utf-8') as f:\n  p0=f.tell()\n  blk=False\n  try: f.read()\n  except io.UnsupportedOperation: blk=True\n  f.write('סוף'); f.flush()\n with open('a.txt','r',encoding='utf-8') as r:\n  txt=r.read()\n return (p0>0, blk, txt)",
        '[{"label":"a","expr":"g()","expected":"(True, True, \'התחלה\\\\nסוף\')"}]',
        json.dumps({"a.txt": "התחלה\n"}),
    ))
    assert r_app["ok"] and r_app["allPassed"], r_app

    r_lock = json.loads(run_sb("import os", "[]", "{}"))
    assert not r_lock["ok"] and "PermissionError" in r_lock["compileError"], r_lock

    # Parse AST of every code_runner question in 6141
    for jf in sorted((ROOT / "data/courses/6141/lessons").glob("*.json")):
        ld = json.loads(jf.read_text(encoding="utf-8"))
        for q in [q for u in ld["units"] for q in u["questions"]] + ld.get("reinforcementQuestions", []):
            if q["type"] == "code_runner":
                ast.parse(q["starterCode"])
                for tc in q["testCases"]:
                    ast.parse(tc["expr"], mode="eval")
                    ast.literal_eval(str(tc["expected"]))

    print(
        f"[B] SCHEMA_READINESS_PYTHON: PASS | {tot_l} lessons + synthetic ({tot_u} units, {tot_c} core + {tot_r} reinf = {tot_c+tot_r} q, "
        f"calc={tot_calc}, code_runner={tot_code}) | hardFails=0 | coverageShortfalls={len(res['coverageShortfalls'])} | Python sandbox PASS"
    )


def test_math_bidi_regressions():
    mr_src = strip_es_syntax((ROOT / "js/math-render.js").read_text(encoding="utf-8"))
    all_strings = []
    for cid_dir in sorted((ROOT / "data/courses").iterdir()):
        if not cid_dir.is_dir(): continue
        cid = cid_dir.name
        for jf in sorted(cid_dir.rglob("*.json")):
            if jf.name == "command-guide.json":
                continue
            d = json.loads(jf.read_text(encoding="utf-8"))
            def walk(o, pk=""):
                if isinstance(o, dict):
                    for k, v in o.items():
                        if k in ("codeBlock","starterCode","testCases","virtualFiles","officialFile","practiceFile","auxiliaryFile","file","id","dataPath","indexPath","englishTitle","expected","hintKeywords","courseId","lessonId","code","type","status","statusLabel"):
                            continue
                        walk(v, k)
                elif isinstance(o, list):
                    for x in o: walk(x, pk)
                elif isinstance(o, str) and o.strip():
                    all_strings.append((cid, "formula" if pk == "formula" else "prose", o))
            walk(d)

    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as tf:
        tf.write(mr_src + "\n")
        tf.write("const allStrings = " + json.dumps(all_strings, ensure_ascii=False) + ";\n")
        tf.write("""
function assert(cond, msg) { if (!cond) throw new Error('MATH_REGRESSION_FAIL: ' + msg); }
// 1. Targeted bug-class assertions
const absNorm = renderMathTextHtml('עבור c = -3 מתקיים ||-3v|| = |-3|*||v|| = 3*||v||', { courseId: '6116' });
assert(!absNorm.includes('⊢'), 'abs/norm turned into turnstile: ' + absNorm);
assert(absNorm.includes('‖−3v‖') && absNorm.includes('|−3|'), 'unary minus inside norm/abs missing: ' + absNorm);

const turnstile = renderFormulaHtml('MP: P -> Q ; P |- Q', { courseId: '6110' });
assert(turnstile.includes('⊢') && turnstile.includes('→'), 'intentional turnstile missing: ' + turnstile);

const vlam = renderMathTextHtml('המרחב העצמי V_lambda = Null(lambda*I_n - A)', { courseId: '6116' });
assert(!vlam.includes('V_lambda') && vlam.includes('<sub>λ</sub>'), 'V_lambda failed: ' + vlam);

const heHyp = renderMathTextHtml('עם μ = 60 דקות ו-σ = 8 דקות ו-χ² = 0 וגם ו-   Av = (-2, 4)^T', { courseId: '51102' });
const heStrip = heHyp.replace(/<[^>]+>/g, '');
assert(!/[\\u0590-\\u05ff]−/.test(heStrip), 'Hebrew hyphen turned to minus: ' + heStrip);

const fracPow = renderMathTextHtml('בדקו (3/4)^2 וכן (0/1) ו-(2020/2021)', { courseId: '6116' });
assert(fracPow.includes('(<span class="mfrac">') && fracPow.includes('<sup>2</sup>') && fracPow.includes('sr-only'), 'fraction grouping/a11y failed: ' + fracPow);
assert(fracPow.includes('(0/1)') && fracPow.includes('(2020/2021)'), 'slash separator wrongly stacked: ' + fracPow);

const hatSub = renderMathTextHtml('שיפוע בציוני תקן (ẑ_y = r·z_x) ו-ŷ_i', { courseId: '51102' });
assert(hatSub.includes('<sub>y</sub>') && hatSub.includes('<sub>i</sub>') && !/<\\/[a-z]+>[\\u0300-\\u036f]/.test(hatSub), 'hat+sub failed: ' + hatSub);

const pyCode = renderMathTextHtml('בפייתון math.sqrt(x), math.pi, t_str, m = [[1, 2], [3, 4]]', { courseId: '6141' });
assert(pyCode.includes('math.sqrt(x)') && pyCode.includes('t_str') && pyCode.includes('[[1, 2], [3, 4]]'), 'Python code altered: ' + pyCode);

const rCode = renderMathTextHtml('ב-R: n_items <- 5 ו-x <- 3 * 2^2', { courseId: '51033' });
assert(rCode.includes('n_items') && rCode.includes('&lt;-') && !rCode.includes('←'), 'R code altered: ' + rCode);

const ling = renderMathTextHtml('תנועות (a_a, o_u, e_o) ו-so-pi-ga', { courseId: '6112' });
assert(ling.includes('a_a') && ling.includes('so-pi-ga'), 'linguistics altered: ' + ling);

const plainAbs = renderPlainMathText('||-3v|| = |-3|*||v||', { courseId: '6116' });
assert(!plainAbs.includes('⊢') && plainAbs.includes('‖−3v‖'), 'plain math abs/norm failed: ' + plainAbs);

const thetaInt = renderMathTextHtml('הזווית theta in [0, pi] (ברדיאנים!)', { courseId: '6116' });
const thetaStrip = thetaInt.replace(/<[^>]+>/g, '');
assert(thetaStrip.includes('θ ∈ [0, π]') && !thetaStrip.includes('in [0'), 'theta interval membership failed: ' + thetaStrip);

const cautionT = renderMathTextHtml('שימו לב: ||c*v|| = |c|*||v|| (עם ערך מוחלט!) ולא c*||v||', { courseId: '6116' });
const cautionStrip = cautionT.replace(/<[^>]+>/g, '');
assert(!cautionStrip.includes('||') && !cautionStrip.includes('*') && !cautionStrip.includes('⊢') && cautionStrip.includes('‖') && cautionStrip.includes('|c|'), 'caution title failed: ' + cautionStrip);

const qHead = renderMathTextHtml('זכירה — תכונות גרף ẑ_y = r · z_x', { courseId: '51102' });
assert(qHead.includes('<sub>y</sub>') && qHead.includes('<sub>x</sub>') && !qHead.includes('ẑ_y') && !qHead.includes('z_x'), 'question heading sub failed: ' + qHead);

const plainPoly = renderPlainMathText('מרחב הפולינומים R_{<3}[x] מכיל', { courseId: '6116' });
assert(plainPoly.includes('ℝ(<3)[x]') && !plainPoly.includes('_{') && !plainPoly.includes('}'), 'plain dropdown poly failed: ' + plainPoly);

const leadComma = renderMathTextHtml('סימולציית מבחן במבנה האמיתי (180 דק׳, 20×5 = 100 נק׳)', { courseId: '51102' });
assert(leadComma.includes('180 דק׳, <bdi dir="ltr" class="math-inline">20×5 = 100</bdi>') && !leadComma.includes('<bdi dir="ltr" class="math-inline">,'), 'leading comma pulled into LTR math: ' + leadComma);

const heBold = renderMathTextHtml('הטענה נכונה **תמיד** וגם *תנאי הכרחי* במבחן.', { courseId: '6116' });
assert(heBold.includes('<strong>תמיד</strong>') && heBold.includes('<em>תנאי הכרחי</em>') && !heBold.includes('*'), 'Hebrew markdown emphasis failed: ' + heBold);

const pyPowKeep = renderMathTextHtml('חזקה נכתבת בעזרת ** (למשל 3 ** 4 שווה 81) ו-**חדש**', { courseId: '6141' });
assert(pyPowKeep.includes('3 ** 4') && pyPowKeep.includes('<strong>חדש</strong>') && !pyPowKeep.includes('<strong> (למשל'), 'Python ** preservation failed: ' + pyPowKeep);

const lingStarKeep = renderMathTextHtml("הילד אומר '*נֵרִים' ו־'*שָׂדִים'", { courseId: '6112' });
assert(lingStarKeep.includes('*נֵרִים') && !lingStarKeep.includes('<em>'), 'Linguistics * preservation failed: ' + lingStarKeep);

const plainMd = renderPlainMathText('נכון **תמיד** וגם *תנאי הכרחי*', { courseId: '6116' });
assert(!plainMd.includes('*') && plainMd.includes('תמיד') && plainMd.includes('תנאי הכרחי'), 'Plain markdown stripping failed: ' + plainMd);

// 2. Full-corpus scan across ALL strings in all 8 courses
let leaked = 0, unbalanced = 0, turnErr = 0, heMinErr = 0, tagSplit = 0, rawMdErr = 0;
const tagRe = /<(\\/?)(span|bdi|sub|sup|var|br|strong|em)\\b[^>]*>/g;
const rawMdCheckRe = /\\*\\*[\\u0590-\\u05ff][^*\\n<>]{0,80}?[\\u0590-\\u05ff"״׳)]\\*\\*|(?<![\\w*'"׳״])\\*[\\u0590-\\u05ff][^*\\n<>'"]{0,80}?[\\u0590-\\u05ff"״׳)]\\*(?![\\w*])/;
for (const [cid, kind, txt] of allStrings) {
  const html = kind === 'formula' ? renderFormulaHtml(txt, { courseId: cid }) : renderMathTextHtml(txt, { courseId: cid });
  if (html.includes('\\uE000') || html.includes('\\uE001')) leaked++;
  const st = []; let m, bad = false; tagRe.lastIndex = 0;
  while ((m = tagRe.exec(html)) !== null) {
    if (m[2] === 'br') continue;
    if (m[1] !== '/') st.push(m[2]);
    else if (!st.length || st.pop() !== m[2]) { bad = true; break; }
  }
  if (bad || st.length) unbalanced++;
  const stripped = html.replace(/<[^>]+>/g, '');
  if (cid !== '6110' && stripped.includes('⊢') && !txt.includes('⊢')) turnErr++;
  if (/[\\u0590-\\u05ff]−/.test(stripped) && !txt.includes('−')) heMinErr++;
  if (/<\\/[a-z]+>[\\u0300-\\u036f]/.test(html)) tagSplit++;
  if (rawMdCheckRe.test(stripped)) rawMdErr++;
}
assert(leaked === 0 && unbalanced === 0 && turnErr === 0 && heMinErr === 0 && tagSplit === 0 && rawMdErr === 0,
  JSON.stringify({ leaked, unbalanced, turnErr, heMinErr, tagSplit, rawMdErr }));
print('MATH_BIDI_OK: strings=' + allStrings.length);
""")
        js_path = tf.name

    try:
        p = subprocess.run([str(JSC), js_path], capture_output=True, text=True, check=True)
        print(f"[C] MATH_BIDI_REGRESSION: PASS | 14 bug-class assertions + {p.stdout.strip()}")
    finally:
        Path(js_path).unlink(missing_ok=True)


def test_sync_7_scenarios():
    tmp_dir = Path(tempfile.mkdtemp(prefix="sync_7test_"))
    try:
        courses_dir = tmp_dir / "courses"
        c51102 = courses_dir / "51102"
        c51102.mkdir(parents=True)
        state_file = tmp_dir / "private_state.json"
        f1 = c51102 / "lec1.txt"
        f2 = c51102 / "lec2.txt"
        f1.write_text("AAAA1111", encoding="utf-8")
        f2.write_text("BBBB2222", encoding="utf-8")

        def run_cli(*extra):
            cmd = [sys.executable, str(ROOT / "sync_scan_template.py"), "--local", str(courses_dir), "--state", str(state_file), *extra]
            return subprocess.run(cmd, capture_output=True, text=True, check=True).stdout

        # 1. First scan without baseline -> 'טרם נקבע קו בסיס', NOT all new, baseline NOT saved!
        o1 = run_cli()
        assert "טרם נקבע קו בסיס" in o1 and "[קובץ חדש]" not in o1 and not state_file.exists(), o1

        # Explicit baseline save (--update)
        run_cli("--update")
        assert state_file.is_file()

        # 2. Unchanged files -> 0 changes
        o2 = run_cli()
        assert "ללא שינוי: 2 | עריכת תוכן: 0 | חותמת זמן בלבד: 0 | קובץ חדש: 0 | עותק כפול: 0 | שינוי שם אמיתי: 0 | הוסרו: 0" in o2, o2

        # 3. Same-size + same-mtime edit -> DETECTED by default full SHA-256, missed ONLY by --fast-prefilter!
        st_orig = f1.stat()
        f1.write_text("ZZZZ9999", encoding="utf-8")  # exact same 8 bytes!
        os.utime(f1, (st_orig.st_atime, st_orig.st_mtime))  # exact same mtime!
        o3_full = run_cli()
        assert "עריכת תוכן: 1" in o3_full and "lec1.txt" in o3_full, f"Full SHA-256 missed same-size+same-mtime edit:\n{o3_full}"
        o3_fast = run_cli("--fast-prefilter")
        assert "מצב בדיקה מהירה ראשונית" in o3_fast and "עריכת תוכן: 0" in o3_fast, f"Expected fast prefilter warning/skip:\n{o3_fast}"
        # Restore f1 content & update baseline
        f1.write_text("AAAA1111", encoding="utf-8")
        os.utime(f1, (st_orig.st_atime, st_orig.st_mtime))

        # 4. Timestamp-only touch -> mtime_only
        os.utime(f1, (st_orig.st_atime + 200, st_orig.st_mtime + 200))
        o4 = run_cli()
        assert "חותמת זמן בלבד: 1" in o4 and "עריכת תוכן: 0" in o4, o4
        os.utime(f1, (st_orig.st_atime, st_orig.st_mtime))

        # 5. Duplicate copy while original still exists -> duplicate (NOT renamed!)
        f1_dup = c51102 / "lec1_copy.txt"
        f1_dup.write_text("AAAA1111", encoding="utf-8")
        o5 = run_cli()
        assert "עותק כפול: 1" in o5 and "שינוי שם אמיתי: 0" in o5 and "קובץ חדש: 0" in o5, o5
        f1_dup.unlink()

        # 6. True rename (old path removed, new path has same SHA-256) -> renamed (NOT added, NOT removed!)
        f2_ren = c51102 / "lec2_renamed.txt"
        f2.rename(f2_ren)
        o6 = run_cli()
        assert "שינוי שם אמיתי: 1" in o6 and "הוסרו: 0" in o6 and "קובץ חדש: 0" in o6, o6

        # 7. Removal including when 0 eligible files remain -> removed: 2
        f1.unlink()
        f2_ren.unlink()
        o7 = run_cli()
        assert "הוסרו: 2" in o7 and "לא מוחק שיעור אוטומטית" in o7, o7

        # Also test js/sync-ui.js classifyFileChanges directly in JSC!
        sync_src = strip_es_syntax((ROOT / "js/sync-ui.js").read_text(encoding="utf-8"))
        with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as tf:
            tf.write(sync_src + """
const base = [
  { key: '51102/a.txt', size: 8, mtime: 1000, sha256: 'hA' },
  { key: '51102/b.txt', size: 8, mtime: 1000, sha256: 'hB' },
  { key: '51102/c.txt', size: 8, mtime: 1000, sha256: 'hC' },
  { key: '51102/d.txt', size: 8, mtime: 1000, sha256: 'hD' }
];
const cur = [
  { key: '51102/a.txt', size: 8, mtime: 1000, sha256: 'hA_MOD' },   // same size+mtime edit
  { key: '51102/b.txt', size: 8, mtime: 2000, sha256: 'hB' },       // mtimeOnly
  { key: '51102/b_copy.txt', size: 8, mtime: 2000, sha256: 'hB' },  // duplicate (b still exists!)
  { key: '51102/c_ren.txt', size: 8, mtime: 1000, sha256: 'hC' },   // true rename (c gone!)
  { key: '51102/new.txt', size: 5, mtime: 3000, sha256: 'hNEW' }    // added
  // d.txt missing -> removed
];
const r = classifyFileChanges(base, cur);
if (r.modified.length !== 1 || r.mtimeOnly.length !== 1 || r.duplicate.length !== 1 || r.renamed.length !== 1 || r.added.length !== 1 || r.removed.length !== 1) {
  throw new Error('JS classifyFileChanges mismatch: ' + JSON.stringify(r));
}
const rEmpty = classifyFileChanges(base, []);
if (rEmpty.removed.length !== 4) throw new Error('JS empty-dir removal failed: ' + JSON.stringify(rEmpty));
print('JS_CLASSIFY_OK');
""")
            js_path = tf.name
        try:
            p = subprocess.run([str(JSC), js_path], capture_output=True, text=True, check=True)
            assert "JS_CLASSIFY_OK" in p.stdout
        finally:
            Path(js_path).unlink(missing_ok=True)

        print("[D] SYNC_7_SCENARIOS (CLI + JS classifyFileChanges): PASS")
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def test_privacy_static_and_js_syntax():
    # 1. JS syntax + static helper-import check on every js/*.js
    js_files = sorted((ROOT / "js").glob("*.js"))
    helper_names = ("formatRtlSafeHtml", "formatMathFormulaHtml", "formatFilenameHtml", "isolateLtrPlain", "escapeHtml")
    for jf in js_files:
        src = jf.read_text(encoding="utf-8")
        p = subprocess.run([str(JSC), "-e", f"checkModuleSyntax({json.dumps(src)})"], capture_output=True, text=True)
        if p.returncode != 0:
            p2 = subprocess.run([str(JSC), "-e", f"checkSyntax({json.dumps(src)})"], capture_output=True, text=True)
            assert p2.returncode == 0, f"JS syntax error in {jf.name}: {p.stderr} | {p2.stderr}"
        for hn in helper_names:
            if re.search(rf"\b{hn}\s*\(", src):
                has_decl = re.search(rf"\b(?:function|const|let|var)\s+{hn}\b", src)
                has_imp = re.search(rf"import\s*\{{[^}}]*\b{hn}\b[^}}]*\}}\s*from\b", src)
                assert has_decl or has_imp, f"Missing import/declaration for {hn} in js/{jf.name}!"

    # 1b. Course-level v4.1 invariants across ALL 8 courses
    cat = json.loads((ROOT / "data/catalog.json").read_text(encoding="utf-8"))
    expected_cids = ["51102", "6116", "6141", "6112", "51101", "51033", "6164", "6110"]
    assert [c["id"] for c in cat["courses"]] == expected_cids, f"Unexpected course list: {[c['id'] for c in cat['courses']]}"
    assert not (ROOT / "data/courses/51184").exists(), "51184 directory must be removed!"

    all_global_ids = set()
    all_q_diff_missing = []
    all_q_invalid_types = []
    all_order_dep = []

    cat_course_by_id = {c["id"]: c for c in cat["courses"]}
    for cid in expected_cids:
        cdir = ROOT / f"data/courses/{cid}"
        idx = json.loads((cdir / "index.json").read_text(encoding="utf-8"))
        c_upd = cat_course_by_id[cid].get("lastUpdated", "")
        i_upd = idx.get("lastUpdated", "")
        assert re.match(r"^\d{4}-\d{2}-\d{2}$", c_upd) and c_upd == i_upd, f"{cid}: per-course lastUpdated missing or mismatched ({c_upd} vs {i_upd})"
        tp = json.loads((cdir / "topics.json").read_text(encoding="utf-8"))
        fc = json.loads((cdir / "flashcards.json").read_text(encoding="utf-8"))
        ex = json.loads((cdir / "exam-sim.json").read_text(encoding="utf-8"))
        pe = json.loads((cdir / "past-exams.json").read_text(encoding="utf-8"))

        topic_ids = {t["id"] for t in tp["topics"]}
        assert len(topic_ids) >= 7, f"{cid}: too few topics"
        assert len(fc["cards"]) >= 45, f"{cid}: too few flashcards ({len(fc['cards'])})"
        for card in fc["cards"]:
            assert card["topicId"] in topic_ids, f"{cid}: flashcard {card['id']} invalid topicId {card['topicId']}"
            gid = f"{cid}:{card['id']}"
            assert gid not in all_global_ids, f"Duplicate ID: {gid}"
            all_global_ids.add(gid)

        ex_qs = [q for s in ex["sections"] for q in s["questions"]]
        assert sum(q["points"] for q in ex_qs) == 100, f"{cid}: exam-sim points != 100"
        assert ex["totalPoints"] == 100
        for q in ex_qs:
            gid = f"{cid}:{q['id']}"
            assert gid not in all_global_ids, f"Duplicate ID: {gid}"
            all_global_ids.add(gid)
            if q["type"] not in VALID_Q_TYPES:
                all_q_invalid_types.append((cid, "exam-sim", q["id"], q["type"]))
            if q.get("difficultyLevel") not in VALID_DIFF:
                all_q_diff_missing.append((cid, "exam-sim", q["id"]))
            if q.get("topicId") and q["topicId"] not in topic_ids:
                raise AssertionError(f"{cid}: exam-sim {q['id']} invalid topicId {q['topicId']}")
            for opt in q.get("options", []):
                lbl = opt.get("label", "") if isinstance(opt, dict) else str(opt)
                if ORDER_DEP_RE.search(lbl):
                    all_order_dep.append((cid, q["id"], lbl))

        lesson_q_total = 0
        for lm in idx["lessons"]:
            ld = json.loads((ROOT / lm["dataPath"]).read_text(encoding="utf-8"))
            for u in ld["units"]:
                for img in u.get("images", []):
                    assert (ROOT / img["src"]).is_file(), f"Missing image {img['src']} in {cid}/{lm['id']}"
                for blk in u.get("explanationBlocks", []):
                    for img in blk.get("images", []):
                        assert (ROOT / img["src"]).is_file(), f"Missing block image {img['src']} in {cid}/{lm['id']}"
                for q in u["questions"]:
                    lesson_q_total += 1
                    gid = f"{cid}:{q['id']}"
                    assert gid not in all_global_ids, f"Duplicate ID: {gid}"
                    all_global_ids.add(gid)
                    if q["type"] not in VALID_Q_TYPES:
                        all_q_invalid_types.append((cid, lm["id"], q["id"], q["type"]))
                    if q.get("difficultyLevel") not in VALID_DIFF:
                        all_q_diff_missing.append((cid, lm["id"], q["id"]))
                    for opt in q.get("options", []):
                        lbl = opt.get("label", "") if isinstance(opt, dict) else str(opt)
                        if ORDER_DEP_RE.search(lbl):
                            all_order_dep.append((cid, q["id"], lbl))
            for rq in ld.get("reinforcementQuestions", []):
                lesson_q_total += 1
                gid = f"{cid}:{rq['id']}"
                assert gid not in all_global_ids, f"Duplicate ID: {gid}"
                all_global_ids.add(gid)
                if rq["type"] not in VALID_Q_TYPES:
                    all_q_invalid_types.append((cid, lm["id"], rq["id"], rq["type"]))
                if rq.get("difficultyLevel") not in VALID_DIFF:
                    all_q_diff_missing.append((cid, lm["id"], rq["id"]))
                for opt in rq.get("options", []):
                    lbl = opt.get("label", "") if isinstance(opt, dict) else str(opt)
                    if ORDER_DEP_RE.search(lbl):
                        all_order_dep.append((cid, rq["id"], lbl))

        assert sum(t["questionCount"] for t in tp["topics"]) == lesson_q_total, f"{cid}: topics sum != lesson Q total"
        assert isinstance(pe.get("hasPastExams"), bool), f"{cid}: past-exams missing hasPastExams"

    assert not all_q_invalid_types, f"Invalid question types: {all_q_invalid_types[:10]}"
    assert not all_q_diff_missing, f"Missing difficultyLevel: {all_q_diff_missing[:10]}"
    assert not all_order_dep, f"Order-dependent option wording: {all_order_dep[:10]}"

    # Course-specific Week-12 & Requirement checks
    idx51102 = json.loads((ROOT / "data/courses/51102/index.json").read_text(encoding="utf-8"))
    assert len(idx51102["lessons"]) == 11, "51102 must have 11 lessons (incl. Bayes L11)"
    lmap51102 = {l["id"]: l for l in idx51102["lessons"]}
    assert lmap51102["lesson-11"]["sourceVerificationStatus"] == "verified_exact"
    assert lmap51102["lesson-03"]["officialFile"] == "עותק של lecture_03_Dispersion.pptx" and lmap51102["lesson-03"]["sourceVerificationStatus"] == "verified_exact"
    assert lmap51102["lesson-06"]["sourceVerificationStatus"] == "verified_exact"
    assert lmap51102["lesson-10"]["sourceVerificationStatus"] == "verified_exact"

    idx6116 = json.loads((ROOT / "data/courses/6116/index.json").read_text(encoding="utf-8"))
    tp6116 = json.loads((ROOT / "data/courses/6116/topics.json").read_text(encoding="utf-8"))
    assert sum(1 for f in tp6116["formulas"] if f["id"].startswith("f_6116_thm_")) == 12, "6116 must have all 12 official final-exam theorems"
    assert "referenceMaterials" not in idx6116, "6116 referenceMaterials with Drive links must be removed"

    idx6112 = json.loads((ROOT / "data/courses/6112/index.json").read_text(encoding="utf-8"))
    assert any(l["id"] == "tutorial-10" and l.get("displayLabel") == "תרגול 10" for l in idx6112["lessons"]), "6112 must have separate tutorial-10"
    assert any(l["id"] == "lesson-11" and l.get("sourceVerificationStatus") == "verified_exact" for l in idx6112["lessons"]), "6112 must include lesson-11 (שפה ומחשבה)"

    idx51033 = json.loads((ROOT / "data/courses/51033/index.json").read_text(encoding="utf-8"))
    assert [l["id"] for l in idx51033["lessons"]] == [f"lesson-{i:02d}" for i in range(1, 15)], "51033 must be lesson-01..lesson-14"
    assert not (ROOT / "data/courses/51033/assets/lesson-04/images/import_df.png").exists(), "import_df.png must be deleted"
    # Verify zero EXIF/XMP/comment metadata in ALL 51033 images
    import struct
    for img_p in sorted((ROOT / "data/courses/51033/assets").rglob("*")):
        if not img_p.is_file(): continue
        raw_img = img_p.read_bytes()
        if raw_img[:8] == b"\x89PNG\r\n\x1a\n":
            pos = 8
            while pos + 8 <= len(raw_img):
                ln, ct = struct.unpack(">I4s", raw_img[pos:pos+8])
                assert ct not in {b"eXIf", b"tEXt", b"zTXt", b"iTXt", b"tIME", b"pHYs", b"iCCP"}, f"PNG metadata {ct} in {img_p}"
                pos += 12 + ln
        elif raw_img[:2] == b"\xff\xd8":
            pos = 2
            while pos + 4 <= len(raw_img):
                if raw_img[pos] != 0xff: break
                m = raw_img[pos+1]
                if m == 0xda: break
                if m in (0xd8, 0xd9) or (0xd0 <= m <= 0xd7): pos += 2; continue
                ln = struct.unpack(">H", raw_img[pos+2:pos+4])[0]
                assert not ((0xe1 <= m <= 0xef) or m == 0xfe), f"JPEG metadata 0xFF{m:02X} in {img_p}"
                pos += 2 + ln

    idx6164 = json.loads((ROOT / "data/courses/6164/index.json").read_text(encoding="utf-8"))
    lmap6164 = {l["id"]: l for l in idx6164["lessons"]}
    for lid in ("lesson-02", "lesson-09", "lesson-10", "lesson-11"):
        assert lmap6164[lid]["sourceVerificationStatus"] == "verified_exact", f"6164 {lid} must be verified_exact"

    idx6110 = json.loads((ROOT / "data/courses/6110/index.json").read_text(encoding="utf-8"))
    lmap6110 = {l["id"]: l for l in idx6110["lessons"]}
    assert lmap6110["lesson-10"]["sourceVerificationStatus"] == "verified_exact", "6110 lesson-10 must be verified_exact"

    # Command Guides validation (51033 R & 6141 Python)
    for cg_cid, expected_cmds in (("51033", 292), ("6141", 169)):
        cg_path = ROOT / f"data/courses/{cg_cid}/command-guide.json"
        assert cg_path.is_file(), f"Missing command-guide.json for {cg_cid}"
        cg = json.loads(cg_path.read_text(encoding="utf-8"))
        for mk in ("by_lessons", "by_topics"):
            mobj = cg["modes"][mk]
            assert mobj["commandCount"] == expected_cmds, f"{cg_cid}/{mk}: commandCount {mobj['commandCount']} != {expected_cmds}"
            assert len(mobj["sections"]) >= 10, f"{cg_cid}/{mk}: too few sections"
            dl_rel = mobj["downloadPath"]
            assert dl_rel in ALLOWED_DOWNLOAD_DOCX, f"{cg_cid}/{mk}: unexpected downloadPath {dl_rel}"
            assert (ROOT / dl_rel).is_file(), f"Missing downloadable docx: {dl_rel}"

    # Glossaries validation (all 8 courses)
    for gl_cid in ("51102", "6116", "6141", "6112", "51101", "51033", "6164", "6110"):
        gl_path = ROOT / f"data/courses/{gl_cid}/glossary.json"
        assert gl_path.is_file(), f"Missing glossary.json for {gl_cid}"
        gl = json.loads(gl_path.read_text(encoding="utf-8"))
        assert gl["courseId"] == gl_cid
        assert gl["chapterCount"] == len(gl["chapters"]) and gl["chapterCount"] >= 7, f"{gl_cid}: glossary chapterCount mismatch"
        dl_rel = gl["downloadPath"]
        assert dl_rel in ALLOWED_DOWNLOAD_DOCX, f"{gl_cid}: unexpected glossary downloadPath {dl_rel}"
        assert (ROOT / dl_rel).is_file(), f"Missing glossary docx: {dl_rel}"
        actual_terms = 0
        for ch in gl["chapters"]:
            for blk in ch.get("blocks", []):
                if blk.get("type") == "table":
                    for row in blk.get("rows", []):
                        if row.get("isTerm"):
                            actual_terms += 1
                elif blk.get("type") == "image":
                    assert (ROOT / blk["src"]).is_file(), f"{gl_cid}: missing glossary image {blk['src']}"
        assert gl["termCount"] == actual_terms and actual_terms > 0, f"{gl_cid}: glossary termCount {gl['termCount']} != {actual_terms}"

    # Brand, privacy & UI checks
    index_html = (ROOT / "index.html").read_text(encoding="utf-8")
    readme_md = (ROOT / "README.md").read_text(encoding="utf-8")
    app_js = (ROOT / "js/app.js").read_text(encoding="utf-8")
    assert "פסיכוקוניציה" in index_html and "פסיכוקוניציה" in readme_md and "פסיכוקוניציה" in app_js
    for target_name, target_src in (("index.html", index_html), ("js/app.js", app_js)):
        assert "אתר לימוד לא רשמי, לא מטעם האוניברסיטה. ייתכנו טעויות." in target_src, f"Missing unofficial disclaimer in {target_name}"
        assert "דיווח על טעות או בקשת הסרה" in target_src, f"Missing contact link label in {target_name}"
        assert "mailto:guyshvimer4@gmail.com" in target_src, f"Missing mailto contact link in {target_name}"
    assert "unit-sidebar" not in app_js and "unit-sidebar" not in index_html
    cat_check = json.loads((ROOT / "data/catalog.json").read_text(encoding="utf-8"))
    for cc in cat_check["courses"]:
        sn = cc.get("sourceNote", "")
        assert "local_alternative" not in sn and not re.search(r"lesson-\d+", sn), f"Raw internal token in catalog sourceNote for {cc['id']}: {sn}"
    assert 'href="#/course/51102"' not in app_js.split("async function renderHome()")[1].split("async function resolveCourse")[0], "Home 51102 shortcut must be removed!"

    # 2. Privacy & static-site scan across ALL public files in ROOT
    local_dev = os.environ.get("LOCAL_DEV_SCAN") == "1"
    scanned = 0
    for fp in sorted(ROOT.rglob("*")):
        if not fp.is_file(): continue
        rel = fp.relative_to(ROOT).as_posix()
        if ".git" in fp.parts or "__pycache__" in fp.parts: continue
        if local_dev and (rel in BANNED_FILES or fp.name == "גיא אפליקצית למידה.zip"):
            continue
        assert rel not in BANNED_FILES, f"Banned file present: {rel}"
        if rel in ALLOWED_DOWNLOAD_DOCX:
            import xml.etree.ElementTree as ET
            with zipfile.ZipFile(fp, "r") as dzf:
                doc_xml_raw = dzf.read("word/document.xml").decode("utf-8", errors="replace")
                core_xml_raw = dzf.read("docProps/core.xml").decode("utf-8", errors="replace") if "docProps/core.xml" in dzf.namelist() else ""
            xml_blob = doc_xml_raw + ("\n" + core_xml_raw if core_xml_raw else "")
            for bad_docx_tok in ("יואב קרן", "yoav", "guy shvimer", "C:/Users/guy"):
                assert bad_docx_tok.lower() not in xml_blob.lower(), f"Forbidden token '{bad_docx_tok}' in {rel}"
            for label, rx in FORBIDDEN_REGEXES:
                m = rx.search(xml_blob)
                assert not m, f"Forbidden pattern '{label}' in {rel}"
            doc_root = ET.fromstring(doc_xml_raw)
            visible_parts = [el.text for el in doc_root.iter("{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t") if el.text]
            visible_txt = " ".join(visible_parts) + "\n" + re.sub(r"<[^>]+>", " ", core_xml_raw)
            assert not ID_9_RE.search(visible_txt), f"9-digit number in visible text of {rel}"
            scanned += 1
            continue
        assert fp.suffix.lower() not in BANNED_EXTS, f"Banned extension present: {rel}"
        if fp.suffix.lower() in BINARY_IMAGE_EXTS:
            continue
        txt = fp.read_text(encoding="utf-8")
        if rel not in ("tests/run_regression_suite.py",):
            for bad_tok in ("054-220-8100", "סטאטוס לימוד", "גיא אפליקצית למידה", "51184", "driveFileId", "import_df.png", "יואב קרן", "yoav", "guy shvimer", "C:/Users/guy"):
                assert bad_tok.lower() not in txt.lower(), f"Forbidden leftover string '{bad_tok}' in {rel}"
        for label, rx in FORBIDDEN_REGEXES:
            scan_txt = txt
            if label == "personal_email" and rel in ("index.html", "js/app.js", "tests/run_regression_suite.py"):
                scan_txt = scan_txt.replace("mailto:guyshvimer4@gmail.com", "")
            m = rx.search(scan_txt)
            assert not m, f"Forbidden pattern '{label}' ({m.group(0)[:50]}) in {rel}"
        if rel != "data/catalog.json":
            assert not ID_9_RE.search(txt), f"9-digit number in {rel}"
        if rel.endswith(".json"):
            low = txt.lower()
            for xp in XSS_PATTERNS:
                assert xp not in low, f"XSS pattern '{xp}' in {rel}"
        scanned += 1

    print(f"[E] PRIVACY_STATIC_JS_SYNTAX: PASS | {len(js_files)}/{len(js_files)} JS modules clean | {len(all_global_ids)} unique IDs | {scanned} public files scanned, 0 leaks")


LENGTH_BIAS_ENFORCED_COURSES = ["51101", "6110", "6112", "6164", "51102", "51033", "6141", "6116"]


def test_single_choice_length_bias():
    order = ["51101", "6110", "6112", "6164", "51102", "51033", "6141", "6116"]
    summary = []
    grand_tot = grand_strict = grand_tie = 0
    for cid in order:
        tot = strict = tie = 0
        cdir = ROOT / "data" / "courses" / cid
        files = sorted((cdir / "lessons").glob("*.json"))
        es = cdir / "exam-sim.json"
        if es.is_file():
            files.append(es)
        for fp in files:
            d = json.loads(fp.read_text(encoding="utf-8"))
            qs = []
            if fp.name == "exam-sim.json":
                for sec in d.get("sections", []):
                    qs.extend(sec.get("questions", []))
            else:
                for u in d.get("units", []):
                    qs.extend(u.get("questions", []))
                qs.extend(d.get("reinforcementQuestions", []))
            for q in qs:
                if q.get("type") != "single_choice":
                    continue
                opts = q.get("options", [])
                corr_id = q.get("correctOptionId")
                corr_len = None
                other_lens = []
                for o in opts:
                    ln = len(str(o.get("label", "")).strip())
                    if o.get("id") == corr_id:
                        corr_len = ln
                    else:
                        other_lens.append(ln)
                assert corr_len is not None and other_lens, f"Malformed single_choice {cid}/{fp.name}/{q.get('id')}"
                mx_other = max(other_lens)
                tot += 1
                if corr_len > mx_other:
                    strict += 1
                if corr_len >= mx_other:
                    tie += 1
        sp = (100.0 * strict / tot) if tot else 0.0
        tp = (100.0 * tie / tot) if tot else 0.0
        grand_tot += tot
        grand_strict += strict
        grand_tie += tie
        enforced = cid in LENGTH_BIAS_ENFORCED_COURSES
        if enforced:
            assert 20.0 <= sp <= 30.0, f"Length bias strict_longest out of 20-30% for {cid}: {strict}/{tot} ({sp:.1f}%)"
            assert 20.0 <= tp <= 30.0, f"Length bias max_or_tie out of 20-30% for {cid}: {tie}/{tot} ({tp:.1f}%)"
        tag = "ENFORCED" if enforced else "pending"
        summary.append(f"{cid}:{sp:.1f}%/{tp:.1f}%({strict}/{tot},{tag})")
    gsp = (100.0 * grand_strict / grand_tot) if grand_tot else 0.0
    gtp = (100.0 * grand_tie / grand_tot) if grand_tot else 0.0
    print(f"[F] SINGLE_CHOICE_LENGTH_BIAS: PASS | enforced={len(LENGTH_BIAS_ENFORCED_COURSES)}/8 | total={gsp:.1f}%/{gtp:.1f}% ({grand_strict}/{grand_tot}) | " + " ".join(summary))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--backup", type=str, default=None, help="Path to baseline backup ZIP for immutability verification")
    args = ap.parse_args()
    if args.backup:
        test_baseline_immutability(Path(args.backup))
    test_schema_readiness_and_python()
    test_math_bidi_regressions()
    test_sync_7_scenarios()
    test_privacy_static_and_js_syntax()
    test_single_choice_length_bias()
    print("ALL_REGRESSION_SUITES_PASSED")


if __name__ == "__main__":
    main()
