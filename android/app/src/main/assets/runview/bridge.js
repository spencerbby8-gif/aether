/* bridge.js — feeds the approved run engine (aether-run.js, byte-identical to
   docs/runview) with REAL app events. The scripted demo never plays, the demo
   chrome is hidden (the app keeps its own header and type bar), and nothing is
   shown that the engine / provider did not actually report. */
'use strict';
(function () {
  window.play = function () {};            /* engine boot() calls play(): no demo */

  var style = document.createElement('style');
  style.textContent = [
    '.aether-head,.composer,.demo-bar{display:none!important}',
    'html,body{height:100%;overflow:hidden}',
    'body{display:flex;flex-direction:column}',
    '.now-bar{flex:none}',
    '.run-wrap{flex:1;min-height:0}',
    '#transcript{height:100%!important;min-height:0!important}',
    'body.idle .now-bar{display:none}',
    '.user-card{white-space:pre-wrap;word-break:break-word}',
    '.answer{word-break:break-word}.answer a{color:var(--a-accent)}',
    '.answer h5{font-size:1.08em;margin:12px 0 4px}',
    '.answer pre,.file-body pre{font-family:var(--a-mono);font-size:12.5px;line-height:1.55;background:var(--a-input);border:1px solid var(--a-hairline);border-radius:10px;padding:10px 12px;overflow-x:auto;margin:8px 0;white-space:pre}',
    '.turn-actions{display:flex;gap:18px;margin:4px 4px 14px;font-size:13px;color:var(--a-muted)}',
    '.turn-actions span{cursor:pointer;padding:4px 0}',
    '.att{font-size:12px;color:var(--a-accent);margin-top:4px}',
    '.media img{max-width:100%;border-radius:14px;display:block;margin:8px 0 4px}',
    '.media audio{width:100%;margin:8px 0 4px}',
    '.media .turn-actions{margin-bottom:6px}',
    'html.noactivity .stage-card.k-understand,html.noactivity .stage-card.k-gather{display:none}',
    'html.light{--a-bg:#F5F7FB;--a-card:#FFFFFF;--a-input:#F0F3F8;--a-ink:#142033;--a-ink-2:#3B4A61;--a-muted:#626F84;--a-accent:#2563EB;--a-accent-soft:rgba(37,99,235,.10);--a-green:#168A54;--a-red:#C43D4B;--a-hairline:#D5DDEA;--a-chip:#E4EAF4}'
  ].join('\n');
  document.head.appendChild(style);

  /* Same auto-follow as the engine, but the frame loop sleeps once it has caught
     up (an always-running loop keeps a phone rendering while nothing changes). */
  Scroller.init = function (box, pill) {
    var self = this, running = false;
    this.el = box; this.pill = pill;
    box.style.scrollBehavior = 'auto';
    function pause() { self.setFollow(false); }
    box.addEventListener('wheel', pause, { passive: true });
    box.addEventListener('touchmove', pause, { passive: true });
    box.addEventListener('scroll', function () { if (box.scrollTop >= self.maxY() - 6) self.setFollow(true); });
    pill.addEventListener('click', function () { self.setFollow(true); wake(); });
    function step() {
      var d = self.maxY() - box.scrollTop;
      if (!self.follow || d <= 1) { running = false; return; }
      var before = box.scrollTop;
      box.scrollTop += Math.max(1, d * self.lerp);
      if (box.scrollTop === before) { running = false; return; }
      requestAnimationFrame(step);
    }
    function wake() { if (!running) { running = true; requestAnimationFrame(step); } }
    this.wake = wake;
    new MutationObserver(wake).observe(box, { childList: true, subtree: true, characterData: true, attributes: true });
    window.addEventListener('resize', wake);
    box.addEventListener('transitionend', wake);
  };

  var Native = window.AetherNative || {};
  var transcript = function () { return document.getElementById('transcript'); };

  /* ------------------------------------------------ ordered, paced output */
  var Q = [], ticking = false, instant = false;
  var DELTA = { 'thought.delta': 1, 'answer.delta': 1, 'file.delta': 1 };

  function out(type, ev) {
    var e = Object.assign({ type: type }, ev || {});
    Q.push(e);
    if (instant) flush();
    else if (!ticking) { ticking = true; setTimeout(tick, 16); }
  }
  function flush() { while (Q.length) RunBus.emit(Q.shift()); }
  function tick() {
    var pending = 0;
    for (var i = 0; i < Q.length; i++) if (DELTA[Q[i].type]) pending += Q[i].text.length;
    /* glide like the reference, but never fall more than ~2s behind reality */
    var budget = Math.max(4, Math.ceil(pending / 50));
    while (Q.length && budget > 0) {
      var ev = Q[0];
      if (DELTA[ev.type] && ev.text.length > budget) {
        RunBus.emit(Object.assign({}, ev, { text: ev.text.slice(0, budget) }));
        ev.text = ev.text.slice(budget); budget = 0;
      } else {
        Q.shift(); RunBus.emit(ev);
        if (DELTA[ev.type]) budget -= ev.text.length;
      }
    }
    if (Q.length) setTimeout(tick, 40); else ticking = false;
  }
  /* DOM work that must stay in order with the stream */
  RunBus.on('app.do', function (e) { e.fn(); });
  function later(fn) { out('app.do', { fn: fn }); }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function clip(s, n) { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function base(p) { return String(p).replace(/\/+$/, '').split('/').pop(); }
  function dur(ms) {
    if (!(ms >= 0)) return '';
    if (ms < 1000) return ms + 'ms';
    var s = Math.round(ms / 1000);
    return s < 60 ? s + 's' : Math.floor(s / 60) + 'm ' + (s % 60) + 's';
  }

  /* one summary bullet per line (the engine folds adjacent bullets together) */
  RunBus.on('summary.section', function (ev) {
    var card = summaries.get(ev.id);
    if (!card) return;
    Array.from(card.lastChild.querySelectorAll('.bullet-para')).forEach(function (p) {
      p.innerHTML.split('\n').forEach(function (line) {
        var n = el('div', p.className); n.innerHTML = line; p.parentNode.insertBefore(n, p);
      });
      p.remove();
    });
  });

  /* ------------------------------------------------ run state */
  var runs = {}, seq = 0;

  function run(key) {
    var R = runs[key];
    if (!R) {
      R = runs[key] = { key: key, p: 'r' + (++seq) + '-', n: 0, stage: null, thought: null, answer: null,
        answers: [], calls: [], log: [], files: [], errors: [], t0: 0, last: 0, step: 0,
        liveReason: false, first: null, conn: null, ended: false, tools: 0 };
    }
    return R;
  }
  function id(R) { return R.p + (++R.n); }
  function now(text, step, active) { document.body.classList.remove('idle'); out('now', { text: text, step: step || '', active: active !== false }); }

  var TITLES = {
    understand: ['Understanding the task', 'Reasoning happens before any tool runs.'],
    gather: ['Gathering information', 'tool calls'],
    write: ['Writing', 'composing the answer']
  };

  function stage(R, kind) {
    if (R.stage && R.stage.kind === kind) return R.stage;
    closeStage(R);
    var s = { id: id(R), kind: kind, at: R.last, tools: 0, files: 0, thought: 0, used: false };
    R.stage = s;
    if (kind === 'understand' && !R.first) R.first = s;
    out('stage.open', { id: s.id, kind: kind, title: TITLES[kind][0], sub: TITLES[kind][1] });
    later(function () { var st = stages.get(s.id); if (st) st.card.classList.add('k-' + kind); });
    return s;
  }

  function closeStage(R) {
    closeThought(R);
    closeAnswer(R);
    var s = R.stage;
    if (!s) return;
    R.stage = null;
    if (!s.used && s.kind === 'understand') {       /* nothing was reported: no empty card */
      later(function () { var st = stages.get(s.id); if (st && !st.inner.children.length) st.card.style.display = 'none'; });
    }
    var sub, meta = dur(R.last - s.at);
    if (s.kind === 'understand') { sub = s.thought ? 'Thought for ' + s.thought + ' seconds' : 'Task received'; if (s.thought) meta = ''; }
    else if (s.kind === 'gather') sub = '• used ' + s.tools + ' tool task' + (s.tools === 1 ? '' : 's');
    else sub = s.files ? '• wrote ' + s.files + ' file' + (s.files === 1 ? '' : 's') : 'wrote the answer';
    out('stage.close', { id: s.id, sub: sub, meta: meta });
  }

  /* ------------------------------------------------ thoughts (verbatim) */
  function reason(R, text) {
    if (!R.thought) {
      var s = R.stage && R.stage.kind !== 'write' ? R.stage : stage(R, 'understand');
      closeAnswer(R);
      s.used = true;
      R.thought = { id: id(R), at: R.last, stage: s };
      out('thought.start', { id: R.thought.id, stageId: s.id });
      now('Understanding the task · thinking', 'thought streaming');
    }
    out('thought.delta', { id: R.thought.id, text: text });
  }
  function closeThought(R) {
    var t = R.thought;
    if (!t) return;
    R.thought = null;
    var secs = Math.max(1, Math.round((R.last - t.at) / 1000));
    t.stage.thought += secs;
    out('thought.done', { id: t.id, seconds: secs });
  }
  /* engines that only report reasoning once the turn's answer is complete */
  function lateReason(R, text) {
    if (R.liveReason) return;                       /* already streamed live */
    var s = R.first || R.stage || stage(R, 'understand');
    var tid = id(R);
    s.used = true;
    out('thought.start', { id: tid, stageId: s.id });
    out('thought.delta', { id: tid, text: text });
    later(function () {
      var th = streams.get(tid), st = stages.get(s.id);
      if (!th) return;
      th.dot.classList.add('gone'); solidify(th.body);
      if (st) { st.card.style.display = ''; st.subEl.textContent = 'Reasoning reported by the model'; }
    });
  }

  /* ------------------------------------------------ answer */
  function delta(R, text) {
    closeThought(R);
    if (!R.answer) {
      var s = stage(R, 'write');
      R.answer = { id: id(R), buf: '' };
      R.answers.push(R.answer);
      out('answer.start', { id: R.answer.id, stageId: s.id });
      now('Writing · composing the answer');
    }
    R.answer.buf += text;
    out('answer.delta', { id: R.answer.id, text: text });
  }
  function closeAnswer(R) {
    var a = R.answer;
    if (!a) return;
    R.answer = null;
    out('answer.done', { id: a.id });
    later(function () { var x = answers.get(a.id); if (x) markdown(x.el, a.buf); });
  }

  function inline(s) {
    return fmt(s)
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)"']+)\)/g, '<a href="$2">$1</a>')
      .replace(/(^|[\s(])(https?:\/\/[^\s<>"')]+)/g, '$1<a href="$2">$2</a>');
  }
  function markdown(box, src) {
    box.textContent = '';
    src.replace(/\r/g, '').split(/^\s*```.*$/m).forEach(function (part, i) {
      if (i % 2) { box.appendChild(el('pre', '', part.replace(/^\n|\n$/g, ''))); return; }
      var table = null;
      part.replace(/^\n+|\n+$/g, '').split('\n').forEach(function (line) {
        if (/^\s*\|.*\|\s*$/.test(line)) {
          if (!table) { table = el('pre'); box.appendChild(table); }
          table.textContent += (table.textContent ? '\n' : '') + line.trim();
          return;
        }
        table = null;
        var h = line.match(/^\s*#{1,6}\s+(.*)$/), b = line.match(/^\s*[-*•]\s+(.*)$/);
        var n = el(h ? 'h5' : 'div', h ? '' : 'para' + (b ? ' bullet-para' : ''));
        n.innerHTML = inline(h ? h[1] : b ? b[1] : line) || '&nbsp;';
        box.appendChild(n);
      });
    });
  }

  /* ------------------------------------------------ tool calls */
  function parseArgs(args) {
    if (args && typeof args === 'object') return { o: args, cut: false };
    var raw = String(args || '');
    try { return { o: JSON.parse(raw), cut: false }; } catch (e) {}
    var o = {}, re = /"(command|query|url|path|prompt|text)"\s*:\s*"((?:\\.|[^"\\])*)/g, m;
    while ((m = re.exec(raw))) {
      o[m[1]] = m[2].replace(/\\(n|t|"|\\)/g, function (_, c) { return c === 'n' ? '\n' : c === 't' ? '\t' : c; });
    }
    return { o: o, cut: true };
  }

  /* file writes the shell really performs: heredoc redirects */
  function heredocs(cmd) {
    var files = [], rest = [], lines = cmd.split('\n');
    for (var i = 0; i < lines.length; i++) {
      var m = lines[i].match(/^(.*?)\b(cat|tee)\b([^<\n]*)<<-?\s*(['"]?)([A-Za-z_]\w*)\4(.*)$/);
      var target = null, append = false;
      if (m) {
        var around = m[3] + ' ' + m[6];
        var r = around.match(/(>>?)\s*(['"]?)([^\s'"<>|;&]+)\2/);
        if (r) { target = r[3]; append = r[1] === '>>'; }
        else if (m[2] === 'tee') { var t = m[3].trim().split(/\s+/); target = t[t.length - 1]; append = /(^|\s)-a(\s|$)/.test(m[3]); }
      }
      if (!target) { rest.push(lines[i]); continue; }
      var body = [];
      for (i++; i < lines.length && lines[i].trim() !== m[5]; i++) body.push(lines[i]);
      files.push({ path: target, mode: append ? 'edit' : 'write', body: body.join('\n'), closed: i < lines.length });
      if (m[1].trim()) rest.push(m[1].replace(/&&\s*$/, ''));
    }
    var left = rest.join('\n').trim();
    if (/^(mkdir\s+-p\s+\S+\s*)?(&&|;)?$/.test(left)) left = '';
    return { files: files, rest: files.length ? left : cmd };
  }

  /* commands that only read files → the eye + ✓ list */
  function reads(cmd) {
    var out_ = [], parts = cmd.split(/\s*(?:&&|;|\n)\s*/).filter(Boolean);
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      if (/^(cd\s|echo\s+[^>|]*$)/.test(p)) continue;
      var m = p.match(/^(?:cat|head|tail|nl|sed\s+-n\s+\S+)((?:\s+-[A-Za-z]+(?:\s+\d+)?|\s+-\d+)*)\s+([^|<>$`*]+)$/);
      if (!m) return [];
      m[2].trim().split(/\s+/).forEach(function (f) { out_.push(f.replace(/^['"]|['"]$/g, '')); });
    }
    return out_;
  }

  function toolRow(R, s, glyph, label, meta) {
    var tid = id(R);
    s.used = true; s.tools++; R.tools++;
    out('tool.add', { id: tid, stageId: s.id, glyph: glyph, label: label });
    out('tool.state', { id: tid, state: 'running', meta: meta || '' });
    return tid;
  }

  function call(R, name, args) {
    closeThought(R); closeAnswer(R);
    var a = parseArgs(args), o = a.o;
    var c = { name: name, at: R.last, cut: a.cut, ids: [], files: [], done: false, filled: false };
    R.calls.push(c);
    if (name === 'ask_user') { c.done = c.filled = true; now('Waiting for your answer', '', false); return; }
    var s = stage(R, 'gather');

    if (name === 'run_command') {
      var cmd = String(o.command || '');
      var list = a.cut ? [] : reads(cmd);
      var h = heredocs(cmd);
      if (list.length) {
        c.read = id(R); s.used = true; s.tools++; R.tools++;
        out('read.start', { id: c.read, stageId: s.id });
        list.forEach(function (p) { out('read.file', { id: c.read, path: p }); });
        R.log.push('read ' + list.join(', '));
        now('Gathering information · reading ' + base(list[list.length - 1]), list.length + ' file' + (list.length === 1 ? '' : 's'));
        return;
      }
      h.files.forEach(function (f) {
        var fid = id(R);
        s.used = true; s.files++; R.tools++;
        var name_ = base(f.path);
        out('file.heads', { id: id(R), stageId: s.id, text: (f.mode === 'edit' ? 'Appending to ' : 'Writing ') + '`' + f.path + '` in this chat’s workspace.' });
        out('file.start', { id: fid, stageId: s.id, name: name_, mode: f.mode });
        out('file.delta', { id: fid, text: f.body + (a.cut && !f.closed ? '\n… preview cut off by the engine' : '') });
        c.files.push({ id: fid, path: f.path, mode: f.mode });
        now('Writing · checkpoint + ' + name_, 'streaming file');
      });
      if (h.rest) {
        c.row = toolRow(R, s, 'bash', 'Running command', '');
        c.cmd = id(R);
        out('cmd.start', { id: c.cmd, stageId: s.id, toolId: c.row });
        h.rest.split('\n').slice(0, 60).forEach(function (line, i) {
          out('cmd.line', { toolId: c.row, kind: 'in', text: (i ? '  ' : '$ ') + line });
        });
        if (a.cut) out('cmd.line', { toolId: c.row, kind: 'out', text: '… command cut off by the engine' });
        R.log.push('ran `' + clip(h.rest, 70) + '`');
        now('Gathering information · running command', 'command ' + R.tools);
      }
      return;
    }

    if (name === 'web_search') {
      c.row = toolRow(R, s, 'search', 'Searching the web');
      c.search = id(R); c.query = o.query || o.q || '';
      out('websearch.start', { id: c.search, toolId: c.row, query: c.query });
      R.log.push('searched “' + clip(c.query, 60) + '”');
      now('Gathering information · web search: ' + clip(c.query, 48));
      return;
    }
    var what = o.url || o.path || o.prompt || o.text || o.query || '';
    var labels = { fetch_page: 'Fetching page', crawl_site: 'Crawling site', browser: 'Using the browser',
      list_files: 'Listing files', package_files: 'Packaging files', generate_image: 'Generating image',
      generate_voice: 'Generating voice' };
    var label = labels[name] || name.replace(/_/g, ' ');
    c.row = toolRow(R, s, name === 'list_files' ? 'eye' : 'tools', label, clip(what, 34));
    c.what = what;
    R.log.push(label.toLowerCase() + (what ? ' — ' + clip(what, 60) : ''));
    now('Gathering information · ' + label.toLowerCase() + (what ? ' ' + clip(what, 40) : ''));
  }

  function settle(R, c, ok, message) {
    if (c.done) return;
    c.done = true;
    var took = dur(R.last - c.at);
    if (c.read) out('read.done', { id: c.read, dur: took });
    c.files.forEach(function (f) {
      out('file.done', { id: f.id });
      if (ok) R.files.push((f.mode === 'edit' ? 'appended `' : 'written `') + f.path + '`');
    });
    if (c.row) {
      if (ok) {
        out('tool.state', { id: c.row, state: 'done', dur: took,
          label: c.cmd ? 'Ran command' : c.search ? 'Searched the web' : undefined });
        if (c.cmd) out('cmd.done', { id: c.cmd, message: 'done' });
      } else fail(R, c, message);
    }
  }
  function fail(R, c, message) {
    R.errors.push(c.name + ': ' + clip(message || 'failed', 90));
    if (c.read) later(function () { var t = tools.get(c.read); if (t) t.row.classList.add('err'); });
    if (c.row) {
      out('tool.error', { id: c.row, message: clip(message || 'The tool reported a failure.', 220) });
      if (c.cmd) out('cmd.error', { id: c.cmd });
    }
  }

  function returned(R, name, chars) {           /* "↳ name returned N chars" */
    var c = R.calls.find(function (x) { return x.name === name && !x.done; });
    if (!c) return;
    if (c.row && !c.search && !c.cmd) out('tool.state', { id: c.row, state: 'running', meta: chars + ' chars' });
    settle(R, c, true);
  }

  function result(R, name, ok, raw) {           /* real tool output */
    var c = R.calls.find(function (x) { return x.name === name && !x.filled; });
    if (!c) return;
    c.filled = true;
    raw = String(raw || '');
    var wasDone = c.done;
    if (!ok) {
      if (wasDone) { R.files = R.files.filter(function (f) { return !c.files.some(function (x) { return f.indexOf('`' + x.path + '`') >= 0; }); }); fail(R, c, raw); }
      else settle(R, c, false, raw);
    }
    if (c.cmd && raw.trim()) {
      var lines = raw.replace(/\s+$/, '').split('\n');
      lines.slice(0, 200).forEach(function (line) { out('cmd.line', { toolId: c.row, kind: ok ? 'out' : 'err', text: line }); });
      if (lines.length > 200) out('cmd.line', { toolId: c.row, kind: 'out', text: '… ' + (lines.length - 200) + ' more lines' });
    }
    if (c.search) {
      var urls = (raw.match(/https?:\/\/[^\s"'<>)\]]+/g) || []).filter(function (u, i, all) { return all.indexOf(u) === i; }).slice(0, 8);
      out('websearch.done', { toolId: c.row, id: c.search, url: urls[0] || 'no link returned', results: urls.length || null });
      urls.slice(1).forEach(function (u) {
        var sid = id(R);
        out('websearch.start', { id: sid, toolId: c.row, query: u.split('/')[2] });
        out('websearch.done', { id: sid, toolId: c.row, url: u });
      });
      if (urls.length) later(function () { var t = tools.get(c.row); if (t) t.metaEl.textContent = urls.length + ' sources'; });
      out('tool.state', { id: c.row, state: ok ? 'done' : 'running', label: 'Searched the web' });
    }
    if (ok) settle(R, c, true);
  }

  /* kernel operational lines; anything else is the model's own reasoning */
  function think(R, text) {
    var t = text.trim(), m;
    if ((m = t.match(/agent step (\d+)/)) && t.indexOf('⚙') === 0) {
      R.step = +m[1];
      now(R.step === 1 ? 'Understanding the task · thinking' : 'Working · agent step ' + R.step, 'step ' + R.step);
    } else if (t === '⏳') {
      /* heartbeat */
    } else if (t === '🧠') {
      now('Understanding the task · thinking', R.step ? 'step ' + R.step : '');
    } else if (t.indexOf('✅') === 0) {
      now('Checking the result');
    } else if (t.indexOf('engine is starting') === 0) {
      now(clip(t, 70));
    } else if (t.indexOf('🛠') === 0) {
      if ((m = t.match(/^🛠️?\s*([\w.:-]+)\(([\s\S]*?)\)?$/))) call(R, m[1], m[2]);
    } else if (t.indexOf('↳') === 0) {
      if ((m = t.match(/^↳\s*([\w.:-]+) returned (\d+)/))) returned(R, m[1], m[2]);
    } else if (t) {
      lateReason(R, t);
    }
  }

  /* ------------------------------------------------ media, errors, end */
  function media(R, f) {
    later(function () {
      var box = el('div', 'media');
      var m = el(f.kind === 'audio' || f.kind === 'voice' ? 'audio' : 'img');
      m.src = f.url; if (m.tagName === 'AUDIO') m.controls = true;
      var acts = el('div', 'turn-actions');
      [['↓ Save', 'save'], ['Open', 'openUrl']].forEach(function (p) {
        var b = el('span', '', p[0]);
        b.onclick = function () { Native[p[1]] && Native[p[1]](f.url); };
        acts.appendChild(b);
      });
      box.appendChild(m); box.appendChild(acts);
      var st = R.stage && stages.get(R.stage.id);
      (st && R.stage.kind === 'write' ? st.inner : transcript()).appendChild(box);
    });
  }

  function connError(R, title, message, detail) {
    var s = R.stage || stage(R, 'write');
    s.used = true;
    var cid = id(R);
    out('conn.error', { id: cid, stageId: s.id, name: title, message: message, detail: detail });
    later(function () {
      var e = conns.get(cid);
      if (e) e.querySelector('.eb-retry').setAttribute('data-key', R.key);
    });
    return cid;
  }

  function end(R, f) {
    if (R.ended) return;
    var ok = f.status === 'ok';
    closeThought(R);
    if (!R.answers.length && f.content) delta(R, f.content);
    R.calls.forEach(function (c) {
      if (!c.done) settle(R, c, ok, f.status === 'stopped' ? 'Stopped before it finished.' : 'No result was received.');
    });
    if (R.conn) { if (ok) out('conn.done', { id: R.conn, text: 'Reconnected — the task continued' }); R.conn = null; }
    if (f.status === 'error') {
      R.errors.push(clip(f.error, 120));
      connError(R, f.source || 'Aether', 'could not finish this request.', f.error);
    }
    var where = R.stage;
    closeStage(R);
    if (f.status === 'error' && where) later(function () { var st = stages.get(where.id); if (st) { st.card.style.display = ''; st.card.classList.remove('collapsed'); } });
    var total = dur(R.last - R.t0);
    var outcome = ok ? 'Finished' : f.status === 'stopped' ? 'Stopped before finishing' : 'Did not finish';
    if (R.tools) {
      var sid = id(R), list = function (a) { return a.map(function (x) { return '- ' + x; }).join('\n'); };
      out('summary.start', { id: sid });
      if (R.log.length) out('summary.section', { id: sid, title: 'What I did', body: list(R.log.slice(-12)) });
      if (R.errors.length) out('summary.section', { id: sid, title: 'Errors and retries', body: list(R.errors.slice(-6)) });
      if (R.files.length) out('summary.section', { id: sid, title: 'Files', body: list(R.files) });
      out('summary.section', { id: sid, title: 'Outcome', body: outcome + (total ? ' in ' + total : '') + (f.model ? ' · ' + f.model : '') + '.' });
    }
    R.ended = true;
    now(ok ? 'Run complete' : outcome, total, false);
    later(function () {
      var acts = el('div', 'turn-actions');
      var copy = el('span', '', 'Copy'), retry = el('span', '', 'Retry');
      copy.onclick = function () { Native.copy && Native.copy(R.key); };
      retry.onclick = function () { Native.retry && Native.retry(R.key); };
      acts.appendChild(copy); acts.appendChild(retry);
      if (f.model) acts.appendChild(el('i', '', f.model + (total ? ' · ' + total : '')));
      transcript().appendChild(acts);
    });
  }

  function fact(key, f) {
    var R = run(key);
    if (f.at) R.last = f.at;
    if (!R.t0) R.t0 = R.last;
    if (R.conn && (f.t === 'delta' || f.t === 'think' || f.t === 'call' || f.t === 'reason')) {
      out('conn.done', { id: R.conn, text: 'Reconnected — the task continued' }); R.conn = null;
    }
    switch (f.t) {
      case 'begin': stage(R, 'understand').used = true; now('Starting the run'); break;
      case 'reason': R.liveReason = true; reason(R, f.text); break;
      case 'think': think(R, f.text); break;
      case 'call': call(R, f.name, f.args); break;
      case 'result': result(R, f.tool, f.ok !== false, f.raw); break;
      case 'delta': delta(R, f.text); break;
      case 'media': media(R, f); break;
      case 'notice': later(function () {
        var st = R.stage && stages.get(R.stage.id);
        (st ? st.inner : transcript()).appendChild(el('div', 'row-detail', f.text));
      }); break;
      case 'approval': now('Waiting for your approval to run a command', '', false); break;
      case 'approved': now(f.ok ? 'Command approved' : 'Command denied'); if (!f.ok) R.errors.push('A command was denied and not executed.'); break;
      case 'question': now('Waiting for your answer', '', false); break;
      case 'failover':
        R.conn = connError(R, 'Connection', 'dropped.', f.reason);
        out('conn.retry', { id: R.conn });
        R.liveReason = false;
        now('Continuing on another engine');
        break;
      case 'end': end(R, f); break;
    }
  }

  function user(text, attachments) {
    later(function () {
      var w = el('div', 'user-wrap'), card = el('div', 'user-card', text);
      (attachments || []).forEach(function (a) { card.appendChild(el('div', 'att', a)); });
      w.appendChild(card); w.appendChild(el('div', 'user-you', 'You'));
      transcript().appendChild(w);
    });
    Scroller.setFollow(true);
    if (Scroller.wake) Scroller.wake();
  }

  function clear() {
    Q.length = 0; runs = {};
    resetAll();
    document.body.classList.add('idle');
  }

  /* The single entry point the app calls. A list is applied in one pass;
     history is rendered instantly, live events glide. */
  window.AetherApp = {
    apply: function (ops) {
      ops.forEach(function (op) {
        var was = instant;
        instant = !!op.instant || document.documentElement.classList.contains('still');
        if (op.op === 'clear') clear();
        else if (op.op === 'user') user(op.text, op.attachments);
        else if (op.op === 'fact') fact(op.key, op.fact);
        else if (op.op === 'prefs') {
          document.documentElement.classList.toggle('light', !!op.light);
          document.documentElement.classList.toggle('noactivity', !op.activity);
          document.documentElement.classList.toggle('still', !op.animations);
          Scroller.lerp = op.animations ? 0.085 : 1;
        }
        if (instant && op.op !== 'prefs') flush();
        instant = was;
      });
    }
  };

  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t.classList && t.classList.contains('eb-retry') && t.dataset.key) { Native.retry && Native.retry(t.dataset.key); return; }
    if (t.classList && t.classList.contains('em-retry')) {
      var turn = t.closest('.stage-card');
      var n = turn && turn.nextElementSibling;
      while (n && !n.classList.contains('turn-actions')) n = n.nextElementSibling;
      if (n) n.children[1].click();
      return;
    }
    var a = t.closest && t.closest('a[href]');
    if (a) { e.preventDefault(); Native.openUrl && Native.openUrl(a.href); }
  }, true);

  function ready() {
    document.body.classList.add('idle');
    if (Native.ready) Native.ready();
  }
  /* registered after the engine's own boot(), so it runs after it */
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready);
  else ready();
})();
