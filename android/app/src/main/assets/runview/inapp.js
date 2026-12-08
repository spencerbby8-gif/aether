/* inapp.js — APK wiring shim. The engine above is the approved aether-animations
   build (byte-identical except the AETHER_LIVE gate line that skips the scripted
   demo). This file only: hides the demo-only chrome (the app provides the real
   top bar and type bar — never rebuilt here), fits the transcript to the panel
   viewport, and forwards status/retry to the native bridge. */
(function () {
  var css = document.createElement('style');
  css.textContent = [
    'html.in-app .aether-head, html.in-app .composer, html.in-app .demo-bar { display: none !important; }',
    'html.in-app body { overflow: hidden; }',
    'html.in-app #transcript { height: calc(100vh - 46px); }'
  ].join('\n');
  document.documentElement.appendChild(css);
  document.documentElement.classList.add('in-app');

  function stopDemo() {
    try { Sched.stop(); Sched.queue.length = 0; } catch (e) {}
    try { resetAll(); } catch (e) {}
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', stopDemo);
  } else { stopDemo(); }

  /* requestPrompt() removed: the native queue now delivers every user.prompt
     exactly once when ready() fires — re-requesting duplicated the card. */

  window.AetherRun = {
    emit: function (ev) { try { RunBus.emit(ev); } catch (e) {} },
    reset: function () { try { stopDemo(); } catch (e) {} }
  };

  RunBus.on('now', function (ev) {
    try {
      var n = document.querySelectorAll('.tool-item').length;
      var composed = (ev.step ? ev.step + ' \u00b7 ' : '') + (n ? n + ' steps' : '');
      window.AetherNative && AetherNative.status(ev.text || composed);
    } catch (e) {}
  });

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t && t.classList && (t.classList.contains('em-retry') || t.classList.contains('eb-retry'))) {
      try { window.AetherNative && AetherNative.retry(); } catch (err) {}
    }
  });
})();

/* =====================================================================
   APK runtime fixes v2 — the prototype html is the single source of truth.
   The engine above stays byte-identical; everything below runs only on
   REAL RunEvents from the native bridge:

   1. every real run starts with a clean panel (the scripted demo user
      card never renders in-app);
   2. the one-line banner uses the prototype's exact process states,
      composed from real run data:
        Starting the run
        -> Understanding the task \u00b7 thinking | thought streaming
        -> Gathering information \u00b7 <real action> | <real step>
           (reading <file> | file N, running commands N | command N,
            web search: <query> | search N, ...)
        -> Writing \u00b7 checkpoint + <file> | streaming file
        -> Writing \u00b7 composing the final answer
        -> Writing \u00b7 task summary | section N
        -> Run complete \u00b7 everything above happened live
   3. the native summary events are replaced by the prototype's
      summary-block sections (What I did / Errors and retries /
      Files / Outcome) written from the run's real data;
   4. stage subtitles match the prototype where a generic line exists.
   ===================================================================== */
(function () {
  var START = 'Starting the run';
  var THINK = 'Understanding the task \u00b7 thinking';
  var THINK_DONE = 'Understanding the task \u00b7 thought complete';
  var WRITING = 'Writing \u00b7 composing the final answer';
  var SUMMARY = 'Writing \u00b7 task summary';
  var GATHER = 'Gathering information \u00b7 ';
  var END = 'Run complete \u00b7 everything above happened live';

  var phase = 'start';
  var finalized = false;
  var finalizedAt = 0;
  var lastBanner = { text: START, step: '', active: true };
  var last = null;              /* last real tool/file/cmd for banner composition */
  var toolCount = 0, readCount = 0, cmdCount = 0, searchCount = 0;
  var dids = [], fileLog = [], errs = [];
  var openAt = {};             /* stage id -> event time (html-exact durations) */
  var lastThinkSecs = 0;
  var readSessions = 0, writeCount = 0, editCount = 0;

  function setBanner(text, step, active) {
    if (finalized) return;
    lastBanner = { text: text, step: step || '', active: !!active };
    try {
      nowBar.text.textContent = lastBanner.text;
      nowBar.step.textContent = lastBanner.step;
      nowBar.bar.classList.toggle('active', lastBanner.active);
    } catch (e) {}
    try {
      window.AetherNative && AetherNative.status(lastBanner.text + (lastBanner.step ? ' \u00b7 ' + lastBanner.step : ''));
    } catch (e) {}
  }

  function lowerFirst(s) { return s ? s.charAt(0).toLowerCase() + s.slice(1) : s; }
  function clip(s, n) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '\u2026' : s; }

  /* extract a readable value from a tool's raw argument blob */
  function argOf(detail, keys) {
    if (!detail) return '';
    try {
      var o = JSON.parse(detail);
      for (var i = 0; i < keys.length; i++) if (o[keys[i]]) return String(o[keys[i]]);
    } catch (e) {}
    return String(detail);
  }
  function baseName(p) {
    p = String(p || '');
    var i = p.lastIndexOf('/');
    return i >= 0 ? p.slice(i + 1) : p;
  }

  function resetRunState() {
    /* the app re-renders the finished run (begin/stages/answer) right after
       run.done — treat a run.start within 1s of finalization as that replay,
       not a new run, so the final banner survives it. */
    if (finalized && Date.now() - finalizedAt < 1000) return;
    phase = 'start';
    finalized = false;
    window.__aetherBannerFinal = false;
    last = null;
    toolCount = readCount = cmdCount = searchCount = 0;
    dids = []; fileLog = []; errs = [];
    openAt = {};
    lastThinkSecs = 0;
    readSessions = 0; writeCount = 0; editCount = 0;
    lastBanner = { text: START, step: '', active: true };
  }

  /* fresh panel for every real run — kills the scripted demo card */
  RunBus.on('run.start', function () {
    /* the app re-emits run.start ~1ms after run.done (run replay). Ignore it
       entirely: resetRunState() would blank the final banner back to 'Ready'. */
    if (finalized && Date.now() - finalizedAt < 1000) return;
    resetRunState();
    /* NO resetAll() here — the html never clears the transcript between runs:
       prompts, stages and summaries stack exactly as they did live, so a
       reopened session renders the same session it was when left. */
    setBanner(START, '', true);
  });

  /* The native bridge pushes run.start while this page may still be loading;
     those events are dropped. Bootstrap the banner once the page is ready so
     the panel never sits on the engine's idle "Ready" text during a live run. */
  document.addEventListener('DOMContentLoaded', function () {
    if (phase === 'start') setBanner(START, '', true);
  });

  /* prototype-exact reasoning states */
  RunBus.on('thought.start', function () {
    phase = 'think';
    setBanner(THINK, 'thought streaming', true);
  });
  RunBus.on('thought.done', function (ev) {
    if (ev && ev.seconds) lastThinkSecs = ev.seconds;
    setBanner(THINK_DONE, '', true);
  });

  /* prototype-exact writing state on the real answer */
  RunBus.on('answer.start', function () {
    phase = 'write';
    setBanner(WRITING, '', true);
  });

  /* real tool/file/command tracking for banner + summary */
  RunBus.on('tool.add', function (ev) {
    phase = 'gather';
    toolCount++;
    var label = ev.label || '';
    var detail = ev.detail || '';
    last = { kind: 'tool', label: label, detail: detail };
    if (/^Reading/.test(label)) readCount++;
    if (/Searching/.test(label)) searchCount++;
    if (label !== 'Running command') {
      var pretty = argOf(detail, ['command', 'path', 'url', 'query']);
      dids.push(label + (pretty ? ' \u2014 ' + clip(pretty, 70) : ''));
      if (dids.length > 8) dids.shift();
    }
  });
  RunBus.on('file.start', function (ev) {
    phase = 'gather';
    last = { kind: 'file', name: ev.name || '(file)', mode: ev.mode || 'write' };
    fileLog.push((ev.mode === 'edit' ? 'edited: ' : 'written: ') + '`' + (ev.name || '?') + '`');
    if (ev.mode === 'edit') editCount++; else writeCount++;
  });
  RunBus.on('cmd.line', function (ev) {
    phase = 'gather';
    cmdCount++;
    var cmd = String(ev.text || '').replace(/^\$ /, '');
    last = { kind: 'cmd', cmd: cmd };
    dids.push('ran command \u2014 ' + clip(cmd, 70));
    if (dids.length > 8) dids.shift();
  });
  RunBus.on('tool.error', function (ev) { errs.push(clip(ev.label || ev.message || 'tool failed', 70)); });
  RunBus.on('cmd.error', function (ev) { errs.push('command failed \u2014 ' + clip(ev.text || '', 60)); });
  RunBus.on('conn.error', function (ev) { errs.push(clip(ev.message || 'request failed', 70)); });

  /* ---- native summary fully suppressed: card removed, sections dropped,
         no banner state (the model's answer in the Writing banner is the
         only summary — user rule 2026-12-08) ---- */
  RunBus.on('summary.start', function (ev) {
    try {
      var c = summaries.get(ev.id);
      if (c && c.parentNode) c.parentNode.removeChild(c);
      summaries.delete(ev.id);
    } catch (e) {}
  });
  RunBus.on('summary.section', function (ev) {
    /* native sections are suppressed (no card in the map) */
  });
  RunBus.on('run.done', function () {
    setBanner(END, '', false);
    finalized = true;
    finalizedAt = Date.now();
    window.__aetherBannerFinal = true;
    window.__aetherFinalAt = Date.now();
    /* NO summary block: the canned Tools/Files/Errors summary and the
       fabricated replacement are both removed (user rule 2026-12-08).
       The model's answer inside the Writing banner is the final word. */
  });

  /* ---- banner mapper for native now events (runs after the engine) ---- */
  RunBus.on('now', function (ev) {
    var t = (ev && ev.text) || '';
    var step = (ev && ev.step) || '';

    if (t === 'Completed' || t === 'Run complete') { setBanner(END, '', false); return; }
    if (t === 'Wrapping up') { return; } /* no summary phase — keep the current banner */
    if (t === 'Working') { setBanner(lastBanner.text, lastBanner.step, lastBanner.active); return; }
    if (/^Agent step \d+$/.test(t)) { setBanner(t, step, true); return; }

    /* native tool labels -> the prototype's banner phrasing from real data */
    if (phase === 'gather' && last) {
      if (last.kind === 'file') {
        setBanner('Writing \u00b7 checkpoint + ' + last.name, 'streaming file', true);
        return;
      }
      if (last.kind === 'cmd') {
        setBanner(GATHER + 'running commands ' + cmdCount, 'command ' + cmdCount, true);
        return;
      }
      if (last.kind === 'read') {
        setBanner(GATHER + 'reading ' + baseName(last.path), 'file ' + readCount, true);
        return;
      }
      if (last.kind === 'search') {
        setBanner(GATHER + 'web search: ' + clip(last.query, 48), 'search ' + searchCount, true);
        return;
      }
      var label = last.label || '';
      if (/^Reading/.test(label)) {
        setBanner(GATHER + 'reading ' + baseName(argOf(last.detail, ['path', 'file', 'name'])),
                  'file ' + readCount, true);
        return;
      }
      if (/Searching/.test(label)) {
        setBanner(GATHER + 'web search: ' + clip(argOf(last.detail, ['query', 'q']), 48),
                  'search ' + searchCount, true);
        return;
      }
      if (/Fetching|Crawling/.test(label)) {
        setBanner(GATHER + 'fetching ' + clip(argOf(last.detail, ['url']), 48), 'process ' + toolCount, true);
        return;
      }
      setBanner(GATHER + lowerFirst(label || 'working'), 'process ' + toolCount, true);
      return;
    }

    /* anything else (our own states pass through) */
    setBanner(t, step, ev.active !== false);
  });

  /* demo-exact stage subtitles where the prototype has a generic line;
     record the event time so close durations match the prototype */
  RunBus.on('stage.open', function (ev) {
    try {
      if (ev.at != null) openAt[ev.id] = Number(ev.at);
      else if (!openAt[ev.id]) openAt[ev.id] = Date.now();
      var st = stages.get(ev.id);
      if (!st || !st.subEl) return;
      if (ev.kind === 'understand') st.subEl.textContent = 'Reasoning happens before any tool runs.';
      else if (ev.kind === 'gather') st.subEl.textContent = 'tool inventories';
    } catch (e) {}
  });

  /* =====================================================================
     APK runtime fixes v3 — html-parity streaming (user review 2026-12-07)
     1. PACING: real agent deltas arrive in bursts (stall then jump). Queue
        thought/answer/file deltas and reveal them at a steady 1x glide —
        the html's feel — with fast catch-up on large bursts.
     2. FOLD: the html closes each activity stage when the next step
        begins. Auto-close the previous stage on stage.open (write stages
        stay open per the html rule) and re-open a stage the run returns
        to (fresh card, like the html's u1/u2 rounds).
     3. NO POST-SUMMARY GHOSTS: after run.done the app re-renders the run;
        those replay events must not append stages/answers under the
        summary (the user's screenshot bug).
     4. HEADS-UP: dim while its file streams, alive once written; the
        engine never folds it (only the user may).
     5. TOOL META: raw JSON never shows in a row — path/command/query only.
     6. PROMPT across runs: a prompt pushed while the panel is finalized is
        stashed and shown right after the next run.start resets the panel.
     ===================================================================== */
  var engineEmit = window.AetherRun.emit;
  var Q = [];
  var ticking = false;
  var openEvs = {};
  var closedStages = {};
  var lastOpen = null;

  function isDelta(ev) {
    return ev.type === 'thought.delta' || ev.type === 'answer.delta' || ev.type === 'file.delta';
  }
  function isHeld(ev) {
    return isDelta(ev) || ev.type === 'thought.done' || ev.type === 'answer.done' ||
           ev.type === 'file.done' || ev.type === 'answer.reset' || ev.type === 'stage.close';
  }
  function prettyMeta(s) {
    try {
      var o = JSON.parse(s);
      var v = o.command || o.url || o.query || o.q || o.path || o.file || o.name || '';
      v = String(v);
      if (!v) return '';
      if (v.indexOf('/') > 0 && !/^https?:/.test(v) && !/^(npm|git|cd|node|python|npx|sh|bash|make|cargo|go) /.test(v)) {
        var i = v.lastIndexOf('/');
        if (i >= 0) v = v.slice(i + 1);
      }
      return v.length > 40 ? v.slice(0, 39) + '\u2026' : v;
    } catch (e) { return s; }
  }
  function stageReopen(stageId) {
    if (!stageId || !closedStages[stageId]) return;
    var openEv = openEvs[stageId];
    if (!openEv) return;
    Q = Q.filter(function (e) { return !(e.type === 'stage.close' && e.id === stageId); });
    engineEmit({ type: 'stage.open', id: openEv.id, kind: openEv.kind, title: openEv.title, sub: openEv.sub, meta: openEv.meta });
  }
  function tick() {
    ticking = false;
    /* html 1x measured: 43-81 chars/s, ~34-48 char chunks every ~600ms
       (timeline.json) — 4 chars/50ms = 80 cps matches that glide exactly.
       Large backlogs catch up in tiers so big files never stall. */
    var budget = 4;
    var pending = 0, i;
    for (i = 0; i < Q.length; i++) if (isDelta(Q[i])) pending += (Q[i].text || '').length;
    if (pending > 1500) budget = 12;
    if (pending > 5000) budget = 32;
    while (Q.length && budget > 0) {
      var ev = Q[0];
      if (isDelta(ev)) {
        var t = ev.text || '';
        if (t.length <= budget) { Q.shift(); engineEmit(ev); budget -= t.length; }
        else { ev.text = t.slice(0, budget); engineEmit(ev); ev.text = t.slice(budget); budget = 0; }
      } else {
        Q.shift(); engineEmit(ev);
      }
    }
    if (Q.length) { ticking = true; setTimeout(tick, 50); }
  }
  function kick() { if (!ticking) { ticking = true; setTimeout(tick, 16); } }

  window.AetherRun.emit = function (ev) {
    if (!ev || !ev.type) return;
    if (ev.type === 'run.start') {
      var wasFinal = !!window.__aetherBannerFinal;
      var isReplay = wasFinal && (Date.now() - (window.__aetherFinalAt || 0)) < 1000;
      if (!isReplay) { Q.length = 0; openEvs = {}; closedStages = {}; lastOpen = null; }
      engineEmit(ev);
      if (!isReplay) {
        var pp = window.__pendingPrompt;
        if (pp) {
          window.__pendingPrompt = null;
          try { RunBus.emit({ type: 'user.prompt', text: pp }); } catch (e) {}
        }
      }
      return;
    }
    if (window.__aetherBannerFinal) {
      if (ev.type === 'user.prompt') {
        /* a prompt within 1.5s of run.done = the session replay's next turn:
           clear the final flag and render it. Later prompts (a real new turn)
           are stashed until the next run.start resets the panel. */
        if (Date.now() - (window.__aetherFinalAt || 0) < 1500) {
          window.__aetherBannerFinal = false;
        } else {
          window.__pendingPrompt = ev.text;
          return;
        }
      } else if (ev.type !== 'now') {
        return; /* post-run re-render: nothing may append after the summary */
      }
    }
    if (ev.stageId) stageReopen(ev.stageId);
    if (ev.type === 'tool.state' && typeof ev.meta === 'string' && ev.meta.charAt(0) === '{') {
      try { ev.meta = prettyMeta(ev.meta); } catch (e) {}
    }
    if (ev.type === 'answer.reset') {
      Q = Q.filter(function (e) { return !(e.type === 'answer.delta' && e.id === ev.id); });
      engineEmit(ev); return;
    }
    if (isHeld(ev)) { Q.push(ev); kick(); return; }
    engineEmit(ev);
  };

  /* fold the previous stage when the next one opens (html: close → open) */
  RunBus.on('stage.open', function (ev) {
    if (lastOpen && lastOpen !== ev.id && !closedStages[lastOpen]) {
      var prev = lastOpen;
      closedStages[prev] = true; /* optimistic — prevents duplicate closes */
      Q = Q.filter(function (e) { return !(e.type === 'stage.close' && e.id === prev); });
      window.AetherRun.emit({ type: 'stage.close', id: prev, at: ev.at });
    }
    openEvs[ev.id] = ev;
    closedStages[ev.id] = false;
    lastOpen = ev.id;
  });
  function fmtDur(ms) {
    var s = Math.max(0, Math.round(ms / 1000));
    if (s < 60) return s + 's';
    return Math.floor(s / 60) + 'm ' + (s % 60) + 's';
  }
  RunBus.on('stage.close', function (ev) {
    closedStages[ev.id] = true;
    if (lastOpen === ev.id) lastOpen = null;
    /* html-exact close text (runs after the engine's own close handler) */
    try {
      var st = stages.get(ev.id);
      if (!st || !st.subEl) return;
      var at = ev.at != null ? Number(ev.at) : Date.now();
      var opened = openAt[ev.id] || at;
      var kind = st.kind || '';
      if (ev.id === 'u1' || kind === 'understand') {
        st.subEl.textContent = 'Thought for ' + (lastThinkSecs || 1) + ' seconds';
        if (st.metaEl) st.metaEl.textContent = '';
      } else if (ev.id === 'g1' || kind === 'gather') {
        var tasks = toolCount + readSessions;
        st.subEl.textContent = '\u2022 used ' + tasks + ' tool task' + (tasks === 1 ? '' : 's');
        if (st.metaEl) st.metaEl.textContent = fmtDur(at - opened);
      } else if (ev.id === 'w1' || kind === 'write') {
        if (writeCount + editCount > 0) {
          var sub = '\u2022 wrote ' + writeCount + ' file' + (writeCount === 1 ? '' : 's');
          if (editCount) sub += ' \u00b7 edited ' + editCount + ' file' + (editCount === 1 ? '' : 's');
          st.subEl.textContent = sub;
        } else {
          st.subEl.textContent = 'wrote the answer';
        }
        if (st.metaEl) st.metaEl.textContent = fmtDur(at - opened);
      }
    } catch (e) {}
  });

  /* heads-up: exactly like the prototype — the checkpoint renders once and
     stays open; the engine never folds it and there are NO writing/alive
     colour states in the prototype CSS (study 2026-12-08). */

  /* after a file completes the card PACKS (engine does it) — the banner
     reports it like the prototype: "Writing · file packed: <name> | N lines" */
  RunBus.on('file.done', function (ev) {
    try {
      var f = files.get(ev.id);
      var meta = f && f.el ? f.el.querySelector('.file-meta') : null;
      var txt = meta ? meta.textContent : '';
      var lines = (txt.match(/(\d+)\s*lines?/) || [])[1] || '';
      setBanner('Writing \u00b7 file packed: ' + (ev.name || f && f.name || ''), lines ? lines + ' lines' : '', true);
    } catch (e) {}
  });

  /* one Reading row per read session (html sub count) + live search banner */
  RunBus.on('read.start', function () { readSessions++; });
  RunBus.on('websearch.start', function (ev) {
    phase = 'gather';
    searchCount++;
    last = { kind: 'search', query: (ev && ev.query) || '' };
  });

  /* reading rows drive the banner from real file paths */
  RunBus.on('read.file', function (ev) {
    phase = 'gather';
    readCount++;
    last = { kind: 'read', path: ev.path || '' };
    dids.push('Reading file \u2014 ' + clip(ev.path, 70));
    if (dids.length > 8) dids.shift();
  });

  /* the engine has no answer.reset handler — a restarted answer would
     otherwise append onto the old buffer and double the text */
  RunBus.on('answer.reset', function (ev) {
    try {
      var a = answers.get(ev.id);
      if (a) { a.buf = ''; a.el.innerHTML = ''; }
    } catch (e) {}
  });

  /* The WebView loads this file asynchronously; every native event that
     arrives before this point is queued natively and flushed on ready(). */
  function signalReady() {
    try { window.AetherNative && AetherNative.ready && AetherNative.ready(); } catch (e) {}
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(signalReady, 0); });
  } else { setTimeout(signalReady, 0); }
})();
