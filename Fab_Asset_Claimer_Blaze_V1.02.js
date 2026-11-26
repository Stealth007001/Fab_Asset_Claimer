/* =========================================================================
 * Fab Asset Claimer BLAZE  V1.02
 * Creator : Shailesh R. Narnaware
 * Purpose : The FAST edition of Fab Asset Claimer. Claims several free assets
 *           at once with no fixed waiting time, and skips everything you
 *           already own. Same pages, same CSV report, same login check.
 * Speed   : Starts at full speed and slows itself down the moment Fab says
 *           "too many requests". It stops completely if Fab keeps pushing back.
 * Browsers: Chrome, Brave, Firefox (desktop). Paste into the DevTools Console
 *           while a supported Fab page is open and you are logged in to Fab.
 * Colors  : GREEN = all good | BLUE = information | YELLOW = small issue,
 *           the script keeps going | RED = serious problem, script stopped.
 * WARNING : Do NOT refresh, close or leave the page while the script runs.
 * RISK    : Much faster than the normal edition = much more likely to trigger
 *           Fab's limits. Use the normal edition for long unattended runs.
 * ========================================================================= */
(async () => {
  const VERSION = 'V1.02';

  // ---------------- SETTINGS (times in milliseconds) ----------------
  const PRESET = 'BLAZE';                      // 'FAST' (gentler) or 'BLAZE' (full speed)
  const PRESETS = {
    FAST: { CONCURRENCY: 2, MIN_GAP: 700 },    // up to 2 claims at once, 1 request per 0.7 s
    BLAZE: { CONCURRENCY: 3, MIN_GAP: 300 }    // up to 3 claims at once, 1 request per 0.3 s
  };
  const CFG = {
    ...PRESETS[PRESET],
    PAGE_DELAY: [200, 400],         // tiny pause between catalog pages
    MAX_PER_RUN: 1000,              // max claims per session
    START_DELAY: 5000,              // abort window after the preview check (0 = none)
    BACKOFF_START: 60000,           // first cool-down after "too many requests" (1 min)
    BACKOFF_MAX: 1800000,           // longest cool-down (30 min)
    MAX_429_EVENTS: 3,              // after this many pushbacks ... switch to PATIENT mode
    WINDOW_MS: 180000,              // ... within this time (3 min)
    MAX_PATIENT_EVENTS: 4,          // PATIENT mode: stop after this many pushbacks ...
    PATIENT_WINDOW_MS: 1800000,     // ... within this time (30 min)
    PATIENT_CLAIM_DELAY: [6000, 12000],  // PATIENT mode: pause between claims (like Normal)
    RAMP_UP_AFTER: 20000,           // speed up one step after this long without pushback
    START_GAP: 700,                 // soft start: begin with 1 claim at this request gap
    LONG_RETRY_AFTER_MS: 300000,    // Fab asks for a break this long (5 min) -> PATIENT mode
    MAX_CONSEC_FAILS: 8,            // stop after this many real failures in a row
    MAX_CONSEC_SKIPS: 40,           // stop after this many "not claimable" items in a row
    STATE_CHUNK: 6,                 // items per "already owned?" check request
    AUDIT_SAMPLE: 3,                // remembered items re-checked at the start (0 = off)
    RECHECK_ALL: false,             // true = ignore the memory, let Fab decide for every item
    RESUME_SAVED_POSITION: false,   // true = continue from the page position saved last time
    NET_RETRIES: 3,                 // tries again after a network problem (internet hiccup)
    REQUEST_TIMEOUT: 30000          // give up on a single request after this long (30 s)
  };
  // ------------------------------------------------------------------

  // ---------- colored Console messages ----------
  const PILL = 'padding:1px 6px;border-radius:3px;font-weight:bold;';
  const LOOK = {
    ok: [PILL + 'background:#16a34a;color:#fff', 'color:#16a34a;font-weight:bold'],
    info: [PILL + 'background:#2563eb;color:#fff', ''],
    warn: [PILL + 'background:#f5c518;color:#000', ''],
    err: [PILL + 'background:#dc2626;color:#fff', 'font-weight:bold']
  };
  function say(kind, tag, msg) {
    const [pill, text] = LOOK[kind];
    const args = ['%c %s %c %s', pill, tag, text, msg];
    if (kind === 'warn') console.warn(...args);
    else if (kind === 'err') console.error(...args);
    else console.log(...args);
  }

  // ---------- security helpers ----------
  const ORIGIN = 'https://www.fab.com';
  const UID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;     // item IDs are UUIDs
  const OFFER_RE = /^[A-Za-z0-9_-]{8,64}$/;
  const okUid = (u) => typeof u === 'string' && UID_RE.test(u);
  // strips control characters and "right-to-left override" tricks, limits the length
  const cleanText = (v, max = 200) => String(v === undefined || v === null ? '' : v)
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g, ' ')
    .trim().slice(0, max);
  const safeDecode = (t) => { try { return decodeURIComponent(t); } catch (e) { return t; } };
  // browser storage that can never crash the script (falls back to memory)
  const mem = new Map();
  const lsGet = (k) => {
    try { return localStorage.getItem(k); } catch (e) { return mem.has(k) ? mem.get(k) : null; }
  };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { mem.set(k, v); } };
  const lsDel = (k) => { try { localStorage.removeItem(k); } catch (e) { mem.delete(k); } };
  const validSession = (o) => !!o && typeof o === 'object' && typeof o.id === 'string' &&
    typeof o.start === 'string' && !Number.isNaN(new Date(o.start).getTime()) &&
    Array.isArray(o.rows) && o.rows.length <= 50000 &&
    o.rows.every((r) => r && typeof r === 'object' && typeof r.uid === 'string');
  function cleanParams(src) {                     // only plain, short search parameters
    const p = new URLSearchParams();
    for (const [k, v] of src) {
      if (/^[a-z][a-z0-9_]{0,31}$/i.test(k) && v.length <= 200 && !/[\u0000-\u001F]/.test(v)) {
        p.append(k, v);
      }
    }
    return p;
  }
  // every request must stay on https://www.fab.com/i/... (and may not hang forever)
  async function safeFetch(url, opts) {
    let u;
    try { u = new URL(url); }
    catch (e) { throw new Fatal('Blocked a request with an invalid address.'); }
    if (u.origin !== ORIGIN || !u.pathname.startsWith('/i/')) {
      throw new Fatal(`Blocked a request to an unexpected address (${u.origin}${u.pathname}).`);
    }
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), CFG.REQUEST_TIMEOUT) : null;
    try { return await fetch(u.href, ctl ? { ...opts, signal: ctl.signal } : opts); }
    finally { if (timer) clearTimeout(timer); }
  }
  // retries a request after an internet problem (timeouts, dropped connection)
  async function netFetch(url, opts) {
    for (let attempt = 0; ; attempt++) {
      try { return await safeFetch(url, opts); }
      catch (e) {
        if (e instanceof Fatal) throw e;
        const why = e && e.name === 'AbortError' ? 'request timed out' : cleanText(e && e.message, 60);
        if (attempt >= CFG.NET_RETRIES) {
          throw new Fatal(`Network problem: fab.com could not be reached after ${attempt + 1} ` +
            `tries (${why}). Check your internet connection (a big download running at the ` +
            'same time can cause this), then run the script again.');
        }
        const wait = [2000, 6000, 15000][attempt] || 15000;
        say('warn', 'NET', `Connection problem (${why}). Retrying in ${Math.round(wait / 1000)} s ` +
            `(${attempt + 1}/${CFG.NET_RETRIES})...`);
        await new Promise((r) => setTimeout(r, wait));
        if (window.stopClaim) throw new Fatal('Stopped by user');
      }
    }
  }
  // "Retry-After" from Fab, in milliseconds (seconds or a date), capped at 1 hour
  const retryAfterMs = (res) => {
    const h = res.headers.get('retry-after');
    if (!h) return 0;
    const n = Number(h);
    if (!Number.isNaN(n)) return Math.min(Math.max(n, 0), 3600) * 1000;
    const d = Date.parse(h);
    return Number.isNaN(d) ? 0 : Math.min(Math.max(d - Date.now(), 0), 3600000);
  };

  if (location.hostname !== 'www.fab.com') {
    say('err', 'STOP', 'Open a https://www.fab.com/... page (with www) first, then run the script.');
    return;
  }

  const BASE = 'https://www.fab.com/i/listings';
  const STATES_URL = 'https://www.fab.com/i/users/me/listings-states';
  const DONE_KEY = 'srn_fab_done_v8';       // shared with the normal edition
  const FAIL_KEY = 'srn_fab_failed_v8';
  const CURSOR_PREFIX = 'srn_fab_cursor_v102:';
  const SESSION_KEY = 'srn_fab_session_blaze1';
  const LOGIN_HELP = 'Fab did not accept your login. Fix: (1) log in at www.fab.com in THIS ' +
    'browser window, (2) click "Add to My Library" by hand on one free item and accept any ' +
    'terms window, (3) run the script again. If it repeats, wait a few hours first.';

  const load = (k) => {
    try {
      const a = JSON.parse(lsGet(k) || '[]');
      return new Set(Array.isArray(a) ? a.filter(okUid).slice(0, 200000) : []);
    } catch (e) { return new Set(); }
  };
  const save = (k, s) => lsSet(k, JSON.stringify([...s]));
  const done = load(DONE_KEY);        // items this script CLAIMED, or Fab confirmed as owned
  const failed = new Set();           // refused items: this session only, retried next run
  lsDel(FAIL_KEY);                    // older versions remembered refusals forever - forget them
  const ownedSeen = new Set();        // items Fab's data calls owned (not remembered between runs)
  let recheckAll = CFG.RECHECK_ALL;

  window.stopClaim = false;   // type  stopClaim = true  in the Console to stop

  const rand = ([a, b]) => a + Math.random() * (b - a);
  const mins = (ms) => (ms / 60000).toFixed(1);
  const secs = (ms) => Math.round(ms / 1000);
  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (x) => {
    const d = new Date(x);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
           `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  };
  const stamp = (x) => fmt(x).replace(' ', '_').replace(/:/g, '-');
  const clock = (ms) => `${Math.floor(ms / 60000)}:${pad(Math.floor((ms % 60000) / 1000))}`;
  const csrf = () => {
    const c = document.cookie.match(/(?:^|;\s*)fab_csrftoken=([^;]+)/);
    return c ? c[1] : '';
  };

  // Sleeps in 1-second slices so "stopClaim = true" reacts immediately
  async function sleep(ms) {
    const end = Date.now() + ms;
    while (Date.now() < end && !window.stopClaim) {
      await new Promise((r) => setTimeout(r, Math.min(1000, Math.max(1, end - Date.now()))));
    }
  }
  async function sleepShow(ms, textFor, kind = 'ok') {
    const end = Date.now() + ms;
    while (Date.now() < end && !window.stopClaim) {
      setBox(textFor(Math.max(0, end - Date.now())), kind);
      await new Promise((r) => setTimeout(r, Math.min(1000, Math.max(1, end - Date.now()))));
    }
  }

  class Fatal extends Error {}

  // ---------- which page are we on? ----------
  const pageParams = new URLSearchParams(location.search);
  const sellerM = location.pathname.match(/\/sellers\/([^/?#]+)/);
  const catM = location.pathname.match(/\/category\/([^/?#]+)/);
  const sellerName = sellerM ? safeDecode(sellerM[1].replace(/\+/g, ' ')) : null;
  const catSlug = catM ? safeDecode(catM[1]) : null;
  const scopeLabel = sellerName ? `seller "${sellerName}"`
                   : catSlug ? `category "${catSlug}"` : 'this page';

  // ---------- which browser? ----------
  async function detectBrowser() {
    const ua = navigator.userAgent;
    if (navigator.brave && typeof navigator.brave.isBrave === 'function') {
      try { if (await navigator.brave.isBrave()) return 'Brave'; } catch (e) { /* ignore */ }
    }
    if (/Firefox\//.test(ua)) return 'Firefox';
    if (/Edg\//.test(ua)) return 'Edge';
    if (/Chrome\//.test(ua)) return 'Chrome';
    return `Other (${ua.slice(0, 50)})`;
  }

  // ---------- CSV session report ----------
  const FORMULA_START = /^[=+\-@\t\r]/;     // spreadsheet formulas (CSV injection)
  const q = (v) => {
    let t = cleanText(v === undefined || v === null ? '' : v, 500);
    if (FORMULA_START.test(t)) t = `'${t}`;
    return `"${t.replace(/"/g, '""')}"`;
  };
  const line = (arr) => arr.map(q).join(',');

  function buildCsv(s) {
    const head = ['Session ID', 'Session Started', 'Date-Time', 'Browser', 'Page', 'Page Link',
                  'Item Title', 'Item ID', 'Item Link', 'Status', 'Note'];
    const out = [line(head)];
    for (const r of s.rows) {
      out.push(line([s.id, fmt(s.start), r.dt, s.browser, s.pageName, s.pageUrl,
                     r.title, r.uid, `https://www.fab.com/listings/${r.uid}`, r.status, r.note]));
    }
    const count = (st) => s.rows.filter((r) => r.status === st).length;
    out.push('');
    out.push(line(['SESSION SUMMARY']));
    out.push(line(['Tool', `Fab Asset Claimer Blaze ${VERSION}`]));
    out.push(line(['Session ID', s.id]));
    out.push(line(['Started', fmt(s.start)]));
    out.push(line(['Ended', s.endedAt ? fmt(s.endedAt) : '(interrupted)']));
    out.push(line(['Duration (minutes)',
                   s.endedAt ? mins(new Date(s.endedAt) - new Date(s.start)) : '']));
    out.push(line(['Time zone', Intl.DateTimeFormat().resolvedOptions().timeZone]));
    out.push(line(['Browser', s.browser]));
    out.push(line(['Page', s.pageName]));
    out.push(line(['Page link', s.pageUrl]));
    out.push(line(['Claimed this session', count('Claimed')]));
    out.push(line(['Already owned', count('Already owned')]));
    out.push(line(['Skipped (not claimable / probably owned)', count('Skipped')]));
    out.push(line(['Failed', count('Failed')]));
    out.push(line(['Why it ended',
                   s.endReason || 'Session was interrupted (page closed or refreshed)']));
    return out.join('\r\n');
  }

  function downloadReport(s, suffix = '') {
    try {
      const text = '\ufeff' + buildCsv(s);                 // BOM so Excel reads it correctly
      const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Fab_Asset_Claimer_Blaze_Session_${stamp(s.start)}${suffix}.csv`;
      a.style.display = 'none';
      document.body.appendChild(a);                        // needed for Firefox
      a.click();
      setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 5000);
      say('ok', 'REPORT', `Saved ${a.download} to your Downloads folder ` +
          `(${s.rows.length} rows). If the browser asks, click Allow.`);
      return true;
    } catch (e) {
      say('warn', 'WARN', 'Could not save the CSV report automatically. ' +
          'Type  fabSaveReport()  in the Console to try again, and allow downloads for fab.com.');
      return false;
    }
  }

  function recoverOldReport() {
    try {
      const raw = lsGet(SESSION_KEY);
      if (!raw) return;
      const old = JSON.parse(raw);
      if (validSession(old) && !old.saved && old.rows.length) {
        say('info', 'RECOVER', 'The previous session was interrupted - saving its report now.');
        downloadReport(old, '_RECOVERED');
      }
    } catch (e) { /* ignore */ }
  }

  // ---------- on-page status box (border color = status) ----------
  const BOX_COL = { ok: '#FF8A00', info: '#FF8A00', warn: '#F5C518', err: '#DC2626' };
  let box = null, boxLine = null;
  function makeBox() {
    try {
      const old = document.getElementById('fac-box');
      if (old) old.remove();
      box = document.createElement('div');
      box.id = 'fac-box';
      Object.assign(box.style, {
        position: 'fixed', left: '16px', bottom: '16px', zIndex: '2147483647', width: '330px',
        background: '#0B1220', color: '#E6EDF7', border: '2px solid #FF8A00',
        borderRadius: '8px', padding: '10px 12px', font: '12px/1.45 Arial, sans-serif',
        boxShadow: '0 6px 20px rgba(0,0,0,.55)'
      });
      const t = document.createElement('div');
      t.textContent = `Fab Asset Claimer BLAZE ${VERSION} - RUNNING`;
      t.style.fontWeight = 'bold'; t.style.color = '#FF8A00';
      boxLine = document.createElement('div');
      boxLine.style.whiteSpace = 'pre-line';
      boxLine.textContent = 'Starting...';
      const w = document.createElement('div');
      w.textContent = 'Do NOT refresh, close or leave this page.';
      w.style.color = '#FFB020'; w.style.fontWeight = 'bold'; w.style.margin = '4px 0 6px';
      const b = document.createElement('button');
      b.textContent = 'Stop';
      Object.assign(b.style, { background: '#D93838', color: '#fff', border: 'none',
        borderRadius: '4px', padding: '4px 14px', cursor: 'pointer', fontWeight: 'bold' });
      b.onclick = () => { window.stopClaim = true; };
      box.append(t, boxLine, w, b);
      document.body.appendChild(box);
    } catch (e) { box = null; boxLine = null; }
  }
  const setBox = (msg, kind = 'ok') => {                // line 1 = action, line 2 = counts
    try {
      if (!boxLine) return;
      boxLine.textContent = `${msg}\n${counts()}`;
      box.style.borderColor = BOX_COL[kind];
    } catch (e) { /* ignore */ }
  };
  const closeBox = (msg, kind) => {
    try {
      if (!box) return;
      const titles = { ok: 'FINISHED', warn: 'FINISHED WITH WARNINGS', err: 'STOPPED' };
      box.firstChild.textContent = `Fab Asset Claimer BLAZE ${VERSION} - ${titles[kind]}`;
      box.firstChild.style.color = BOX_COL[kind];
      box.style.borderColor = BOX_COL[kind];
      boxLine.textContent = msg;
      box.children[2].textContent = 'You may refresh the page now.';
      box.children[2].style.color = '#8EA0BF';
      box.children[3].remove();
    } catch (e) { /* ignore */ }
  };

  // ---------- speed engine: spacing, cool-downs, automatic slow-down ----------
  // soft start: begin with ONE claim and speed up step by step, up to a ceiling that is
  // lowered whenever Fab pushes back (so Blaze learns the speed Fab accepts)
  const speed = { conc: 1, gap: Math.max(CFG.MIN_GAP, CFG.START_GAP) };
  const ceil = { conc: CFG.CONCURRENCY, gap: CFG.MIN_GAP };
  let mode = 'blaze';                          // 'blaze' (fast) or 'patient' (one at a time)
  let parallelPaused = false;                  // Fab refused parallel claims
  const patientHits = [];
  let nextSlot = 0, pauseUntil = 0, backoff = CFG.BACKOFF_START, last429 = 0, lastSlow = Date.now();
  const events429 = [];

  async function gate() {                       // keeps requests at least `gap` ms apart
    const now = Date.now();
    const at = Math.max(now, nextSlot);
    nextSlot = at + speed.gap;
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
  }
  async function waitPause() {                  // all requests wait while Fab asked for a break
    while (Date.now() < pauseUntil && !window.stopClaim) {
      await new Promise((r) => setTimeout(r, Math.min(500, pauseUntil - Date.now())));
    }
  }
  function slowDown() {
    speed.conc = Math.max(1, Math.floor(speed.conc / 2));
    speed.gap = Math.min(2000, speed.gap * 2);
    lastSlow = Date.now();
  }
  function goPatient(reason = 'Fab keeps limiting fast claiming') {
    mode = 'patient';
    speed.conc = 1;
    speed.gap = Math.max(speed.gap, 1500);
    lastSlow = Date.now();
    say('warn', 'MODE', `${reason}. Switching to PATIENT mode: one item every 6-12 seconds, ` +
        'like the normal edition, so the job still gets done. Nothing to do.');
  }
  function maybeSpeedUp() {
    const now = Date.now();
    if (mode === 'patient' || parallelPaused) return;
    if (now < pauseUntil || now - lastSlow < CFG.RAMP_UP_AFTER) return;
    if (speed.conc < ceil.conc || speed.gap > ceil.gap) {
      speed.conc = Math.min(ceil.conc, speed.conc + 1);
      speed.gap = Math.max(ceil.gap, Math.round(speed.gap * 0.75));
      lastSlow = now;
      say('info', 'SPEED', `Fab is calm - speeding up ` +
          `(${speed.conc} at once, ${speed.gap} ms between requests).`);
    }
  }

  async function callAbs(url, opts = {}) {
    for (;;) {
      if (window.stopClaim) throw new Fatal('Stopped by user');
      await waitPause();
      await gate();
      if (window.stopClaim) throw new Fatal('Stopped by user');
      const res = await netFetch(url, {
        credentials: 'include',
        ...opts,
        headers: {
          accept: 'application/json, text/plain, */*',
          'x-csrftoken': csrf(),
          ...(opts.headers || {})
        }
      });
      if (res.status === 401 || res.status === 403) {
        throw new Fatal(`HTTP ${res.status}. ${LOGIN_HELP}`);
      }
      if (res.status === 429) {
        const now = Date.now();
        if (now >= pauseUntil) {                      // a new pushback event (not a late echo)
          events429.push(now);
          while (events429.length && now - events429[0] > CFG.WINDOW_MS) events429.shift();
          const ra = retryAfterMs(res);
          // learn Fab's limit: never climb back to the speed that caused this pushback
          ceil.conc = Math.max(1, Math.min(ceil.conc, speed.conc - 1));
          ceil.gap = Math.max(ceil.gap, Math.round(speed.gap * 1.3));
          if (mode === 'patient') {
            patientHits.push(now);
            while (patientHits.length && now - patientHits[0] > CFG.PATIENT_WINDOW_MS) {
              patientHits.shift();
            }
            if (patientHits.length >= CFG.MAX_PATIENT_EVENTS) {
              throw new Fatal(`Fab pushed back ${patientHits.length} times within ` +
                `${mins(CFG.PATIENT_WINDOW_MS)} minutes even at patient speed. Stopping to ` +
                'protect your account and IP. Wait several hours (or until tomorrow) before ' +
                'running again.');
            }
          } else if (ra >= CFG.LONG_RETRY_AFTER_MS) {
            goPatient(`Fab asked for a ${mins(ra)}-minute break`);
          } else if (events429.length >= CFG.MAX_429_EVENTS) {
            goPatient();
          }
          backoff = now - last429 > 120000 ? CFG.BACKOFF_START
                                           : Math.min(backoff * 2, CFG.BACKOFF_MAX);
          last429 = now;
          const wait = Math.max(ra, backoff) * (1 + Math.random() * 0.2);
          pauseUntil = now + wait;
          slowDown();
          say('warn', 'WAIT', `Fab says "too many requests". Slowing down to ${speed.conc} at ` +
              `once and cooling down for ${mins(wait)} min, then continuing automatically. ` +
              'Nothing to do.' + (wait >= 300000 ? ' Fab asked for a long break: please do not ' +
              'scroll, click or run big downloads in the meantime.' : ''));
        }
        continue;                                      // retry after the pause
      }
      return res;
    }
  }
  const call = (path, opts) => callAbs(`${BASE}/${path}`, opts);

  // ---------- login check ----------
  async function verifyLogin(sampleUid) {
    try {
      const r = await safeFetch(`${STATES_URL}?listing_ids=${sampleUid}`, {
        credentials: 'include',
        headers: { accept: 'application/json, text/plain, */*', 'x-csrftoken': csrf() }
      });
      if (r.status === 401 || r.status === 403) return 'no';
      if (r.ok) return 'yes';
    } catch (e) { /* fall through to the page check */ }
    const signIn = [...document.querySelectorAll('a,button')]
      .some((el) => /^\s*(sign in|log in|login)\s*$/i.test(el.textContent || ''));
    return signIn ? 'no' : 'unknown';
  }

  // ---------- which search? ----------
  const hasValue = (params, wanted) => {
    for (const [, v] of params) {
      if (v.split(',').some((x) => x.trim().toLowerCase() === wanted.toLowerCase())) return true;
    }
    return false;
  };
  function fromPageRequest() {
    const names = performance.getEntriesByType('resource')
      .map((e) => e.name).filter((n) => n && n.includes('/i/listings/search'));
    for (let i = names.length - 1; i >= 0; i--) {
      let u;
      try { u = new URL(names[i]); } catch (e) { continue; }
      if (sellerName && !hasValue(u.searchParams, sellerName)) continue;
      if (catSlug && !hasValue(u.searchParams, catSlug)) continue;
      u.searchParams.delete('cursor');
      return cleanParams(u.searchParams);
    }
    return null;
  }
  function builtFromUrl() {
    const p = new URLSearchParams();
    if (sellerName) { p.set('seller', sellerName); p.set('sort_by', 'listingTypeWeight'); }
    if (catSlug) p.set('listing_types', catSlug);
    for (const [k, v] of cleanParams(pageParams)) {
      if (k === 'lang' || k === 'cursor' || k.startsWith('utm_')) continue;
      p.set(k, v);
    }
    return p;
  }

  // ---------- ownership: never claim what you already have ----------
  const OWN_KEY = /^(is_?)?(acquired|owned|in_?library)$/i;
  const LOOSE_KEY = /acqui|own|librar|entitle/i;
  function ownedFlag(o, depth = 0) {
    if (!o || typeof o !== 'object' || Array.isArray(o) || depth > 2) return null;
    for (const [k, v] of Object.entries(o)) {
      if (OWN_KEY.test(k) && v === true) return k;
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const inner = ownedFlag(v, depth + 1);
        if (inner) return `${k}.${inner}`;
      }
    }
    return null;
  }
  function ownershipFields(o, path = '', depth = 0, out = []) {
    if (!o || typeof o !== 'object' || Array.isArray(o) || depth > 2) return out;
    for (const [k, v] of Object.entries(o)) {
      const p = path ? `${path}.${k}` : k;
      if (LOOSE_KEY.test(k) && (v === null || typeof v !== 'object')) out.push(`${p}=${v}`);
      else if (v && typeof v === 'object') ownershipFields(v, p, depth + 1, out);
    }
    return out;
  }
  let loggedStateFields = false, loggedDetailFields = false;
  const seenOwnedKeys = new Set();
  const noteOwned = (key) => {
    if (!seenOwnedKeys.has(key)) {
      seenOwnedKeys.add(key);
      say('info', 'INFO', `Fab marks owned items with the field "${key}" - those are skipped.`);
    }
  };

  let statesOn = true;
  async function fetchStates(uids) {
    if (!statesOn) return null;
    const map = new Map();
    for (let i = 0; i < uids.length; i += CFG.STATE_CHUNK) {
      const part = uids.slice(i, i + CFG.STATE_CHUNK);
      let j = null;
      try {
        const r = await callAbs(`${STATES_URL}?listing_ids=${part.join(',')}`);
        if (r.ok) j = await r.json();
        else {
          statesOn = false;
          say('warn', 'SKIP', `The "already owned?" shortcut is not available (HTTP ${r.status}). ` +
              'Continuing without it: owned items are then detected when claiming. ' +
              'A red line from the browser above this message is harmless.');
          return map.size ? map : null;
        }
      } catch (e) {
        if (e instanceof Fatal) throw e;
        statesOn = false;
        say('warn', 'SKIP', 'The "already owned?" shortcut failed. Continuing without it.');
        return map.size ? map : null;
      }
      if (j && !Array.isArray(j)) {
        j = j.results || j.listings_states || j.states ||
            Object.entries(j).map(([k, v]) =>
              ({ uid: k, ...(v && typeof v === 'object' ? v : {}) }));
      }
      if (!Array.isArray(j)) continue;
      for (const s of j) {
        const id = s && (s.uid || s.listingId || s.listing_id || s.id);
        if (typeof id === 'string') map.set(id, s);
      }
    }
    if (!loggedStateFields && map.size) {
      loggedStateFields = true;
      say('info', 'INFO', 'Ownership-like fields in state data: ' +
          (ownershipFields([...map.values()][0]).join(' | ').slice(0, 300) || '(none)'));
    }
    return map;
  }

  // ---------- claim one item ----------
  const isZero = (v) => v === 0 || v === '0' || v === '0.00';
  const looksFree = (l) => [l.priceInfo && l.priceInfo.price, l.price].some(isZero) ? 1 : 0;
  const isClientErr = (st) => st >= 400 && st < 500 && st !== 401 && st !== 403 && st !== 429;

  const refusalSamples = [];                       // first different refusals, for diagnosis
  let ownedSig = null;                             // learned "you already own it" reply
  const sigOf = (status, txt) =>
    `${status}|${String(txt).slice(0, 80).replace(/[0-9a-f-]{8,}|\d+/gi, '#')}`;

  async function claim(item, state, opts = {}) {
    const f0 = opts.ignoreFlags ? null : (ownedFlag(state) || ownedFlag(item));
    if (f0) { noteOwned(f0); return { owned: true, flagged: true, note: `flag ${f0}` }; }

    const dRes = await call(item.uid);                  // 1) details -> real offerId
    if (!dRes.ok) {
      return isClientErr(dRes.status)
        ? { skip: true, why: `details not available (HTTP ${dRes.status})` }
        : { fail: true, why: `could not read item details (HTTP ${dRes.status})` };
    }
    const detail = await dRes.json();
    if (!loggedDetailFields) {
      loggedDetailFields = true;
      say('info', 'INFO', 'Ownership-like fields in detail data: ' +
          (ownershipFields(detail).join(' | ').slice(0, 300) || '(none)'));
    }
    const f2 = opts.ignoreFlags ? null : ownedFlag(detail);
    if (f2) { noteOwned(f2); return { owned: true, flagged: true, note: `flag ${f2}` }; }

    const licenses = Array.isArray(detail.licenses) ? detail.licenses : [];
    if (!licenses.length) return { skip: true, why: 'Fab lists no licence for this item' };
    const ordered = [...licenses].sort((a, b) =>
      (looksFree(b) - looksFree(a)) ||
      ((b.slug === 'professional') - (a.slug === 'professional'))).slice(0, 3);

    let lastWhy = '', lastStatus = 0, lastSig = '';
    for (const lic of ordered) {                        // 2) add to library
      if (!lic.offerId || !OFFER_RE.test(String(lic.offerId))) continue;
      const fd = new FormData();
      fd.append('offer_id', lic.offerId);
      const cRes = await call(`${item.uid}/add-to-library`, { method: 'POST', body: fd });
      if (cRes.ok) return { ok: true, note: `license ${cleanText(lic.slug, 30) || '?'}` };
      const txt = await cRes.text();
      lastStatus = cRes.status;
      lastSig = sigOf(cRes.status, txt);
      lastWhy = `Fab refused (HTTP ${cRes.status}) ${cleanText(txt, 120)}`;
      if (/already|owned|exist/i.test(txt) || cRes.status === 409 || lastSig === ownedSig) {
        return { owned: true, note: 'server said already owned' };
      }
    }
    if (!lastStatus) return { skip: true, why: 'no usable offer for this item' };
    return isClientErr(lastStatus)
      ? { skip: true, why: lastWhy, sig: lastSig, claimRefused: true }
      : { fail: true, why: lastWhy, sig: lastSig };
  }

  // ---------- main ----------
  // Only one copy may run at a time (this tab, another tab, or the other edition).
  const INSTANCE = Math.random().toString(36).slice(2);
  const LOCK_KEY = 'srn_fab_lock';
  const lockOwner = () => {
    try {
      const v = JSON.parse(lsGet(LOCK_KEY) || 'null');
      return v && typeof v.t === 'number' ? v : null;
    } catch (e) { return null; }
  };
  const takeLock = () => lsSet(LOCK_KEY, JSON.stringify({ id: INSTANCE, t: Date.now() }));
  const other = lockOwner();
  if (other && other.id !== INSTANCE && Date.now() - other.t < 90000) {
    say('err', 'STOP', 'Another copy of Fab Asset Claimer (this tab, another tab, or the other ' +
        'edition) is already running. Wait until it finishes - or press its Stop button - and ' +
        'run this script again. If you just refreshed the page, wait about one minute.');
    return;
  }
  takeLock();
  const lockTimer = setInterval(takeLock, 5000);
  const releaseLock = () => {
    clearInterval(lockTimer);
    const o = lockOwner();
    if (o && o.id === INSTANCE) lsDel(LOCK_KEY);
  };
  window.addEventListener('pagehide', releaseLock);

  const browserName = await detectBrowser();
  recoverOldReport();
  const session = {
    id: `S-${stamp(Date.now())}`, start: new Date().toISOString(), browser: browserName,
    pageName: scopeLabel, pageUrl: location.origin + location.pathname + location.search,
    rows: [], saved: false
  };
  const persist = () => {
    try { lsSet(SESSION_KEY, JSON.stringify(session)); } catch (e) { /* ignore */ }
  };
  const addRow = (title, uid, status, note) => {
    session.rows.push({ dt: fmt(Date.now()), title, uid, status, note: note || '' });
    persist();
  };
  persist();
  window.fabSaveReport = () => downloadReport(
    { ...session, endedAt: null, endReason: 'Saved manually while running' });

  const guard = (e) => { e.preventDefault(); e.returnValue = ''; return ''; };
  window.addEventListener('beforeunload', guard);     // asks before refresh / close
  makeBox();

  window.fabForgetMemory = () => {                      // type  fabForgetMemory()  in the Console
    lsDel(DONE_KEY); lsDel(FAIL_KEY);
    say('ok', 'MEMORY', 'Memory cleared. Run the script again: every item will be checked with Fab.');
  };
  let claimed = 0, ownedCount = 0, skippedCache = 0, skippedOdd = 0, failCount = 0;
  let consecFails = 0, consecSkips = 0, active = 0, capReached = false, fatal = null;
  let hadError = false, runStart = 0, phase = 'start', endReason = '';
  const inflight = new Set();
  const startTime = Date.now();
  const counts = () => `Claimed ${claimed} | Owned ${ownedCount} | Skipped ${skippedOdd} | ` +
                       `Failed ${failCount}`;
  const perMin = () =>
    (runStart && claimed ? Math.round(claimed / ((Date.now() - runStart) / 60000)) : 0);

  say('info', 'START', `Fab Asset Claimer BLAZE ${VERSION} | ${scopeLabel} | browser: ${browserName}`);
  say('info', 'START', `Speed preset: ${PRESET} (soft start, then up to ${CFG.CONCURRENCY} at once ` +
      `and ${CFG.MIN_GAP} ms between requests) | items remembered as handled: ${done.size} | ` +
      `claims allowed: ${CFG.MAX_PER_RUN}`);
  say('info', 'MEMORY', 'Refused items from earlier runs are forgotten (they are retried). ' +
      (CFG.RESUME_SAVED_POSITION ? 'Resuming from the saved page position.'
        : 'The saved page position is ignored: the list is read from page 1.'));
  say('info', 'SECURE', 'Requests go only to https://www.fab.com, nothing is sent anywhere ' +
      'else, and no password or cookie is stored or shown.');
  console.log('%c GUIDE %c green = all good   %c YELLOW %c small issue, the script keeps going   ' +
              '%c RED %c serious problem, the script has stopped',
              LOOK.ok[0], '', LOOK.warn[0], '', LOOK.err[0], '');
  say('info', 'NOTE', 'Do NOT refresh, close or leave this page while the script runs. ' +
      'BLAZE slows itself down automatically if Fab pushes back.');
  if (browserName.startsWith('Other')) {
    say('warn', 'WARN', 'Untested browser. Chrome, Brave and Firefox (desktop) are supported.');
  }

  const ticker = setInterval(() => {                    // live status box
    const now = Date.now();
    maybeSpeedUp();
    if (now < pauseUntil) {
      setBox(`Fab asked to slow down - cooling down, ${clock(pauseUntil - now)} left`, 'warn');
    } else if (phase === 'run') {
      setBox(mode === 'patient'
        ? `PATIENT mode: ${perMin()} claims/min (one at a time)`
        : `BLAZING: ${perMin()} claims/min | ${active} at once (max ${speed.conc})`);
    }
  }, 1000);

  const retryLater = [];
  let strikes = 0, okStreak = 0;

  function noteClaimed(item, r) {
    claimed++; consecFails = 0; consecSkips = 0; okStreak++;
    done.add(item.uid); save(DONE_KEY, done);
    addRow(item.title, item.uid, 'Claimed', r.note);
    say('ok', 'OK', `#${claimed} Claimed: ${item.title}`);
    if (claimed % 25 === 0) {
      say('info', 'SPEED', `${claimed} claimed so far - ${perMin()} claims/min, ` +
          `${speed.conc} at once, ${speed.gap} ms between requests.`);
    }
    if (parallelPaused && strikes < 2 && mode === 'blaze' && okStreak >= 15) {
      parallelPaused = false;                           // one clean streak: try parallel again
      speed.conc = Math.min(ceil.conc, 2);
      say('info', 'SPEED', 'Claims work one at a time - trying a few at once again.');
    }
    if (claimed >= CFG.MAX_PER_RUN) capReached = true;
  }
  function noteOwnedItem(item, r) {
    ownedCount++; consecFails = 0; consecSkips = 0;
    if (r.flagged) ownedSeen.add(item.uid);              // a hint only: never remembered
    else { done.add(item.uid); save(DONE_KEY, done); }   // Fab itself confirmed it
    addRow(item.title, item.uid, 'Already owned', r.note);
    say('info', 'OWNED', `Already in your library - skipped: ${item.title}`);
  }
  function sampleRefusal(r) {
    if (r.sig && refusalSamples.length < 3 && !refusalSamples.includes(r.sig)) {
      refusalSamples.push(r.sig);
      say('info', 'INFO', `Sample of how Fab refused an item: ${r.why}`);
    }
  }
  function noteSkipped(item, r) {
    skippedOdd++; consecSkips++; consecFails = 0; okStreak = 0;
    failed.add(item.uid);                                // this session only
    addRow(item.title, item.uid, 'Skipped', r.why);
    say('warn', 'SKIP', `${item.title} - ${r.why}. Probably owned already or not claimable; ` +
        'skipping it (it is retried next run).');
    sampleRefusal(r);
    const limit = recheckAll ? CFG.MAX_CONSEC_SKIPS * 10 : CFG.MAX_CONSEC_SKIPS;
    if (consecSkips >= limit) {
      throw new Fatal(`${limit} items in a row could not be claimed. ` +
        'Something is wrong (login, terms or a Fab change). See Troubleshooting in the PDF.');
    }
  }
  function noteFailed(item, r) {
    failCount++; consecFails++; okStreak = 0;
    failed.add(item.uid);                                // this session only
    addRow(item.title, item.uid, 'Failed', r.why);
    say('warn', 'FAIL', `${item.title} - ${r.why}. Skipping this item and continuing.`);
    sampleRefusal(r);
    if (consecFails >= CFG.MAX_CONSEC_FAILS) {
      throw new Fatal(`${CFG.MAX_CONSEC_FAILS} items failed in a row. ` +
                      'Stopping to be safe - see Troubleshooting in the PDF.');
    }
  }

  async function handle(item, state) {
    const r = await claim(item, state);
    if (r.owned) { noteOwnedItem(item, r); return; }
    if (r.ok) { noteClaimed(item, r); return; }
    if (r.skip) {
      // Refused while several claims ran at once? Retry this item one at a time.
      if (r.claimRefused && !item.__retried && mode === 'blaze' && active > 1) {
        item.__retried = true;
        retryLater.push(item);
        okStreak = 0;
        if (!parallelPaused) {
          strikes++; parallelPaused = true; speed.conc = 1; lastSlow = Date.now();
          say('warn', 'PARALLEL', 'Fab refused a claim while several were running at once. ' +
              'Switching to ONE claim at a time and retrying the refused items' +
              (strikes >= 2 ? ' (parallel claiming stays off this session).' : '.'));
        }
        return;
      }
      noteSkipped(item, r);
      return;
    }
    noteFailed(item, r);
  }

  // Re-check a few remembered items with Fab, so a wrong memory can never hide new assets.
  async function auditMemory(results) {
    if (recheckAll || CFG.AUDIT_SAMPLE <= 0) return;
    const pick = results.filter((r) => done.has(r.uid)).sort(() => Math.random() - 0.5)
      .slice(0, CFG.AUDIT_SAMPLE);
    if (!pick.length) return;
    say('info', 'AUDIT', `Re-checking ${pick.length} remembered item(s) with Fab to make sure ` +
        'the memory is correct...');
    let wrong = 0;
    const sigs = [];
    for (const item of pick) {
      if (window.stopClaim) return;
      const r = await claim(item, null, { ignoreFlags: true });
      if (r.ok) { wrong++; noteClaimed(item, r); }
      else if (r.sig) sigs.push(r.sig);
    }
    if (wrong > 0) {
      recheckAll = true;
      say('warn', 'MEMORY', `${wrong} of ${pick.length} remembered items were NOT in your library, ` +
          'so the memory was wrong (they have just been added). This session checks every item ' +
          'with Fab instead of trusting the memory.');
    } else {
      if (sigs.length >= 2 && sigs.every((x) => x === sigs[0])) ownedSig = sigs[0];
      say('ok', 'AUDIT', 'The memory matches Fab - remembered items are skipped quickly.');
    }
  }

  async function runPool(items, states) {
    let idx = 0;
    const worker = async (id) => {
      while (!window.stopClaim && !fatal && !capReached) {
        if (idx >= items.length) return;
        if (id >= speed.conc) { await sleep(400); continue; }   // slowed down: this worker rests
        const item = items[idx++];
        if (inflight.has(item.uid) || (!recheckAll && done.has(item.uid))) continue;
        inflight.add(item.uid); active++;
        try { await handle(item, states ? states.get(item.uid) : null); }
        catch (e) { fatal = fatal || e; }
        finally { active--; inflight.delete(item.uid); }
        if (mode === 'patient' && !fatal && !window.stopClaim) {
          await sleep(rand(CFG.PATIENT_CLAIM_DELAY));   // PATIENT mode: human-like pause
        }
      }
    };
    await Promise.all(Array.from({ length: CFG.CONCURRENCY }, (_, i) => worker(i)));
    if (fatal) throw fatal;
  }

  try {
    say('info', 'STEP 1/4', 'Finding the right search for this page...');
    let source = 'the page\'s own search request';
    let base = fromPageRequest();
    if (!base) {
      if (!sellerName && !catSlug) {
        throw new Fatal('Unsupported page. Open a Fab seller or category page with ?is_free=1.');
      }
      source = 'the page address (backup method)';
      base = builtFromUrl();
    }
    base.set('is_free', '1');   // never touch paid items
    const sig = [...base.entries()].map(([k, v]) => `${k}=${v}`).sort().join('&');
    const CURSOR_KEY = CURSOR_PREFIX + sig;
    const savedCursor = lsGet(CURSOR_KEY) || null;
    let cursor = CFG.RESUME_SAVED_POSITION ? savedCursor : null;
    if (!CFG.RESUME_SAVED_POSITION && savedCursor) lsDel(CURSOR_KEY);
    say('info', 'INFO', `Search built from ${source}: ?${base.toString()}`);
    if (cursor) say('info', 'INFO', 'Resuming from the page position saved last time.');

    let firstPage = true;
    while (!window.stopClaim && !capReached) {
      if (firstPage) say('info', 'STEP 2/4', 'Loading the first page of items...');
      const qs = new URLSearchParams(base);
      if (cursor) qs.set('cursor', cursor);
      const sRes = await call(`search?${qs}`);
      if (!sRes.ok) {
        if (cursor) {
          say('warn', 'WARN', 'The saved page position was rejected by Fab. ' +
              'Starting again from page 1 (items already handled are skipped).');
          cursor = null;
          lsDel(CURSOR_KEY);
          continue;
        }
        throw new Fatal(`Fab did not return the item list (HTTP ${sRes.status}). ` +
                        'Refresh the page, check you are logged in, and try again later.');
      }
      const page = await sRes.json();
      const rawResults = Array.isArray(page.results) ? page.results : [];
      const results = rawResults.filter((r) => r && okUid(r.uid))
        .map((r) => ({ ...r, title: cleanText(r.title, 120) || r.uid }));
      if (results.length < rawResults.length) {
        say('warn', 'WARN', `Ignored ${rawResults.length - results.length} item(s) with an ` +
            'unexpected ID format.');
      }
      say('info', 'PAGE', `Loaded ${results.length} items.`);
      if (!results.length) {
        endReason = 'No more items in this list';
        say('ok', 'DONE', 'No more items in this list - nothing left to claim here.');
        break;
      }

      if (firstPage) {
        firstPage = false;
        say('info', 'STEP 3/4', 'Verifying that you are logged in to Fab...');
        const login = await verifyLogin(results[0].uid);
        if (login === 'no') throw new Fatal(`You are not logged in to Fab. ${LOGIN_HELP}`);
        if (login === 'yes') say('ok', 'OK', 'Login verified - Fab accepted your session.');
        else say('warn', 'WARN', 'Could not verify your Fab login automatically. Make sure you ' +
                 'are logged in. The script continues and stops by itself if Fab rejects it.');
        say('info', 'STEP 4/4', 'Preview check - compare these names with the page you have open:');
        say('info', 'CHECK', 'First items: ' + results.slice(0, 3).map((r) => r.title).join(' | '));
        if (CFG.START_DELAY > 0) {
          say('info', 'CHECK', `Blazing starts in ${secs(CFG.START_DELAY)} s. ` +
              'If the names do NOT match, type  stopClaim = true  now.');
          await sleepShow(CFG.START_DELAY, (left) =>
            `Preview check - blazing starts in ${Math.ceil(left / 1000)} s`);
        }
        if (window.stopClaim) break;
        runStart = Date.now();
        phase = 'run';
        await auditMemory(results);
        if (window.stopClaim) break;
      }

      // Layer 1: items this script already handled. Layer 2: Fab's own ownership data.
      const fresh = [];
      for (const item of results) {
        if ((!recheckAll && done.has(item.uid)) || failed.has(item.uid) ||
            ownedSeen.has(item.uid)) skippedCache++;
        else fresh.push(item);
      }
      const states = fresh.length ? await fetchStates(fresh.map((r) => r.uid)) : null;

      // Layers 3-5 (details flag, server reply, "not claimable") run inside claim().
      await runPool(fresh, states);
      if (retryLater.length && !window.stopClaim && !capReached) {
        const again = retryLater.splice(0);
        say('info', 'RETRY', `Retrying ${again.length} item(s) one at a time...`);
        await runPool(again, states);
      }
      if (capReached) {
        endReason = `Session cap of ${CFG.MAX_PER_RUN} claims reached`;
        say('ok', 'DONE', `Session cap of ${CFG.MAX_PER_RUN} claims reached - this is normal. ` +
            'Run the script again to continue.');
        break;
      }
      if (window.stopClaim) break;

      const next = (page.cursors && typeof page.cursors.next === 'string' &&
                    page.cursors.next.length <= 2000) ? page.cursors.next : null;
      if (!next || next === cursor) {
        endReason = 'Reached the last page of this list';
        say('ok', 'DONE', 'Reached the last page of this list.');
        lsDel(CURSOR_KEY);
        break;
      }
      cursor = next;
      lsSet(CURSOR_KEY, cursor);
      await sleep(rand(CFG.PAGE_DELAY));
    }
    if (!endReason && window.stopClaim) {
      endReason = 'Stopped by user';
      say('ok', 'STOPPED', 'You stopped the script. Everything done so far is saved.');
    }
  } catch (e) {
    const byUser = e instanceof Fatal && /Stopped by user/.test(e.message);
    hadError = !byUser;
    endReason = e instanceof Fatal ? e.message : `Error: ${e && e.message ? e.message : e}`;
    if (byUser) say('ok', 'STOPPED', 'You stopped the script. Everything done so far is saved.');
    else if (e instanceof Fatal) say('err', 'STOP', e.message);
    else { say('err', 'ERROR', `Unexpected problem: ${endReason}`); console.error(e); }
  }

  // ---------- wrap up ----------
  clearInterval(ticker);
  window.stopClaim = true;                               // make sure no worker keeps running
  window.removeEventListener('beforeunload', guard);
  releaseLock();
  session.endedAt = new Date().toISOString();
  session.endReason = endReason || 'Finished';
  session.saved = downloadReport(session);
  persist();

  const endKind = hadError ? 'err' : (failCount > 0 || skippedOdd > 0) ? 'warn' : 'ok';
  closeBox(`Report saved to Downloads\n${counts()}`, endKind);
  say(endKind, 'END', `Session over (${mins(Date.now() - startTime)} min, ` +
      `${perMin()} claims/min). ` +
      `Claimed: ${claimed} | Already owned: ${ownedCount} | Skipped (cached): ${skippedCache} | ` +
      `Skipped (not claimable): ${skippedOdd} | Failed: ${failCount} | ` +
      `Total handled so far: ${done.size}`);
  const nextStep = hadError
    ? 'Read the red message above, fix the cause, then run the script again. ' +
      'See "Common Bugs & Troubleshooting" in the PDF.'
    : /cap/i.test(endReason) ? 'Run the script again later to continue where it stopped.'
    : /last page|No more/i.test(endReason)
      ? 'This list is finished. Open another supported page to continue.'
    : 'Run the script again any time - it resumes where it stopped.';
  if (claimed === 0 && !hadError && (skippedCache > 0 || ownedCount > 0 || skippedOdd > 0)) {
    say('warn', 'WHY', `Nothing new was claimed: ${skippedCache} item(s) were already remembered ` +
        `as handled, ${ownedCount} were already in your library, ${skippedOdd} were refused as ` +
        `not claimable, ${failCount} failed.`);
    say('info', 'WHY', 'If the page (after a refresh) still shows items WITHOUT "Saved in My ' +
        'Library", type  fabForgetMemory()  in the Console, then run the script again.');
  }
  say('info', 'NEXT', nextStep);
})();
