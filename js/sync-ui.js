// Incremental Sync Diff Checker (Baseline vs Full SHA-256 Default + 6-Category Diff)
// & Local Course/Lesson JSON Import/Export UI with Readiness Review Gate
import { escapeHtml, formatRtlSafeHtml } from './bidi.js';
import {
  loadCustomBundles,
  upsertCustomLesson,
  upsertCustomCourse,
  deleteCustomLesson,
  deleteCustomCourse
} from './storage.js';
import { evaluateLessonReadiness } from './readiness-check.js';

const ID_RE = /\b\d{8,9}\b/;
const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const BROWSER_BASELINE_KEY = 'hebrew_study_pilot_v1:browser_scan_baseline_v1';
const EXCLUDED_PATTERNS = [
  '~$', 'דוח קריאה', 'מטלות', 'מבחני עבר', 'בחנים לדוגמא',
  'פתרון', 'with_answers', 'Principles-of-Neurobiology', 'Molecular Cell Biology',
  'Anna’s Archive', "Anna's Archive", 'תשלום מקדמה', 'אישור לימודים',
  'אישור גובה שכל', 'התאמות 26', 'מתווה מילואים', 'קובץ מעקב שנה א',
  'sync-state.json', 'תפיסת נסיבות.pdf'
];

export function isExcludedPath(relPath) {
  if (ID_RE.test(relPath)) return true;
  if (relPath.includes('/data/courses/') || relPath.includes('/.git/')) return true;
  return EXCLUDED_PATTERNS.some((p) => relPath.includes(p));
}

// Pure 6-category diff engine (exported for automated regression tests):
// modified, mtimeOnly, added, duplicate, renamed (ONLY when old path no longer exists), removed (even when newFiles is empty)
export function classifyFileChanges(oldFiles, newFiles) {
  const oldMap = new Map();
  for (const f of oldFiles || []) oldMap.set(f.key, f);
  const newMap = new Map();
  for (const f of newFiles || []) newMap.set(f.key, f);

  const unchanged = [];
  const modified = [];
  const mtimeOnly = [];
  const existingHashes = new Set();

  // 1. Keys present in BOTH old and new
  for (const [k, nv] of newMap.entries()) {
    if (!oldMap.has(k)) continue;
    const ov = oldMap.get(k);
    if (ov.sha256 && nv.sha256 && ov.sha256 !== nv.sha256) {
      modified.push(nv);
    } else if (ov.size !== nv.size) {
      modified.push(nv);
    } else if (Math.abs((ov.mtime || 0) - (nv.mtime || 0)) > 2) {
      mtimeOnly.push(nv);
    } else {
      unchanged.push(nv);
    }
    if (nv.sha256) existingHashes.add(nv.sha256);
  }

  // 2. Old keys that NO LONGER EXIST in newMap
  const missingOldKeys = [];
  const missingByHash = new Map();
  for (const [k, ov] of oldMap.entries()) {
    if (newMap.has(k)) continue;
    missingOldKeys.push(k);
    if (ov.sha256) {
      if (!missingByHash.has(ov.sha256)) missingByHash.set(ov.sha256, []);
      missingByHash.get(ov.sha256).push(k);
    }
  }

  // 3. New keys not present in oldMap -> renamed (old path gone) | duplicate (content exists at another live path) | added
  const added = [];
  const duplicate = [];
  const renamed = [];
  const matchedMissing = new Set();

  for (const [k, nv] of newMap.entries()) {
    if (oldMap.has(k)) continue;
    const h = nv.sha256;
    const missingQueue = h ? missingByHash.get(h) : null;
    if (missingQueue && missingQueue.length > 0) {
      const oldKey = missingQueue.shift();
      renamed.push({ oldKey, key: nv.key, size: nv.size, mtime: nv.mtime, sha256: h });
      matchedMissing.add(oldKey);
      existingHashes.add(h);
    } else if (h && existingHashes.has(h)) {
      duplicate.push(nv);
    } else {
      added.push(nv);
      if (h) existingHashes.add(h);
    }
  }

  // 4. Remaining unmatched missing old keys -> removed (even when newFiles is empty!)
  const removed = [];
  for (const k of missingOldKeys) {
    if (!matchedMissing.has(k)) removed.push(oldMap.get(k));
  }

  return { unchanged, modified, mtimeOnly, added, duplicate, renamed, removed };
}

function loadBrowserBaseline() {
  try {
    const raw = localStorage.getItem(BROWSER_BASELINE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.files)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveBrowserBaseline(baselineObj) {
  try {
    localStorage.setItem(BROWSER_BASELINE_KEY, JSON.stringify(baselineObj));
    return true;
  } catch {
    return false;
  }
}

function clearBrowserBaseline() {
  try {
    localStorage.removeItem(BROWSER_BASELINE_KEY);
  } catch {
    // ignore storage errors
  }
}

async function computeSha256Hex(file) {
  if (!window.crypto || !window.crypto.subtle) return null;
  try {
    const buf = await file.arrayBuffer();
    const digest = await window.crypto.subtle.digest('SHA-256', buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}

function downloadJsonFile(filename, obj) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function resolveBaseline(syncState, browserBaseline) {
  if (browserBaseline && Array.isArray(browserBaseline.files)) {
    return {
      source: 'browser',
      timestamp: browserBaseline.savedAt,
      files: browserBaseline.files
    };
  }
  if (syncState && syncState.lastScanAt && Array.isArray(syncState.localFiles) && syncState.localFiles.length > 0) {
    return {
      source: 'private_manifest',
      timestamp: syncState.lastScanAt,
      files: syncState.localFiles
    };
  }
  return null;
}

export async function renderSyncDialogBody(container, fetchJson) {
  let syncState = null;
  try {
    syncState = await fetchJson('data/sync-state.json');
  } catch {
    syncState = null;
  }

  let browserBaseline = loadBrowserBaseline();
  let activeBaseline = resolveBaseline(syncState, browserBaseline);
  let lastSnapshot = null;

  const formatBaselineLabel = (bl) => bl
    ? (bl.source === 'browser'
      ? `קו בסיס מקומי בדפדפן (${new Date(bl.timestamp).toLocaleString('he-IL')} · ${bl.files.length} קבצים)`
      : `מניפסט פרטי מקומי (${new Date(bl.timestamp).toLocaleString('he-IL')} · ${bl.files.length} קבצים)`)
    : 'טרם נקבע קו בסיס';

  const courseRows = syncState && syncState.courses
    ? Object.entries(syncState.courses).map(([cid, info]) => `
        <tr>
          <td><span class="ltr-inline">${escapeHtml(cid)}</span></td>
          <td style="text-align:start;">${escapeHtml(info.name || cid)}</td>
          <td><span class="ltr-inline">${info.driveCount || 0}</span></td>
          <td><span class="ltr-inline">${info.localCount || 0}</span></td>
        </tr>
      `).join('')
    : '<tr><td colspan="4" style="text-align:start;"><strong>טרם נקבע קו בסיס בשרת:</strong> קובץ המניפסט הפרטי (<code class="ltr-inline">data/sync-state.json</code>) אינו עולה לענף הציבורי. קבעו קו בסיס מקומי בדפדפן בלחיצה מפורשת למטה, או הריצו מקומית <code class="ltr-inline">sync_scan_template.py</code>.</td></tr>';

  const defaultPrompt = buildIncrementalPrompt(activeBaseline, []);

  container.innerHTML = `
    <section style="margin-block-end:1rem;padding:0.85rem;border:1px solid var(--border);border-radius:var(--radius-md);background:var(--bg-subtle);">
      <p style="margin:0 0 0.45rem;font-size:0.92rem;">
        מצב קו בסיס נוכחי: <strong id="sync-baseline-label">${escapeHtml(formatBaselineLabel(activeBaseline))}</strong>
      </p>
      <ul style="margin:0;padding-inline-start:1.2rem;font-size:0.84rem;color:var(--ink-secondary);">
        <li><strong>קו בסיס מקומי בפעולה מפורשת בלבד:</strong> ללא קו בסיס קודם מוצג <strong>״טרם נקבע קו בסיס״</strong> בלי לדווח שכל הקבצים חדשים — קו הבסיס נשמר או מתעדכן רק בלחיצה מפורשת על כפתור השמירה.</li>
        <li><strong>אימות SHA-256 מלא כברירת מחדל:</strong> כל קובץ מתאים נבדק לפי תוכן (SHA-256) כדי לזהות גם עריכה ללא שינוי בגודל או בחותמת הזמן, ולהבחין בין עריכת תוכן, שינוי חותמת זמן בלבד, קובץ חדש, עותק כפול, שינוי שם אמיתי והסרה.</li>
        <li><strong>מקומי לדפדפן ואינו מפרסם:</strong> סריקה או ייבוא מקומי אינם מוחקים/משנים שיעורים אוטומטית ואינם מפרסמים את האתר — <strong>רק בנייה, בדיקות מוכנות ופרסום מחליפים את נתוני ברירת המחדל לכולם</strong>.</li>
      </ul>
    </section>

    <section style="margin-block-end:1.1rem;">
      <div class="data-table-wrap">
        <table class="data-table">
          <thead><tr><th>קוד</th><th>קורס</th><th>פריטים (דרייב)</th><th>קבצים (מקומי)</th></tr></thead>
          <tbody>${courseRows}</tbody>
        </table>
      </div>
    </section>

    <section style="margin-block-end:1.1rem;padding:0.9rem;border:1px solid var(--border);border-radius:var(--radius-md);background:var(--bg-subtle);">
      <h3 style="margin:0 0 0.45rem;font-size:1rem;">1. בדיקת שינויים מקומית בדפדפן (בדיקת SHA-256 מלאה כברירת מחדל)</h3>
      <p style="margin:0 0 0.6rem;font-size:0.86rem;color:var(--ink-secondary);">
        בחרו תיקיית קורסים מקומית במחשב. הקבצים נבדקים מקומית בדפדפן בלבד ללא העלאה, ללא שינוי או מחיקה של שיעורים וללא איפוס התקדמות.
      </p>
      <label style="display:flex;align-items:flex-start;gap:0.45rem;font-size:0.83rem;margin-block-end:0.65rem;cursor:pointer;color:var(--ink-secondary);">
        <input type="checkbox" id="sync-fast-prefilter" style="margin-block-start:0.2rem;" />
        <span><strong>מצב בדיקה מהירה ראשונית בלבד</strong> (סינון לפי גודל וחותמת זמן — אזהרה: עלול להחמיץ עריכות תוכן כשהגודל וחותמת הזמן נשארים זהים)</span>
      </label>
      <div style="display:flex;flex-wrap:wrap;gap:0.5rem;align-items:center;">
        <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
          📂 בחירת תיקייה לסריקה מקומית
          <input type="file" id="sync-dir-input" webkitdirectory multiple hidden />
        </label>
        <button type="button" id="btn-save-browser-baseline" class="btn btn-primary btn-sm" hidden>💾 שמור / עדכן קו בסיס מקומי בדפדפן</button>
        <button type="button" id="btn-clear-browser-baseline" class="btn btn-ghost btn-sm" ${browserBaseline ? '' : 'hidden'}>איפוס קו בסיס מקומי</button>
        <span id="sync-diff-status" style="font-size:0.85rem;color:var(--ink-muted);" role="status" aria-live="polite"></span>
      </div>
      <div id="sync-diff-results" style="margin-block-start:0.65rem;"></div>
    </section>

    <section style="margin-block-end:1rem;">
      <h3 style="margin:0 0 0.4rem;font-size:1rem;">2. פקודה מוכנה לסריקה מקומית (CLI / סוכן)</h3>
      <p style="margin:0 0 0.45rem;font-size:0.85rem;color:var(--ink-secondary);">
        בטרמינל מקומי (בדיקת SHA-256 מלאה כברירת מחדל, עם מניפסט פרטי שאינו עולה לענף הציבורי):
        <code class="ltr-inline">python3 sync_scan_template.py --local &lt;courses_dir&gt; --state &lt;private_manifest.json&gt;</code>
      </p>
      <textarea id="sync-prompt-ta" class="prompt-preview" style="min-block-size:9.5rem;" readonly>${escapeHtml(defaultPrompt)}</textarea>
      <div style="display:flex;flex-wrap:wrap;gap:0.5rem;align-items:center;margin-block-start:0.5rem;">
        <button type="button" id="btn-copy-sync-prompt" class="btn btn-primary btn-sm">העתק פקודת סריקה לסוכן</button>
        <span id="sync-copy-msg" class="copy-status" role="status" aria-live="polite"></span>
      </div>
    </section>
  `;

  const dirInput = container.querySelector('#sync-dir-input');
  const fastPrefilterCb = container.querySelector('#sync-fast-prefilter');
  const baselineLabel = container.querySelector('#sync-baseline-label');
  const saveBaselineBtn = container.querySelector('#btn-save-browser-baseline');
  const clearBaselineBtn = container.querySelector('#btn-clear-browser-baseline');
  const diffStatus = container.querySelector('#sync-diff-status');
  const diffResults = container.querySelector('#sync-diff-results');
  const promptTa = container.querySelector('#sync-prompt-ta');

  saveBaselineBtn.addEventListener('click', () => {
    if (!lastSnapshot) return;
    const savedObj = {
      savedAt: new Date().toISOString(),
      hashAlgorithm: 'sha256',
      files: lastSnapshot
    };
    saveBrowserBaseline(savedObj);
    browserBaseline = savedObj;
    activeBaseline = resolveBaseline(syncState, browserBaseline);
    baselineLabel.textContent = formatBaselineLabel(activeBaseline);
    saveBaselineBtn.hidden = true;
    clearBaselineBtn.hidden = false;
    diffStatus.textContent = `✓ קו הבסיס המקומי בדפדפן נשמר במפורש (${savedObj.files.length} קבצים עם SHA-256; האתר לא פורסם מחדש ונתוני הלימוד לא אופסו).`;
    promptTa.value = buildIncrementalPrompt(activeBaseline, []);
  });

  clearBaselineBtn.addEventListener('click', () => {
    clearBrowserBaseline();
    browserBaseline = null;
    activeBaseline = resolveBaseline(syncState, null);
    baselineLabel.textContent = formatBaselineLabel(activeBaseline);
    clearBaselineBtn.hidden = true;
    saveBaselineBtn.hidden = true;
    lastSnapshot = null;
    diffResults.innerHTML = '';
    diffStatus.textContent = 'קו הבסיס המקומי בדפדפן נוקה (נתוני הלימוד וההתקדמות נשמרו ללא שינוי).';
    promptTa.value = buildIncrementalPrompt(activeBaseline, []);
  });

  dirInput.addEventListener('change', async () => {
    const files = Array.from(dirInput.files || []);
    if (files.length === 0) return;

    const useFastPrefilter = Boolean(fastPrefilterCb && fastPrefilterCb.checked);
    diffStatus.textContent = useFastPrefilter
      ? `מבצע בדיקה ראשונית מהירה (${files.length} קבצים)...`
      : `מבצע בדיקת SHA-256 מלאה לכל ${files.length} הקבצים...`;
    diffResults.innerHTML = '';
    saveBaselineBtn.hidden = true;

    const eligible = [];
    let skippedExcluded = 0;

    for (const f of files) {
      const rel = f.webkitRelativePath || f.name;
      if (rel.includes('/.') || rel.startsWith('.')) continue;
      if (isExcludedPath(rel)) {
        skippedExcluded += 1;
        continue;
      }
      const parts = rel.split('/');
      const key = parts.length >= 2 ? parts.slice(1).join('/') : rel;
      const mtimeSec = Math.floor((f.lastModified || 0) / 1000);
      eligible.push({ file: f, key, size: f.size, mtime: mtimeSec });
    }

    const cryptoAvailable = Boolean(window.crypto && window.crypto.subtle);

    // Case A: No prior baseline -> NEVER report all files as new, NEVER auto-save baseline!
    if (!activeBaseline) {
      const snapshot = [];
      for (const item of eligible) {
        const sha256 = cryptoAvailable ? await computeSha256Hex(item.file) : null;
        snapshot.push({ key: item.key, size: item.size, mtime: item.mtime, sha256 });
      }
      lastSnapshot = snapshot;
      saveBaselineBtn.hidden = false;
      diffStatus.textContent = `טרם נקבע קו בסיס · נסרקו ${snapshot.length} קבצים מתאימים (${skippedExcluded} מוחרגים/פרטיים דולגו).`;
      diffResults.innerHTML = `
        <div style="padding:0.75rem;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--bg-elevated);font-size:0.86rem;">
          <p style="margin:0 0 0.4rem;"><strong>טרם נקבע קו בסיס קודם:</strong> נמצאו ${snapshot.length} קבצים מתאימים (${cryptoAvailable ? 'חושבו טביעות SHA-256 מלאות' : 'נדרש HTTPS או localhost לחישוב SHA-256'}). הקבצים <strong>לא</strong> מדווחים כחדשים וקו הבסיס <strong>טרם נשמר</strong>.</p>
          <p style="margin:0;color:var(--ink-secondary);">לחצו במפורש על <strong>💾 שמור / עדכן קו בסיס מקומי בדפדפן</strong> כדי לקבוע תמונת מצב זו כקו בסיס (פעולה מקומית בלבד; אינה משנה שיעורים ואינה מפרסמת את האתר).</p>
        </div>
      `;
      promptTa.value = buildIncrementalPrompt(null, []);
      return;
    }

    // Case B: Prior baseline exists -> Full SHA-256 by default (optional preliminary fast prefilter only if explicitly checked)
    const oldByKey = new Map();
    for (const prev of activeBaseline.files) oldByKey.set(prev.key, prev);

    const currentSnapshot = [];
    for (const item of eligible) {
      const prev = oldByKey.get(item.key);
      const canFastSkip = Boolean(
        useFastPrefilter &&
        prev &&
        prev.sha256 &&
        prev.size === item.size &&
        Math.abs((prev.mtime || 0) - item.mtime) <= 2
      );
      const sha256 = canFastSkip
        ? prev.sha256
        : (cryptoAvailable ? await computeSha256Hex(item.file) : null);
      currentSnapshot.push({ key: item.key, size: item.size, mtime: item.mtime, sha256 });
    }

    lastSnapshot = currentSnapshot;
    saveBaselineBtn.hidden = false;

    const res = classifyFileChanges(activeBaseline.files, currentSnapshot);
    const contentDeltaCount = res.added.length + res.modified.length;

    diffStatus.textContent =
      `נסרקו ${eligible.length} קבצים מתאימים (${skippedExcluded} מוחרגים דולגו) · ` +
      `עריכת תוכן: ${res.modified.length} · חדש: ${res.added.length} · כפול: ${res.duplicate.length} · ` +
      `שינוי שם אמיתי: ${res.renamed.length} · חותמת זמן בלבד: ${res.mtimeOnly.length} · הוסרו: ${res.removed.length}.`;

    const deltaList = [
      ...res.added.map((x) => `[קובץ חדש] ${x.key}`),
      ...res.modified.map((x) => `[עריכת תוכן — SHA-256] ${x.key}`)
    ];

    let html = '';
    if (useFastPrefilter) {
      html += '<p style="margin:0 0 0.5rem;font-size:0.83rem;color:var(--amber-ink);">⚠ בוצעה בדיקה ראשונית מהירה (עלולה להחמיץ עריכת תוכן כשהגודל וחותמת הזמן נשארים זהים). לאימות מלא בטלו את הסימון והריצו שוב.</p>';
    }

    if (contentDeltaCount === 0 && res.removed.length === 0) {
      html += '<p style="margin:0 0 0.5rem;color:var(--ok-ink);font-weight:600;">✓ לא זוהו עריכות תוכן, קבצים חדשים או הסרות מול קו הבסיס.</p>';
    } else if (contentDeltaCount > 0) {
      html += `
        <div style="margin-block-end:0.65rem;">
          <p style="margin:0 0 0.35rem;font-weight:700;font-size:0.88rem;">שינויי תוכן ממשיים (מועמדים לבדיקה, עריכה, בדיקות מוכנות ובנייה/פרסום):</p>
          <ul style="margin:0;padding-inline-start:1.2rem;font-size:0.85rem;max-block-size:9rem;overflow:auto;">
            ${deltaList.slice(0, 60).map((d) => `<li>${formatRtlSafeHtml(d)}</li>`).join('')}
            ${deltaList.length > 60 ? `<li>…ועוד ${deltaList.length - 60} קבצים</li>` : ''}
          </ul>
        </div>
      `;
    }

    if (res.removed.length > 0) {
      html += `
        <div style="padding:0.6rem 0.75rem;border:1px solid var(--amber);border-radius:var(--radius-sm);background:var(--bg-warn-soft);font-size:0.84rem;color:var(--amber-ink);margin-block-end:0.55rem;">
          <strong>קבצים שהוסרו מקו הבסיס (${res.removed.length}) — מדווח בנפרד ואינו מוחק שיעורים אוטומטית:</strong>
          <ul style="margin:0.35rem 0 0;padding-inline-start:1.2rem;max-block-size:7rem;overflow:auto;">
            ${res.removed.slice(0, 30).map((r) => `<li>[הוסר] ${formatRtlSafeHtml(r.key)}</li>`).join('')}
            ${res.removed.length > 30 ? `<li>…ועוד ${res.removed.length - 30} קבצים</li>` : ''}
          </ul>
        </div>
      `;
    }

    const nonContentCount = res.duplicate.length + res.renamed.length + res.mtimeOnly.length;
    if (nonContentCount > 0) {
      html += `
        <div style="padding:0.6rem 0.75rem;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--bg-elevated);font-size:0.84rem;color:var(--ink-secondary);margin-block-end:0.5rem;">
          <strong>שינויי מטא-דאטה / כפילויות (SHA-256 זהה — אין צורך לחדש שיעור):</strong>
          <ul style="margin:0.35rem 0 0;padding-inline-start:1.2rem;max-block-size:7rem;overflow:auto;">
            ${res.renamed.slice(0, 20).map((r) => `<li>[שינוי שם אמיתי — הנתיב הישן הוסר] ${formatRtlSafeHtml(r.oldKey)} ← ${formatRtlSafeHtml(r.key)}</li>`).join('')}
            ${res.duplicate.slice(0, 20).map((d) => `<li>[עותק כפול — תוכן זהה לנתיב קיים] ${formatRtlSafeHtml(d.key)}</li>`).join('')}
            ${res.mtimeOnly.slice(0, 20).map((m) => `<li>[חותמת זמן בלבד] ${formatRtlSafeHtml(m.key)}</li>`).join('')}
          </ul>
        </div>
      `;
    }

    html += '<p style="margin:0;font-size:0.82rem;color:var(--ink-muted);">הערה: סריקה זו מקומית לדפדפן בלבד, אינה מעדכנת את קו הבסיס אוטומטית, אינה משנה/מוחקת שיעורים ואינה מפרסמת את האתר.</p>';
    diffResults.innerHTML = html;
    promptTa.value = buildIncrementalPrompt(activeBaseline, deltaList);
  });

  container.querySelector('#btn-copy-sync-prompt').addEventListener('click', async () => {
    const msg = container.querySelector('#sync-copy-msg');
    try {
      await navigator.clipboard.writeText(promptTa.value);
      msg.textContent = '✓ הועתק ללוח!';
    } catch {
      promptTa.select();
      document.execCommand('copy');
      msg.textContent = '✓ הועתק ללוח!';
    }
    setTimeout(() => { msg.textContent = ''; }, 3000);
  });
}

function buildIncrementalPrompt(activeBaseline, deltaList) {
  const ts = (activeBaseline && activeBaseline.timestamp) || 'טרם נקבע קו בסיס';
  const lines = [
    `בצע בדיקת סנכרון עם SHA-256 מלא כברירת מחדל מול המניפסט הפרטי המקומי (קו בסיס: ${ts}).`,
    `השתמש ב-sync_scan_template.py (ללא --fast-prefilter לאימות תכולה מלא):`,
    `1. אם אין קו בסיס קודם — הצג "טרם נקבע קו בסיס" ושמור קו בסיס רק בהפעלה מפורשת (--update).`,
    `2. הבדל בין עריכת תוכן, חותמת זמן בלבד, קובץ חדש, עותק כפול, שינוי שם אמיתי (רק כשהנתיב הישן הוסר) והסרה.`,
    `3. אל תמחק ואל תשנה שיעורים אוטומטית; העבר חומר חדש לבדיקת מוכנות לפני סימון כמוכן, ולעולם אל תעלה את data/sync-state.json לענף הציבורי.`
  ];
  if (deltaList && deltaList.length > 0) {
    lines.push('', 'שינויי תוכן שזוהו בבדיקה המקומית בדפדפן:');
    deltaList.slice(0, 25).forEach((d) => lines.push(`- ${d}`));
  }
  return lines.join('\n');
}

export async function renderManageDialogBody(container, catalog, currentLessonContext, onDataChanged) {
  const bundles = loadCustomBundles();
  const customLessonEntries = Object.entries(bundles.lessons || {});
  const customCourseEntries = Object.entries(bundles.courses || {});
  const activeCourseIds = new Set((catalog && catalog.courses ? catalog.courses : []).map((c) => c.id));

  const lessonTemplate = {
    courseId: '51102',
    courseName: 'שם הקורס',
    lessonId: 'lesson-custom-1',
    lessonNumber: 99,
    title: 'שיעור מותאם אישית: כותרת לדוגמה',
    subtitle: 'תיאור קצר של הנושא',
    officialSources: [{ file: 'my_lecture.pdf', role: 'מקור רשמי', coverage: 'שקופיות 1–20' }],
    excludedAndGaps: [],
    learningObjectives: ['מטרת למידה ראשונה'],
    formulaReference: [],
    units: [
      {
        id: 'u1',
        number: 1,
        title: 'יחידה 1: מושג יסוד',
        englishTitle: 'Core Concept',
        summary: 'תקציר היחידה',
        provenance: { course: 'שם הקורס', lesson: 'שיעור מותאם', officialFile: 'my_lecture.pdf', slides: 'שקופיות 1–10', gaps: [] },
        explanationBlocks: [{ heading: 'הסבר מרכזי', body: 'כתבו כאן הסבר ברור בעברית פשוטה.' }],
        pitfallBox: { title: 'שימו לב', text: 'נקודה שחשוב לא להתבלבל בה.' },
        questions: [
          {
            id: 'custom_u1_q1',
            type: 'single_choice',
            difficultyTag: 'הבנה',
            prompt: 'שאלת תרגול חדשה לדוגמה:',
            options: [
              { id: 'a', label: 'תשובה נכונה' },
              { id: 'b', label: 'מסיח לדוגמה' }
            ],
            correctOptionId: 'a',
            correctFeedback: 'כל הכבוד — הסבר למה זה נכון.',
            wrongFeedback: 'לא מדויק — הסבר מה לתקן.',
            remediation: { explanation: 'הסבר נוסף במילים אחרות.', example: 'דוגמה חלופית חדשה.' }
          }
        ]
      }
    ],
    reinforcementQuestions: []
  };

  const adaptPrompt = [
    'יש בידיי את אפליקציית הלימוד הסטטית "גיא אפליקצית למידה" (מבוססת HTML/CSS/JS ו-JSON ב-RTL מלא).',
    'אנא התאם את האתר לקורסים ולחומרי הלימוד שלי (שאצרף כאן / בתיקייה המקומית או בדרייב):',
    '1. שמור על המבנה הקיים: data/catalog.json ו-data/courses/<courseId>/{index.json, lessons/lesson-XX.json} עם טעינה עצלה לפי שיעור.',
    '2. בנה לכל שיעור הסבר מדורג בעברית פשוטה + שאלות מקוריות (בחירה, התאמה/סידור עם תמיכה במקלדת, חישובים עם יחידות וטווח שגיאה, תשובה פתוחה עם מחוון, השלמת פסקה cloze_paragraph, וזיהוי טעות בפסקה spot_error כולל פסקאות תקינות) + משוב מיידי + דוגמה חלופית בטעות.',
    '3. אל תעתיק שאלות, פתרונות מטלות או קטעים מילוליים מהמקור, ואל תכלול מספרי ת״ז (8–9 ספרות), מיילים אישיים, ציונים או מזהי דרייב פרטיים.',
    '4. ציין לצד כל יחידה את שם קובץ המקור והשקופיות וסמן פערי חומר בשקיפות. התחל בפיילוט של קורס אחד ושיעור אחד לפני הרחבה לשאר הקורסים.'
  ].join('\n');

  container.innerHTML = `
    <section style="margin-block-end:1.1rem;padding:0.9rem;border:1px solid var(--border);border-radius:var(--radius-md);background:var(--bg-subtle);">
      <h3 style="margin:0 0 0.45rem;font-size:1rem;">💾 הורדת קובץ האתר להרצה מקומית (ZIP)</h3>
      <p style="margin:0 0 0.55rem;font-size:0.86rem;color:var(--ink-secondary);">
        רוצים להריץ את האתר אופליין על המחשב או לערוך/להוסיף קורסים משלכם בחופשיות? הורידו את הגרסה העדכנית ביותר כקובץ <code class="ltr-inline">ZIP</code>:
      </p>
      <div style="display:flex;flex-wrap:wrap;gap:0.5rem;margin-block-end:0.6rem;">
        <a href="https://github.com/guyshvimer4-gif/study-app/archive/refs/heads/main.zip" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm">⬇ הורדת האתר כקובץ ZIP להרצה מקומית</a>
        <a href="https://github.com/guyshvimer4-gif/study-app" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">🔗 פתיחה ב־GitHub ל־Fork</a>
      </div>
      <ol style="margin:0;padding-inline-start:1.25rem;font-size:0.83rem;color:var(--ink-secondary);">
        <li>חלצו את קובץ ה־<code class="ltr-inline">ZIP</code> לתיקייה במחשב.</li>
        <li><strong>ב־Windows:</strong> לחיצה כפולה על <code class="ltr-inline">run_local.bat</code>.</li>
        <li><strong>ב־Mac:</strong> לחיצה כפולה על <code class="ltr-inline">run_local.command</code> (או <code class="ltr-inline">./run_local.sh</code> בטרמינל) — ופתחו <code class="ltr-inline">http://localhost:8765</code>.</li>
      </ol>
    </section>

    <section style="margin-block-end:1.1rem;">
      <h3 style="margin:0 0 0.45rem;font-size:1rem;">ייבוא וייצוא שיעורים וקורסים (JSON) — הכנה לבדיקה מקומית בלבד</h3>
      <div style="margin:0 0 0.65rem;padding:0.7rem 0.85rem;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--bg-subtle);font-size:0.84rem;color:var(--ink-secondary);">
        <ul style="margin:0;padding-inline-start:1.2rem;">
          <li><strong>ייבוא מקומי = ממתין לבדיקה בלבד:</strong> ייבוא JSON מכין את החומר לבדיקה מקומית בדפדפן (<code class="ltr-inline">localStorage</code>) — הוא <strong>אינו מסמן אותו כמוכן ואינו מפרסם את האתר</strong>. רק בנייה, מעבר כל בדיקות המוכנות ופרסום מחליפים את נתוני ברירת המחדל לכולם.</li>
          <li><strong>שער בדיקת מוכנות אוטומטי:</strong> כל שיעור מיובא נבדק אוטומטית מול סכמה, פרטיות, תצוגה מתמטית/RTL, פרטי מקור וכיסוי שאלות ליבה וחיזוק בכל יחידה.</li>
          <li><strong>השוואה בטוחה ללא איפוס התקדמות:</strong> ייבוא עם מזהה קיים גובר בדפדפן זה בלבד; השוו מול חלון פרטי נקי (Incognito) בלי לאפס נתוני לימוד. הסרת הטיוטה מחזירה את ברירת המחדל ושומרת על ההתקדמות.</li>
        </ul>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:0.5rem;">
        <button type="button" id="btn-dl-template" class="btn btn-secondary btn-sm">⬇ הורדת תבנית שיעור ריקה (JSON)</button>
        ${currentLessonContext ? '<button type="button" id="btn-dl-current-lesson" class="btn btn-secondary btn-sm">⬇ ייצוא השיעור הפעיל (JSON)</button>' : ''}
        <label class="btn btn-primary btn-sm" style="cursor:pointer;">
          ⬆ ייבוא שיעור או קורס לבדיקה מקומית (JSON)
          <input type="file" id="import-json-input" accept=".json,application/json" hidden />
        </label>
      </div>
      <div id="import-status" style="margin-block-start:0.6rem;font-size:0.88rem;" role="status" aria-live="polite"></div>
    </section>

    <section style="margin-block-end:1.1rem;padding:0.9rem;border:1px solid var(--border);border-radius:var(--radius-md);background:var(--bg-subtle);">
      <h3 style="margin:0 0 0.4rem;font-size:1rem;">🤖 פרומפט לסוכן AI להתאמת האתר לקורסים שלכם</h3>
      <p style="margin:0 0 0.5rem;font-size:0.84rem;color:var(--ink-secondary);">
        העתיקו והדביקו לסוכן AI (Antigravity / Cursor / Claude / ChatGPT) יחד עם קובץ ה־ZIP וחומרי הקורסים שלכם:
      </p>
      <textarea id="adapt-prompt-ta" class="prompt-preview" style="min-block-size:9.5rem;" readonly>${escapeHtml(adaptPrompt)}</textarea>
      <div style="display:flex;flex-wrap:wrap;gap:0.5rem;align-items:center;margin-block-start:0.5rem;">
        <button type="button" id="btn-copy-adapt-prompt" class="btn btn-primary btn-sm">העתק פרומפט התאמה לסוכן</button>
        <span id="adapt-copy-msg" class="copy-status" role="status" aria-live="polite"></span>
      </div>
    </section>

    <section>
      <h3 style="margin:0 0 0.45rem;font-size:1rem;">טיוטות וחומרים שמיובאים לבדיקה בדפדפן זה</h3>
      ${customCourseEntries.length === 0 && customLessonEntries.length === 0
        ? '<p style="margin:0;font-size:0.86rem;color:var(--ink-muted);">אין כרגע טיוטות שיעורים או קורסים מיובאים בדפדפן זה.</p>'
        : `
          <ul style="margin:0;padding-inline-start:1.2rem;font-size:0.88rem;">
            ${customCourseEntries.map(([cid, c]) => `
              <li style="margin-block-end:0.35rem;">
                קורס (ממתין לבדיקה): <strong>${escapeHtml(c.name)} (${escapeHtml(cid)})</strong>${activeCourseIds.has(cid) ? ' <span class="badge badge-warn">גובר מקומית</span>' : ''}
                <button type="button" class="btn btn-ghost btn-sm" data-del-course="${escapeHtml(cid)}">הסר טיוטה (שמור התקדמות)</button>
              </li>
            `).join('')}
            ${customLessonEntries.map(([k, l]) => {
              const rep = l.__readiness || evaluateLessonReadiness(l);
              const badgeTxt = rep.passed
                ? 'ממתין לבדיקה (עבר שער בדיקות טיוטה — טרם פורסם)'
                : `ממתין לבדיקה (${rep.checks.filter((c) => !c.passed).length} בדיקות ממתינות להשלמה)`;
              return `
                <li style="margin-block-end:0.45rem;">
                  טיוטת שיעור: <strong>${escapeHtml(l.title)}</strong> (קורס <span class="ltr-inline">${escapeHtml(l.courseId)}</span>, מזהה <span class="ltr-inline">${escapeHtml(l.lessonId)}</span>)
                  <span class="badge badge-warn">${escapeHtml(badgeTxt)}</span>
                  <a href="#/course/${encodeURIComponent(l.courseId)}/lesson/${encodeURIComponent(l.lessonId)}" class="btn btn-secondary btn-sm">פתח לבדיקה</a>
                  <button type="button" class="btn btn-ghost btn-sm" data-del-lesson="${escapeHtml(k)}">הסר טיוטה (שמור התקדמות)</button>
                </li>
              `;
            }).join('')}
          </ul>
        `}
    </section>
  `;

  container.querySelector('#btn-dl-template').addEventListener('click', () => {
    downloadJsonFile('lesson-template.json', lessonTemplate);
  });

  const adaptBtn = container.querySelector('#btn-copy-adapt-prompt');
  if (adaptBtn) {
    adaptBtn.addEventListener('click', async () => {
      const ta = container.querySelector('#adapt-prompt-ta');
      const msg = container.querySelector('#adapt-copy-msg');
      try {
        await navigator.clipboard.writeText(ta.value);
        msg.textContent = '✓ הפרומפט הועתק ללוח!';
      } catch {
        ta.select();
        document.execCommand('copy');
        msg.textContent = '✓ הפרומפט הועתק ללוח!';
      }
      setTimeout(() => { msg.textContent = ''; }, 3000);
    });
  }

  const curBtn = container.querySelector('#btn-dl-current-lesson');
  if (curBtn && currentLessonContext) {
    curBtn.addEventListener('click', () => {
      const { courseId, lessonId, lessonData } = currentLessonContext;
      downloadJsonFile(`${courseId}-${lessonId}.json`, lessonData);
    });
  }

  const impInput = container.querySelector('#import-json-input');
  const impStatus = container.querySelector('#import-status');
  impInput.addEventListener('change', async () => {
    const file = impInput.files && impInput.files[0];
    if (!file) return;
    try {
      const raw = await file.text();
      if (ID_RE.test(raw)) {
        impStatus.innerHTML = '<span style="color:var(--err-ink);">✗ הקובץ נדחה בבדיקת פרטיות: זוהה רצף של 8–9 ספרות (חשד למספר ת״ז).</span>';
        return;
      }
      const obj = JSON.parse(raw);
      if (obj.courseId && !SAFE_ID_RE.test(String(obj.courseId))) {
        impStatus.innerHTML = '<span style="color:var(--err-ink);">✗ מזהה קורס (courseId) לא תקין. מותרות אותיות באנגלית, ספרות, מקף או קו תחתון בלבד.</span>';
        return;
      }
      if (obj.lessonId && !SAFE_ID_RE.test(String(obj.lessonId))) {
        impStatus.innerHTML = '<span style="color:var(--err-ink);">✗ מזהה שיעור (lessonId) לא תקין. מותרות אותיות באנגלית, ספרות, מקף או קו תחתון בלבד.</span>';
        return;
      }
      if (obj.lessonId && obj.courseId && Array.isArray(obj.units)) {
        const report = evaluateLessonReadiness(obj);
        if (report.checks.find((c) => c.id === 'privacy' && !c.passed)) {
          impStatus.innerHTML = `<span style="color:var(--err-ink);">✗ הקובץ נדחה בשער הפרטיות: ${escapeHtml(report.checks.find((c) => c.id === 'privacy').details.join(' · '))}</span>`;
          return;
        }
        obj.__reviewStatus = 'pending_review';
        obj.__readiness = report;
        upsertCustomLesson(obj);
        const checksHtml = report.checks.map((c) =>
          `<li>${c.passed ? '✓' : '✗'} <strong>${escapeHtml(c.label)}</strong>${c.details.length ? `: ${escapeHtml(c.details.slice(0, 3).join(' · '))}` : ''}</li>`
        ).join('');
        impStatus.innerHTML = `
          <div style="padding:0.65rem;border:1px solid var(--border);border-radius:var(--radius-sm);background:var(--bg-subtle);">
            <p style="margin:0 0 0.4rem;color:${report.passed ? 'var(--ok-ink)' : 'var(--amber-ink)'};font-weight:700;">
              ${report.passed
                ? `✓ הטיוטה "${escapeHtml(obj.title || obj.lessonId)}" נטענה לבדיקה מקומית (סטטוס: ממתין לבדיקה — לא מסומנת כמוכנה ולא מפורסמת; נתוני הלימוד נשמרו).`
                : `⚠ הטיוטה "${escapeHtml(obj.title || obj.lessonId)}" נטענה בהמתנה עם פערים בשער המוכנות (לא תסומן כמוכנה עד להשלמתם; נתוני הלימוד נשמרו).`}
            </p>
            <ul style="margin:0;padding-inline-start:1.2rem;font-size:0.83rem;">${checksHtml}</ul>
          </div>
        `;
        if (onDataChanged) onDataChanged();
      } else if (obj.courseId && Array.isArray(obj.lessons)) {
        obj.__reviewStatus = 'pending_review';
        upsertCustomCourse(obj);
        impStatus.innerHTML = `<span style="color:var(--ok-ink);">✓ טיוטת אינדקס הקורס "${escapeHtml(obj.name || obj.courseId)}" נטענה לבדיקה מקומית בלבד (ממתין לבדיקה — אינה מפורסמת ונתוני הלימוד לא אופסו).</span>`;
        if (onDataChanged) onDataChanged();
      } else {
        impStatus.innerHTML = '<span style="color:var(--err-ink);">✗ מבנה JSON לא מזוהה. יש לייבא קובץ שיעור (עם courseId, lessonId, units) או קובץ אינדקס קורס.</span>';
      }
    } catch (e) {
      impStatus.innerHTML = `<span style="color:var(--err-ink);">✗ שגיאה בקריאת JSON: ${escapeHtml(e.message)}</span>`;
    }
  });

  container.querySelectorAll('[data-del-lesson]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [cid, lid] = btn.dataset.delLesson.split(':');
      deleteCustomLesson(cid, lid);
      if (onDataChanged) onDataChanged();
      renderManageDialogBody(container, catalog, currentLessonContext, onDataChanged);
    });
  });

  container.querySelectorAll('[data-del-course]').forEach((btn) => {
    btn.addEventListener('click', () => {
      deleteCustomCourse(btn.dataset.delCourse);
      if (onDataChanged) onDataChanged();
      renderManageDialogBody(container, catalog, currentLessonContext, onDataChanged);
    });
  });
}
