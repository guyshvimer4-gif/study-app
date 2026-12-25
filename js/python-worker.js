// Isolated Pyodide Web Worker for 6141 Python OOP exercises.
// Security model:
// 1. Runs in an isolated Web Worker with hard timeout enforced by the main thread.
// 2. After Pyodide loads, browser network APIs (fetch, XMLHttpRequest, WebSocket, EventSource) are disabled.
// 3. Python builtins disable open() (except explicit in-memory virtualFiles StringIO) and block OS/network/JS modules.

let pyodide = null;
let loadError = null;
let netLocked = false;

const PYODIDE_INDEX = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/';

async function ensurePyodide() {
  if (pyodide) return pyodide;
  if (loadError) throw loadError;
  try {
    self.postMessage({ type: 'status', text: 'טוען סביבת פייתון מבודדת (WebAssembly)…' });
    importScripts(`${PYODIDE_INDEX}pyodide.js`);
    pyodide = await self.loadPyodide({ indexURL: PYODIDE_INDEX });

    // Lock down browser network globals after Pyodide initialization
    if (!netLocked) {
      netLocked = true;
      const blockedNet = () => { throw new Error('גישה לרשת חסומה בסביבת התרגול המבודדת.'); };
      try { self.fetch = blockedNet; } catch {}
      try { self.XMLHttpRequest = function () { blockedNet(); }; } catch {}
      try { self.WebSocket = function () { blockedNet(); }; } catch {}
      try { self.EventSource = function () { blockedNet(); }; } catch {}
    }

    // Install Python-level sandbox runner helper
    pyodide.runPython(`
import builtins, io, json, contextlib

_ORIG_IMPORT = builtins.__import__
_BLOCKED_MODULES = {
    'os', 'sys', 'subprocess', 'socket', 'urllib', 'http', 'ftplib', 'smtplib',
    'pathlib', 'shutil', 'tempfile', 'glob', 'ctypes', 'importlib', 'pickle',
    'multiprocessing', 'threading', 'webbrowser', 'js', 'pyodide', 'pyodide_js',
    'micropip', 'ssl', 'asyncio', 'inspect', 'gc', 'signal'
}

def _safe_import(name, globals=None, locals=None, fromlist=(), level=0):
    root = str(name).split('.')[0]
    if root in _BLOCKED_MODULES:
        raise PermissionError(f"ייבוא המודול '{root}' חסום בסביבת הבדיקה המבודדת.")
    return _ORIG_IMPORT(name, globals, locals, fromlist, level)

class _VirtualFile(io.StringIO):
    def __init__(self, name, mode, store):
        self._vname = name
        self._vmode = str(mode)
        self._vstore = store
        self._can_read = ('r' in self._vmode) or ('+' in self._vmode)
        self._can_write = any(ch in self._vmode for ch in ('w', 'a', 'x', '+'))
        self._is_append = 'a' in self._vmode
        init = store.get(name, '') if ('r' in self._vmode or 'a' in self._vmode) else ''
        super().__init__(init)
        if self._is_append:
            self.seek(0, io.SEEK_END)
        elif 'w' in self._vmode or 'x' in self._vmode:
            self._sync()
    def _sync(self):
        if self._can_write:
            self._vstore[self._vname] = self.getvalue()
    def read(self, size=-1):
        if not self._can_read:
            raise io.UnsupportedOperation("not readable")
        return super().read(size)
    def readline(self, size=-1):
        if not self._can_read:
            raise io.UnsupportedOperation("not readable")
        return super().readline(size)
    def readlines(self, hint=-1):
        if not self._can_read:
            raise io.UnsupportedOperation("not readable")
        return super().readlines(hint)
    def __next__(self):
        if not self._can_read:
            raise io.UnsupportedOperation("not readable")
        return super().__next__()
    def write(self, s):
        if not self._can_write:
            raise io.UnsupportedOperation("not writable")
        if self._is_append:
            self.seek(0, io.SEEK_END)
        n = super().write(s)
        self._sync()
        return n
    def writelines(self, lines):
        if not self._can_write:
            raise io.UnsupportedOperation("not writable")
        if self._is_append:
            self.seek(0, io.SEEK_END)
        super().writelines(lines)
        self._sync()
    def flush(self):
        super().flush()
        self._sync()
    def __enter__(self):
        return self
    def __exit__(self, exc_type, exc, tb):
        self.close()
    def close(self):
        if not self.closed:
            self._sync()
        super().close()

def _run_sandboxed(user_code, tests_json, vfiles_json):
    tests = json.loads(tests_json)
    vstore = json.loads(vfiles_json) if vfiles_json else {}

    def _safe_open(file, mode='r', *args, **kwargs):
        fname = str(file)
        m = str(mode)
        if not vstore:
            raise PermissionError("גישה לקבצים מקומיים חסומה בסביבת הבדיקה המבודדת.")
        if 'b' in m:
            raise PermissionError("מצב בינארי אינו נתמך בקבצים הווירטואליים של התרגיל.")
        if 'r' in m and fname not in vstore:
            raise FileNotFoundError(f"הקובץ הווירטואלי '{fname}' אינו קיים בסביבת התרגיל.")
        if 'x' in m and fname in vstore:
            raise FileExistsError(f"הקובץ הווירטואלי '{fname}' כבר קיים בסביבת התרגיל.")
        return _VirtualFile(fname, m, vstore)

    safe_builtins = {}
    allowed_names = [
        'abs', 'all', 'any', 'ascii', 'bin', 'bool', 'bytearray', 'bytes',
        'callable', 'chr', 'classmethod', 'complex', 'delattr', 'dict', 'divmod',
        'enumerate', 'filter', 'float', 'format', 'frozenset', 'getattr',
        'hasattr', 'hash', 'hex', 'id', 'int', 'isinstance', 'issubclass',
        'iter', 'len', 'list', 'map', 'max', 'min', 'next', 'object', 'oct',
        'ord', 'pow', 'print', 'property', 'range', 'repr', 'reversed', 'round',
        'set', 'setattr', 'slice', 'sorted', 'staticmethod', 'str', 'sum',
        'super', 'tuple', 'type', 'zip',
        'Exception', 'ValueError', 'TypeError', 'KeyError', 'IndexError',
        'ZeroDivisionError', 'StopIteration', 'RuntimeError', 'AssertionError',
        'FileNotFoundError', 'FileExistsError', 'PermissionError', 'NameError',
        'AttributeError', 'OSError',
        'True', 'False', 'None', '__build_class__'
    ]
    for k in allowed_names:
        if hasattr(builtins, k):
            safe_builtins[k] = getattr(builtins, k)
    safe_builtins['__import__'] = _safe_import
    safe_builtins['open'] = _safe_open

    env = {'__builtins__': safe_builtins, '__name__': '__main__'}
    stdout_buf = io.StringIO()
    try:
        with contextlib.redirect_stdout(stdout_buf):
            exec(compile(user_code, '<student_code>', 'exec'), env, env)
    except Exception as exc:
        return json.dumps({
            'ok': False,
            'compileError': f"{type(exc).__name__}: {exc}",
            'stdout': stdout_buf.getvalue()[:1500],
            'results': []
        }, ensure_ascii=False)

    results = []
    all_passed = True
    for t in tests:
        label = t.get('label', t.get('expr', ''))
        expr = t.get('expr', '')
        expected_str = str(t.get('expected', ''))
        case_out = io.StringIO()
        try:
            with contextlib.redirect_stdout(case_out):
                actual_val = eval(compile(expr, '<test>', 'eval'), env, env)
            expected_val = eval(compile(expected_str, '<expected>', 'eval'), {'__builtins__': safe_builtins}, {})
            passed = (actual_val == expected_val) and (type(actual_val) is type(expected_val) or (isinstance(actual_val, (int, float)) and isinstance(expected_val, (int, float)) and not isinstance(actual_val, bool) and not isinstance(expected_val, bool)))
            if not passed:
                all_passed = False
            results.append({
                'label': label,
                'expr': expr,
                'expected': repr(expected_val),
                'actual': repr(actual_val),
                'passed': bool(passed),
                'error': ''
            })
        except Exception as exc:
            all_passed = False
            results.append({
                'label': label,
                'expr': expr,
                'expected': expected_str,
                'actual': '',
                'passed': False,
                'error': f"{type(exc).__name__}: {exc}"
            })

    return json.dumps({
        'ok': True,
        'allPassed': all_passed,
        'stdout': stdout_buf.getvalue()[:1500],
        'results': results
    }, ensure_ascii=False)
`);
    return pyodide;
  } catch (err) {
    loadError = err;
    throw err;
  }
}

self.onmessage = async (event) => {
  const { id, code, testCases, virtualFiles } = event.data || {};
  try {
    const py = await ensurePyodide();
    py.globals.set('_USER_CODE', String(code || ''));
    py.globals.set('_TESTS_JSON', JSON.stringify(testCases || []));
    py.globals.set('_VFILES_JSON', JSON.stringify(virtualFiles || {}));
    const raw = py.runPython('_run_sandboxed(_USER_CODE, _TESTS_JSON, _VFILES_JSON)');
    const parsed = JSON.parse(raw);
    self.postMessage({ type: 'result', id, payload: parsed });
  } catch (err) {
    self.postMessage({
      type: 'offline_error',
      id,
      error: err && err.message ? err.message : 'לא ניתן לטעון את סביבת פייתון (אופליין או חסום).'
    });
  }
};
