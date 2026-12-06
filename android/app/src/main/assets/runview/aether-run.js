'use strict';
/* ================================================================
   AETHER RUN ANIMATIONS — activity-driven engine (v3)
   ---------------------------------------------------------------
   HARD RULES (user requirements):
   1. EVERY visual change is a reaction to a RunBus event. In the
      live app the same events come from the agent runtime itself:
      thought deltas = the model's ACTUAL thought stream (verbatim,
      unedited — the engine only ever appends), tool lifecycle =
      tool callbacks, cmd.line = real command stdout, answer.delta
      = the answer stream. This demo feeds the identical event
      stream from a scripted scenario so the behavior can be
      reviewed before it ships.
   2. THOUGHTS ARE NEVER DISCARDED (user clarification 2026-12-05).
      The model thinks for as long as it needs — any duration — and
      the thought CLOSES cleanly when it finishes: the stream
      solidifies, the tail dot stops, and the header reports
      "Thought for N seconds". No discard state exists anywhere.
   3. FILE WORK streams exactly like a thought loads (same mono
      stream + faded tail reveal), then PACKS into a card with the
      file name on top of it when the write/edit completes.
   4. AUTO-FOLLOW. The transcript eases forward (rAF lerp) toward
      the live edge so the current work is always on screen — the
      user never scrolls to find the run. Scrolling up pauses the
      follow; "Jump to live" resumes it.
   ================================================================ */

/* ---------------- tiny utils ---------------- */
const $  = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
/* bold **x** + inline code chips `x` — same inline vocabulary the
   video uses inside mono streams and answers */
function fmt(s) {
  let t = esc(s);
  t = t.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  t = t.replace(/`([^`]+)`/g, '<span class="code">$1</span>');
  return t;
}

/* ---------------- RunBus: the single source of truth ---------------- */
const RunBus = {
  _map: {},
  on(type, fn) { (this._map[type] = this._map[type] || []).push(fn); },
  emit(ev) { (this._map[ev.type] || []).forEach(fn => fn(ev)); }
};

/* ---------------- virtual-clock scheduler (speed-aware) ---------------- */
const Sched = {
  queue: [], vt: 0, speed: 1, last: 0, timer: null, running: false,
  load(queue) { this.queue = queue.slice().sort((a, b) => a.at - b.at); },
  start() {
    this.vt = 0; this.last = performance.now(); this.running = true;
    clearTimeout(this.timer); this._tick();
  },
  setSpeed(s) { this.speed = s; },
  stop() { this.running = false; clearTimeout(this.timer); },
  _tick() {
    if (!this.running) return;
    const now = performance.now();
    this.vt += (now - this.last) / 1000 * this.speed;
    this.last = now;
    while (this.queue.length && this.queue[0].at <= this.vt) {
      RunBus.emit(this.queue[0].ev);
      this.queue.shift();
    }
    if (this.queue.length) this.timer = setTimeout(() => this._tick(), 70);
  }
};

/* ---------------- auto-follow scroller (gradual + smooth) ---------------- */
const Scroller = {
  el: null, pill: null, follow: true,
  lerp: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0.085,
  init(el, pill) {
    this.el = el; this.pill = pill;
    el.style.scrollBehavior = 'auto'; /* the lerp owns scrolling now */
    const pause = () => this.setFollow(false);
    el.addEventListener('wheel', pause, { passive: true });
    el.addEventListener('touchmove', pause, { passive: true });
    el.addEventListener('keydown', e => {
      if (['ArrowUp', 'PageUp', 'Home', ' '].includes(e.key)) pause();
    });
    el.addEventListener('scroll', () => {
      if (this.el.scrollTop >= this.maxY() - 6) this.setFollow(true);
    });
    pill.addEventListener('click', () => this.setFollow(true));
    const step = () => {
      if (this.follow) {
        const d = this.maxY() - this.el.scrollTop;
        if (d > 0.5) this.el.scrollTop += d * this.lerp;
      }
      requestAnimationFrame(step);
    };
    step();
  },
  maxY() { return this.el.scrollHeight - this.el.clientHeight; },
  setFollow(v) {
    this.follow = v;
    this.pill.classList.toggle('hidden', v);
  }
};

/* ---------------- line-block streaming with the faded tail ----------------
   Fresh lines land at the bottom translucent (~38%) and solidify as
   newer lines push them up — the video's reveal, preserved. */
function tailCls(i, n) {
  const fromEnd = n - 1 - i;
  return fromEnd === 0 ? ' tail-soft' : fromEnd === 1 ? ' t2' : fromEnd === 2 ? ' t3' : '';
}

function parseBlocks(buf) {
  const out = [];
  for (const ln of buf.split('\n')) {
    const isBullet = /^\s*[-•]\s+/.test(ln);
    const txt = isBullet ? ln.replace(/^\s*[-•]\s+/, '') : ln;
    if (isBullet && out.length && out[out.length - 1].bullet) {
      out[out.length - 1].text += '\n' + txt;
    } else {
      out.push({ bullet: isBullet, text: txt });
    }
  }
  out.forEach(b => { b.html = fmt(b.text); });
  return out;
}

function syncBlocks(container, blocks, baseCls) {
  while (container.children.length > blocks.length) container.removeChild(container.lastChild);
  blocks.forEach((b, i) => {
    let node = container.children[i];
    if (!node) { node = document.createElement('div'); container.appendChild(node); }
    if (node.dataset.h !== b.html) {
      node.innerHTML = b.html || '&nbsp;';
      node.dataset.h = b.html;
    }
    node.className = baseCls + (b.bullet ? ' bullet-para' : '') + tailCls(i, blocks.length);
  });
}

/* ---------------- renderer state ---------------- */
const stages = new Map();  /* id -> {card, inner, subEl, metaEl} */
const streams = new Map(); /* thought id -> {el, body, dot, buf, stageId} */
const files = new Map();   /* file id -> {el, body, dot, buf, name, mode, stageId} */
const answers = new Map(); /* answer id -> {el, body, buf} */
const tools = new Map();   /* tool id -> {row, labelEl, metaEl, durEl, cmd, cmdBody} */

/* ---------------- stage cards ---------------- */
const STAGE_ICON = {
  understand: `<svg viewBox="0 0 24 24" fill="none" stroke="#6FA8FF" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3l2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4z"/></svg>`,
  write: `<svg viewBox="0 0 24 24" fill="none" stroke="#6FA8FF" stroke-width="2" stroke-linecap="round"><path d="M5 14v-4M10 17V7M15 20V4M20 14v-4"/></svg>`,
  gather: `<svg viewBox="0 0 24 24" fill="none" stroke="#6FA8FF" stroke-width="1.9" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>`,
};
const CHEV = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg>`;
const GLYPH = {
  tools: `<svg viewBox="0 0 24 24" fill="none" stroke="#6FA8FF" stroke-width="1.8"><rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/></svg>`,
  bolt: `<svg viewBox="0 0 24 24" fill="#3ECF8E"><path d="M13 2L4 14h6l-1 8 9-12h-6z"/></svg>`,
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="#6FA8FF" stroke-width="1.9" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg>`,
  bash: `<span style="font-family:var(--a-mono);font-size:13px;color:#6FA8FF">&gt;‿</span>`,
  eye: `<svg viewBox="0 0 24 24" fill="none" stroke="#6FA8FF" stroke-width="1.8"><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/></svg>`,
};
const EYE_MARK = `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="#6FA8FF" stroke-width="2"><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.6"/></svg>`;

RunBus.on('stage.open', ev => {
  const card = document.createElement('div');
  card.className = 'stage-card live';
  card.innerHTML = `
    <div class="stage-head">
      <div class="stage-tile">${STAGE_ICON[ev.kind]}</div>
      <div class="stage-text"><div class="stage-title">${esc(ev.title)}</div><div class="stage-sub">${ev.sub ? esc(ev.sub) : ''}</div></div>
      <div class="stage-right"><span class="stage-meta">${ev.meta ? esc(ev.meta) : ''}</span><span class="stage-dot"></span><span class="stage-chev">${CHEV}</span></div>
    </div>
    <div class="stage-body"><div class="inner"></div></div>`;
  card.querySelector('.stage-head').addEventListener('click', () => card.classList.toggle('collapsed'));
  $('#transcript').appendChild(card);
  stages.set(ev.id, {
    card,
    inner: card.querySelector('.inner'),
    subEl: card.querySelector('.stage-sub'),
    metaEl: card.querySelector('.stage-meta'),
    title: ev.title, kind: ev.kind
  });
});

RunBus.on('stage.meta', ev => {
  const st = stages.get(ev.id); if (!st) return;
  if (ev.sub != null) st.subEl.textContent = ev.sub;
  if (ev.meta != null) st.metaEl.textContent = ev.meta;
});

/* close = finished (green dot). Activity stages fold to one row so the run
   stays tight — but WRITE stages never auto-collapse: the agent's write-up
   and heads-ups stay open; only the user may collapse them (2026-12-05). */
RunBus.on('stage.close', ev => {
  const st = stages.get(ev.id); if (!st) return;
  st.card.classList.remove('live');
  st.card.classList.add('done');
  if (st.kind !== 'write') st.card.classList.add('collapsed');
  if (ev.sub != null) st.subEl.textContent = ev.sub;
  if (ev.meta != null) st.metaEl.textContent = ev.meta;
});

/* ---------------- thoughts: verbatim stream, CLOSES on finish ----------------
   A thought is NEVER discarded (user rule): the model thinks for any
   duration and the thought closes cleanly when it finishes — the
   stream solidifies, the tail dot stops, and the meta reports
   "Thought for N seconds". */
RunBus.on('thought.start', ev => {
  const st = stages.get(ev.stageId); if (!st) return;
  const el = document.createElement('div');
  el.className = 'think';
  el.innerHTML = `<div class="think-head">Thinking…</div><div class="think-body"></div><div class="stream-dot"></div>`;
  st.inner.appendChild(el);
  streams.set(ev.id, {
    el,
    body: el.querySelector('.think-body'),
    dot: el.querySelector('.stream-dot'),
    buf: '', stageId: ev.stageId
  });
});

RunBus.on('thought.delta', ev => {
  const s = streams.get(ev.id);
  if (!s) return;
  s.buf += ev.text;
  syncBlocks(s.body, parseBlocks(s.buf), 'ln');
});

RunBus.on('thought.done', ev => {
  const s = streams.get(ev.id); if (!s) return;
  s.dot.classList.add('gone'); /* thinking finished — animation stops */
  solidify(s.body);
  const st = stages.get(s.stageId);
  if (st) st.metaEl.textContent = `Thought for ${ev.seconds} seconds`;
});

/* when a stream ends, its faded tail must read as finished text */
function solidify(container) {
  Array.from(container.querySelectorAll('.ln, .para')).forEach(n => {
    n.className = n.className.replace(/\b(tail-soft|t2|t3)\b/g, '').replace(/\s+/g, ' ').trim();
  });
}

/* ---------------- answers ---------------- */
RunBus.on('answer.start', ev => {
  const st = stages.get(ev.stageId); if (!st) return;
  const el = document.createElement('div');
  el.className = 'answer';
  st.inner.appendChild(el);
  answers.set(ev.id, { el, buf: '' });
});

RunBus.on('answer.delta', ev => {
  const a = answers.get(ev.id); if (!a) return;
  a.buf += ev.text;
  syncBlocks(a.el, parseBlocks(a.buf), 'para');
});

RunBus.on('answer.done', ev => {
  const a = answers.get(ev.id); if (!a) return;
  solidify(a.el);
});

/* ---------------- file writes/edits: stream like thinking, then PACK ----------------
   (user rule 2026-12-05) While the agent writes/edits a file, the content
   streams EXACTLY like a thought loads (mono + faded tail + tail dot).
   When it completes the stream PACKS: the same content is wrapped in a
   card with the FILE NAME ON TOP, compact by default, expandable on tap. */
RunBus.on('file.start', ev => {
  const st = stages.get(ev.stageId); if (!st) return;
  const el = document.createElement('div');
  el.className = 'think file-live';
  el.innerHTML = `<div class="think-body"></div><div class="stream-dot"></div>`;
  st.inner.appendChild(el);
  files.set(ev.id, {
    el,
    body: el.querySelector('.think-body'),
    dot: el.querySelector('.stream-dot'),
    buf: '', name: ev.name, mode: ev.mode || 'write', stageId: ev.stageId
  });
});

RunBus.on('file.delta', ev => {
  const f = files.get(ev.id); if (!f) return;
  f.buf += ev.text;
  syncBlocks(f.body, parseBlocks(f.buf), 'ln');
});

RunBus.on('file.done', ev => {
  const f = files.get(ev.id); if (!f) return;
  f.dot.classList.add('gone');
  solidify(f.body);
  const content = f.body; /* the streamed nodes are kept verbatim */
  f.el.className = 'file-card packed'; /* v3.5 — collapses after writing; the heads-up stays open */
  f.el.innerHTML = `
    <div class="file-head">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6FA8FF" stroke-width="1.8" stroke-linejoin="round"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/></svg>
      <span class="file-name"></span>
      <span class="grow"></span>
      <span class="file-meta"></span>
      <span class="chev">${CHEV}</span>
    </div>
    <div class="file-body"></div>`;
  f.el.querySelector('.file-name').textContent = f.name; /* name on top, verbatim */
  const lines = f.buf ? f.buf.split('\n').length : 0;
  f.el.querySelector('.file-meta').textContent =
    (f.mode === 'edit' ? 'edited · ' : 'written · ') + lines + ' lines';
  f.el.querySelector('.file-body').appendChild(content);
  f.el.querySelector('.file-head').addEventListener('click', () => {
    f.el.classList.toggle('open');
  });
});

/* ---------------- heads-up checkpoints: written separately, left OPEN ----------------
   (user rule 2026-12-05) Wherever the agent writes or edits a file it writes
   a heads-up checkpoint FIRST — a separate element that stays OPEN. Only the
   user may collapse it; the engine never does. */
const heads = new Map(); /* id -> heads-up element */
RunBus.on('file.heads', ev => {
  const st = stages.get(ev.stageId); if (!st) return;
  const el = document.createElement('div');
  el.className = 'heads-up open';
  el.innerHTML = `
    <span class="hu-chip">Checkpoint</span>
    <div class="hu-text"></div>
    <button class="hu-chev chev" type="button">${CHEV}</button>`;
  el.querySelector('.hu-text').innerHTML = fmt(ev.text);
  el.querySelector('.hu-chev').addEventListener('click', () => {
    el.classList.toggle('open');
    el.classList.toggle('collapsed');
  });
  st.inner.appendChild(el);
  heads.set(ev.id, el);
});

/* ---------------- total task summary: structured, NEVER collapsible ----------------
   (user rule 2026-12-05) At the end of the run a structured, easy-to-read
   summary of the whole job is written. No chevron — it is always visible. */
const summaries = new Map(); /* id -> summary card */
RunBus.on('summary.start', ev => {
  const card = document.createElement('div');
  card.className = 'summary-block'; /* v3.5 — on the ground of Aether, no banner */
  card.innerHTML = `
    <div class="sum-head">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#6FA8FF" stroke-width="1.8" stroke-linecap="round"><path d="M8 6h12M8 12h12M8 18h12"/><path d="M3.5 6l1.2 1.2L7 5"/><path d="M3.5 12l1.2 1.2L7 11"/><path d="M3.5 18l1.2 1.2L7 17"/></svg>
      <div class="sum-title">Task summary</div>
    </div>`;
  $('#transcript').appendChild(card);
  summaries.set(ev.id, card);
});

RunBus.on('summary.section', ev => {
  const card = summaries.get(ev.id); if (!card) return;
  const sec = document.createElement('div');
  sec.className = 'sum-sec';
  const h = document.createElement('h4');
  h.textContent = ev.title;
  sec.appendChild(h);
  const body = document.createElement('div');
  body.className = 'answer sum-body';
  parseBlocks(ev.body).forEach(b => {
    const n = document.createElement('div');
    n.className = 'para' + (b.bullet ? ' bullet-para' : '');
    n.innerHTML = b.html || '&nbsp;';
    body.appendChild(n);
  });
  sec.appendChild(body);
  card.appendChild(sec);
});

/* ---------------- tool rows (4-state machine) ---------------- */
RunBus.on('tool.add', ev => {
  const st = stages.get(ev.stageId); if (!st) return;
  let wrap = st.inner.querySelector('.tool-rows');
  if (!wrap) { wrap = document.createElement('div'); wrap.className = 'tool-rows'; st.inner.appendChild(wrap); }
  const item = document.createElement('div');
  item.className = 'tool-item';
  const row = document.createElement('div');
  row.className = 'tool-row loading' + (ev.nested ? ' nested' : '');
  row.innerHTML = `
    <span class="glyph">${GLYPH[ev.glyph] || GLYPH.tools}</span>
    <span class="label">${fmt(ev.label)}</span>
    <span class="grow"></span>
    <span class="meta"></span><span class="dur"></span>
    <span class="chev">${CHEV}</span>`;
  item.appendChild(row);
  const kids = document.createElement('div');
  kids.className = 'row-kids';
  item.appendChild(kids);
  wrap.appendChild(item);
  tools.set(ev.id, {
    row, item, kids,
    labelEl: row.querySelector('.label'),
    metaEl: row.querySelector('.meta'),
    durEl: row.querySelector('.dur'),
    cmd: null, cmdBody: null,
    searchEls: new Map(), detail: null, wired: false
  });
  makeRowToggleable(ev.id);
});

/* Every "▾" works: opens the row's expandable area — the web-search
   URL list, the COMMAND card, or a one-line status detail. */
function makeRowToggleable(toolId) {
  const t = tools.get(toolId);
  if (!t || t.wired) return;
  t.wired = true;
  t.row.classList.add('toggle');
  t.row.setAttribute('aria-expanded', 'false');
  t.row.addEventListener('click', () => {
    const open = t.item.classList.toggle('open');
    t.row.classList.toggle('open', open);
    t.row.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open && !t.kids.children.length && !t.cmd && !t.searchEls.size) {
      t.detail = document.createElement('div');
      t.detail.className = 'row-detail';
      t.kids.appendChild(t.detail);
    }
    if (t.detail) {
      t.detail.textContent = [t.labelEl.textContent, t.metaEl.textContent, t.durEl.textContent]
        .filter(Boolean).join(' · ');
    }
  });
}

RunBus.on('tool.state', ev => {
  const t = tools.get(ev.id); if (!t || !t.row) return;
  t.row.classList.remove('loading', 'running', 'done');
  t.row.classList.add(ev.state);
  if (ev.label != null) t.labelEl.innerHTML = fmt(ev.label);
  if (ev.meta != null) t.metaEl.textContent = ev.meta;
  if (ev.dur != null) t.durEl.textContent = ev.dur;
});

/* ---------------- web searches: live URL list under the row's ▾ ----------------
   Any number of searches; each entry streams in as "searching…" and
   resolves to a real URL when the agent gets its results. */
RunBus.on('websearch.start', ev => {
  const t = tools.get(ev.toolId); if (!t || !t.kids) return;
  const item = document.createElement('div');
  item.className = 'search-item pending';
  item.innerHTML = `<span class="s-dot"></span><div class="s-text"><div class="s-query"></div><div class="s-url"></div></div><span class="s-status"></span>`;
  item.querySelector('.s-query').textContent = ev.query;
  item.querySelector('.s-status').textContent = 'searching…';
  t.kids.appendChild(item);
  t.searchEls.set(ev.id, item);
  const n = t.searchEls.size;
  t.metaEl.textContent = n + (n === 1 ? ' search' : ' searches');
  t.labelEl.innerHTML = fmt('Searching the web');
  t.row.classList.remove('loading', 'done');
  t.row.classList.add('running');
  makeRowToggleable(ev.toolId);
});

RunBus.on('websearch.done', ev => {
  const t = tools.get(ev.toolId); if (!t) return;
  const item = t.searchEls.get(ev.id); if (!item) return;
  item.classList.remove('pending');
  const urlWrap = item.querySelector('.s-url');
  urlWrap.innerHTML = '';
  /* hardening: only real http(s) URLs become links */
  if (/^https?:\/\//.test(ev.url)) {
    const a = document.createElement('a');
    a.href = ev.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = ev.url.replace(/^https?:\/\//, '');
    urlWrap.appendChild(a);
  } else {
    urlWrap.textContent = String(ev.url);
  }
  item.querySelector('.s-status').textContent =
    ev.results != null ? ev.results + ' results' : '';
});

/* ---------------- reading files: eye task + ✓ list, loads upward ----------------
   (user rule 2026-12-05) The reading task PERSISTS and holds open while the
   agent reads. The list loads upward exactly like the thinking stream (same
   faded-tail reveal); every file already read carries "✓" in front of it,
   and the file currently being read carries the eye mark. */
const reads = new Map(); /* id -> {t, bodyEl, dotEl, entries:[{path, read}]} */

function finalizeRead(r) {
  const last = r.entries[r.entries.length - 1];
  if (last && !last.read) last.read = true;
}

function renderRead(r) {
  const body = r.bodyEl;
  const n = r.entries.length;
  while (body.children.length < n) body.appendChild(document.createElement('div'));
  while (body.children.length > n) body.removeChild(body.lastChild);
  r.entries.forEach((e, i) => {
    const node = body.children[i];
    const html = e.read
      ? `<span class="rd-ok">✓</span><span class="rd-path">${esc(e.path)}</span>`
      : `<span class="rd-eye">${EYE_MARK}</span><span class="rd-path">${esc(e.path)}</span>`;
    if (node.dataset.h !== html) { node.innerHTML = html; node.dataset.h = html; }
    node.className = 'ln rd-line' + tailCls(i, n);
  });
}

RunBus.on('read.start', ev => {
  const st = stages.get(ev.stageId); if (!st) return;
  let wrap = st.inner.querySelector('.tool-rows');
  if (!wrap) { wrap = document.createElement('div'); wrap.className = 'tool-rows'; st.inner.appendChild(wrap); }
  const item = document.createElement('div');
  item.className = 'tool-item open'; /* holds open while reading */
  const row = document.createElement('div');
  row.className = 'tool-row loading toggle open';
  row.innerHTML = `
    <span class="glyph">${GLYPH.eye}</span>
    <span class="label">${fmt('Reading files…')}</span>
    <span class="grow"></span>
    <span class="meta"></span><span class="dur"></span>
    <span class="chev">${CHEV}</span>`;
  item.appendChild(row);
  const kids = document.createElement('div');
  kids.className = 'row-kids';
  const streamEl = document.createElement('div');
  streamEl.className = 'think read-stream';
  streamEl.innerHTML = `<div class="think-body read-list"></div><div class="stream-dot"></div>`;
  kids.appendChild(streamEl);
  item.appendChild(kids);
  wrap.appendChild(item);
  row.setAttribute('aria-expanded', 'true');
  tools.set(ev.id, {
    row, item, kids,
    labelEl: row.querySelector('.label'),
    metaEl: row.querySelector('.meta'),
    durEl: row.querySelector('.dur'),
    cmd: null, cmdBody: null,
    searchEls: new Map(), detail: null, wired: false
  });
  makeRowToggleable(ev.id);
  reads.set(ev.id, {
    t: tools.get(ev.id),
    bodyEl: streamEl.querySelector('.think-body'),
    dotEl: streamEl.querySelector('.stream-dot'),
    entries: []
  });
});

RunBus.on('read.file', ev => {
  const r = reads.get(ev.id); if (!r) return;
  finalizeRead(r); /* the previous file is now read → gets its ✓ */
  r.entries.push({ path: ev.path, read: false });
  renderRead(r);
  r.t.labelEl.innerHTML = fmt('Reading files');
  r.t.row.classList.remove('loading', 'done');
  r.t.row.classList.add('running');
  const n = r.entries.length;
  r.t.metaEl.textContent = n + (n === 1 ? ' file' : ' files');
});

RunBus.on('read.done', ev => {
  const r = reads.get(ev.id); if (!r) return;
  finalizeRead(r); /* the last file gets its ✓ */
  renderRead(r);
  r.dotEl.classList.add('gone');
  r.t.row.classList.remove('loading', 'running');
  r.t.row.classList.add('done');
  r.t.labelEl.innerHTML = fmt('Read files');
  const n = r.entries.length;
  r.t.metaEl.textContent = n + (n === 1 ? ' file' : ' files');
  if (ev.dur != null) r.t.durEl.textContent = ev.dur;
});

/* ---------------- COMMAND card (code running, live stdout) ---------------- */
const cmdCards = new Map(); /* cmd id -> command card */
RunBus.on('cmd.start', ev => {
  const st = stages.get(ev.stageId); if (!st) return;
  const t = tools.get(ev.toolId) || null;
  const card = document.createElement('div');
  card.className = 'cmd-card';
  card.innerHTML = `
    <div class="cmd-head"><span class="k">COMMAND</span>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#8B93A7" stroke-width="1.8"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5h10"/></svg>
    </div>
    <div class="cmd-body"></div>
    <button class="scroll-pill">↓</button>`;
  const host = (t && t.kids) ? t.kids : st.inner;
  host.appendChild(card);
  if (t && t.row) { t.item.classList.add('open'); t.row.classList.add('open'); }
  cmdCards.set(ev.id, card);
  const body = card.querySelector('.cmd-body');
  const pill = card.querySelector('.scroll-pill');
  body.addEventListener('scroll', () => {
    pill.classList.toggle('show', body.scrollTop < body.scrollHeight - body.clientHeight - 8);
  });
  pill.addEventListener('click', () => { body.scrollTop = body.scrollHeight; });
  if (t) { t.cmd = card; t.cmdBody = body; }
  else tools.set('_cmd_' + ev.id, { row: null, cmd: card, cmdBody: body });
});

RunBus.on('cmd.line', ev => {
  let body = null;
  const t = tools.get(ev.toolId);
  if (t && t.cmdBody) body = t.cmdBody;
  if (!body) {
    for (const tt of tools.values()) { if (tt.cmdBody) body = tt.cmdBody; }
  }
  if (!body) return;
  const isPrompt = ev.text.startsWith('$');
  const kind = ev.kind || (isPrompt ? 'in' : (/^\s*===/.test(ev.text) ? 'sep' : 'out'));
  const line = document.createElement('div');
  line.className = 'cl ' + kind;
  line.innerHTML = (isPrompt ? '<span class="prompt">$</span>' : '') + fmt(isPrompt ? ev.text.slice(1) : ev.text);
  body.appendChild(line);
  body.scrollTop = body.scrollHeight;
});

/* ---------------- v3.6 — ERROR HANDLING + RETRY ----------------
   (user rule 2026-12-05) Every failure gets real error UI: the tool row
   turns red with the exact error message and a "Try again" affordance;
   connector rejections ("Supabase rejected this request…") get their own
   red banner like Aether's "Provider error: …" bubbles. When the model
   writes the same command or call again, the SAME row/card/banner shows
   the RETRY live — never a dead error left behind. */
const conns = new Map(); /* conn id -> error banner element */

/* class lookup over real children only (deterministic in any DOM) */
function findCls(node, cls) {
  const arr = node.children;
  for (let i = 0; i < arr.length; i++) {
    if (arr[i].classList && arr[i].classList.contains(cls)) return arr[i];
  }
  return null;
}

RunBus.on('tool.error', ev => {
  const t = tools.get(ev.id); if (!t || !t.row) return;
  t.row.classList.remove('loading', 'running', 'done');
  t.row.classList.add('err');
  if (ev.label != null) t.labelEl.innerHTML = fmt(ev.label);
  t.metaEl.textContent = 'failed';
  t.durEl.textContent = '';
  let msg = findCls(t.item, 'err-msg');
  if (!msg) {
    msg = document.createElement('div');
    msg.className = 'err-msg';
    const tx = document.createElement('span');
    tx.className = 'em-text';
    const rt = document.createElement('span');
    rt.className = 'em-retry';
    rt.textContent = 'Try again';
    msg.appendChild(tx);
    msg.appendChild(rt);
    t.item.appendChild(msg);
  }
  const tx = findCls(msg, 'em-text');
  if (tx) tx.textContent = ev.message || '';
});

RunBus.on('tool.retry', ev => {
  const t = tools.get(ev.id); if (!t || !t.row) return;
  const msg = findCls(t.item, 'err-msg');
  if (msg) t.item.removeChild(msg);
  t.row.classList.remove('err');
  t.row.classList.add('running');
  t.metaEl.textContent = 'retried · running…';
});

RunBus.on('cmd.error', ev => {
  const card = cmdCards.get(ev.id); if (!card) return;
  card.classList.add('failed');
  const head = card.querySelector('.cmd-head');
  if (!head) return;
  let badge = head.querySelector('.c-badge');
  if (!badge) {
    badge = document.createElement('span');
    badge.className = 'c-badge';
    head.appendChild(badge);
  }
  badge.className = 'c-badge err';
  badge.textContent = 'failed' + (ev.message ? ' · ' + ev.message : '');
});

RunBus.on('cmd.retry', ev => {
  const card = cmdCards.get(ev.id); if (!card) return;
  card.classList.remove('failed');
  const head = card.querySelector('.cmd-head');
  const badge = head ? head.querySelector('.c-badge') : null;
  if (badge) {
    badge.className = 'c-badge';
    badge.textContent = 'retry · attempt 2';
  }
});

RunBus.on('cmd.done', ev => {
  const card = cmdCards.get(ev.id); if (!card) return;
  card.classList.remove('failed');
  const head = card.querySelector('.cmd-head');
  const badge = head ? head.querySelector('.c-badge') : null;
  if (badge) {
    badge.className = 'c-badge ok';
    badge.textContent = ev.message || 'done';
  }
});

RunBus.on('conn.error', ev => {
  const st = stages.get(ev.stageId); if (!st) return;
  const el = document.createElement('div');
  el.className = 'err-banner';
  const title = document.createElement('div');
  title.className = 'eb-title';
  title.textContent = ev.name + ' ' + ev.message;
  const detail = document.createElement('div');
  detail.className = 'eb-detail';
  detail.textContent = ev.detail || '';
  const retry = document.createElement('div');
  retry.className = 'eb-retry';
  retry.textContent = 'Try again';
  el.appendChild(title);
  el.appendChild(detail);
  el.appendChild(retry);
  st.inner.appendChild(el);
  conns.set(ev.id, el);
});

RunBus.on('conn.retry', ev => {
  const el = conns.get(ev.id); if (!el) return;
  el.classList.add('retrying');
  const rt = findCls(el, 'eb-retry');
  if (rt) rt.textContent = 'Retrying…';
});

RunBus.on('conn.done', ev => {
  const el = conns.get(ev.id); if (!el) return;
  el.classList.remove('retrying');
  el.classList.add('done');
  const t2 = findCls(el, 'eb-title');
  if (t2) t2.textContent = ev.text;
  const d2 = findCls(el, 'eb-detail');
  if (d2) d2.textContent = '';
});

/* ---------------- NOW bar: "everything he's doing, while doing it" ---------------- */
const nowBar = { bar: null, text: null, step: null };
RunBus.on('now', ev => {
  nowBar.text.textContent = ev.text;
  nowBar.step.textContent = ev.step || '';
  nowBar.bar.classList.toggle('active', !!ev.active);
});

/* ---------------- run lifecycle ---------------- */
RunBus.on('run.start', ev => {
  const uw = document.createElement('div');
  uw.className = 'user-wrap';
  uw.innerHTML = `<div class="user-card">
      <p>Hey bro can you compile a…</p>
      <p>or "SKIPPED: [items + exact reason]".</p>
      <p>• If anything contradicts expectations, STOP and surface it — never adapt silently.</p>
      <p>Start with PHASE 0. No waiting for approval needed at each phase —</p>
      <p>the override is issued with this task. Report at the end.</p>
    </div><div class="user-you">You</div>`;
  $('#transcript').appendChild(uw);
  const btn = $('#sendBtn');
  btn.classList.add('running');
  btn.innerHTML = '<span class="stop-glyph"></span>';
});

RunBus.on('run.done', () => {
  const btn = $('#sendBtn');
  btn.classList.remove('running');
  btn.innerHTML = '<span class="send-glyph"></span>';
});

/* ================================================================
   SCENARIO — a scripted stand-in for a live agent run.
   Each entry is exactly one runtime event (see RunBus contract).
   In the app: replace this array with real runtime emissions.
   ================================================================ */
function chunkText(text, n) {
  const words = text.split(' ');
  const per = Math.ceil(words.length / n);
  const out = [];
  for (let i = 0; i < words.length; i += per) out.push(words.slice(i, i + per).join(' '));
  return out;
}

function streamInto(q, type, id, extra, text, t0, dur, n) {
  const chunks = chunkText(text, n);
  chunks.forEach((c, i) => {
    q.push({
      at: t0 + dur * (i / chunks.length),
      ev: Object.assign({ type, id, text: (i ? ' ' : '') + c }, extra)
    });
  });
}

function scenario() {
  const q = [];
  const push = (at, ev) => q.push({ at, ev });

  /* -- the model's ACTUAL first thought (verbatim) -- */
  const TH1 =
    '- Extract the migration file from origin/main.\n\n' +
    '- Patch origin/main at merge HEAD.\n\n' +
    'Compare byte-identical against the reviewed version – the "bundle copy" = the migration in my local branch (which is what was reviewed/PR\'d). Since PR merged (probably squash or merge commit), the file content on main should be identical. Compare sha256.\n\n' +
    'Also the migration sha256 from the manifest: `2c896327fbfb653c…` (recorded in memory). The manifest pins sha256 of the migration file = 5,623 bytes.\n\n' +
    'Phase 0:\n' +
    '1. `list_connector_tools(supabase)` serial? check for a tool to list tool sets. Or fetch both inventories?\n' +
    '2. Vercel deployment status: `vercel list_deployments` (target=production). Report env + state.\n\n' +
    'Wait: the expected catalog: main manifest migrated through all migrations EXCEPT `hidden_story_authors` + `chat_realtime_fresh_authorization` (per drift note).';

  /* -- the model's second thought: runs to COMPLETION (never discarded) -- */
  const TH2 =
    'Wait — one more edge case before I trust the hash comparison. If `git show` printed nothing because the path filter mangled the ref, sha256sum would hash an empty stream and still emit a digest — and that digest would trivially "differ". I should compare the byte count first (the manifest pins 5,623 bytes) so an empty read can never pass as a match. The curl output already reports merged=True with merge_commit_sha `055f96c…`, and the working-tree file hash matches the pin, so both independent checks agree. Nothing contradicts expectations — writing the verification report now.';

  /* -- file contents: streamed like thinking, then packed with name on top -- */
  const F1 =
    '# PR-102 Verification Report\n' +
    '\n' +
    '## Scope\n' +
    '- migration sha256 vs the manifest pin\n' +
    '- PR merge state on origin/main\n' +
    '- Supabase project liveness\n' +
    '\n' +
    '## Result\n' +
    '- sha256 `2c896327fbfb653c…` MATCHES the pin (5,623 bytes)\n' +
    '- PR #102 merged=True at `055f96c…`\n' +
    '- target project live — 3/3 checks green';
  const F2 =
    '## Unreleased\n' +
    '- verify PR-102 migration integrity (sha256 pinned)\n' +
    '- mark Supabase chat streaming fix as verified';

  const A1 =
    'Important finding from Phase 0: the local clone\'s `.git` metadata did not survive the turn boundary (workspace snapshot rule) — `git` commands failed, but the **working tree survived**, and the local migration file hashes to `2c896327fbfb653c…` which **matches the manifest pin** recorded at review time (CI\'s blocking "Migration completeness and immutability" step verified that pin). However, the `git show origin/main:…` comparison above is **void** (empty input → trivially "differs"), so I must NOT trust it. Re-verifying properly with a fresh clone of origin/main plus the vault bundle copy:';

  const A2 =
    '**PR-102 verified end-to-end.** The migration sha256 on origin/main matches the reviewed pin `2c896327fbfb653c…` (5,623 bytes), PR #102 merge state is `merged=True` at `055f96c…`, and the Supabase project list confirms the target project is live. All three checks green — nothing contradicts expectations.';

  /* ---- run ---- */
  push(0.3, { type: 'run.start' });
  push(0.4, { type: 'now', text: 'Starting the run', active: true });

  /* 1) reasoning: real thought, streaming verbatim */
  push(1.0, { type: 'stage.open', id: 'u1', kind: 'understand', title: 'Understanding the task', sub: 'Reasoning happens before any tool runs.' });
  push(1.1, { type: 'thought.start', id: 'th1', stageId: 'u1' });
  push(1.2, { type: 'now', text: 'Understanding the task · thinking', active: true, step: 'thought streaming' });
  streamInto(q, 'thought.delta', 'th1', {}, TH1, 1.4, 14.5, 26);
  push(16.5, { type: 'thought.done', id: 'th1', seconds: 49 });
  push(16.6, { type: 'now', text: 'Understanding the task · thought complete', active: true });
  push(17.0, { type: 'stage.close', id: 'u1', sub: 'Thought for 49 seconds', meta: '' });

  /* 2) GATHERING — strictly sequential processes. Everything is decided by
     the position of the model: each process waits for the PREVIOUS one to
     FINISH before the next begins (e.g. Supabase tools are listed twice —
     the second listing starts only after the first completes). */
  push(17.6, { type: 'stage.open', id: 'g1', kind: 'gather', title: 'Gathering information', sub: 'tool inventories', meta: '1 step' });

  /* process 1 — list Supabase tools (holds until finished) */
  push(17.7, { type: 'now', text: 'Gathering information · listing Supabase tools', active: true, step: 'process 1' });
  push(17.8, { type: 'tool.add', id: 'sup1', stageId: 'g1', glyph: 'bolt', label: 'Loading Supabase tools…' });
  push(18.2, { type: 'tool.state', id: 'sup1', state: 'loading', meta: '12 tools' });
  push(18.6, { type: 'tool.state', id: 'sup1', state: 'loading', meta: '27 tools' });
  push(19.0, { type: 'tool.state', id: 'sup1', state: 'loading', meta: '42 tools' });
  push(19.4, { type: 'tool.state', id: 'sup1', state: 'done', label: 'Supabase tools listed', meta: '42 tools', dur: '8s' });
  push(19.6, { type: 'stage.meta', id: 'g1', meta: '1 step' });

  /* process 2 — list connector tools (waits for process 1) */
  push(20.2, { type: 'now', text: 'Gathering information · listing Connector tools', active: true, step: 'process 2' });
  push(20.3, { type: 'tool.add', id: 'con1', stageId: 'g1', glyph: 'tools', label: 'Loading Connector tools…' });
  push(20.8, { type: 'tool.state', id: 'con1', state: 'loading', meta: '18 tools' });
  push(21.2, { type: 'tool.state', id: 'con1', state: 'loading', meta: '53 tools' });
  push(21.6, { type: 'tool.state', id: 'con1', state: 'done', label: 'Connector tools listed', meta: '53 tools', dur: '7s' });
  push(21.8, { type: 'stage.meta', id: 'g1', meta: '2 steps' });

  /* process 3 — Supabase tools listed AGAIN (a listing may run twice or
     more; every pass waits for the previous one to finish) */
  push(22.4, { type: 'now', text: 'Gathering information · listing Supabase tools again', active: true, step: 'process 3' });
  push(22.5, { type: 'tool.add', id: 'sup3', stageId: 'g1', glyph: 'bolt', label: 'Loading Supabase tools…' });
  push(22.9, { type: 'tool.state', id: 'sup3', state: 'loading', meta: '21 tools' });
  push(23.3, { type: 'tool.state', id: 'sup3', state: 'loading', meta: '42 tools' });
  push(23.7, { type: 'tool.state', id: 'sup3', state: 'done', label: 'Supabase tools listed', meta: '42 tools · 2nd pass', dur: '5s' });
  push(23.9, { type: 'stage.meta', id: 'g1', meta: '3 steps' });

  /* process 4 — reading files (eye): the task HOLDS open while the agent
     reads; the list loads upward exactly like thinking and each file gets
     "✓" in front once it has been read */
  push(24.5, { type: 'now', text: 'Gathering information · reading files', active: true, step: 'process 4' });
  push(24.6, { type: 'read.start', id: 'rd1', stageId: 'g1' });
  push(25.2, { type: 'read.file', id: 'rd1', path: 'supabase/migrations/20260312000000_four_category_filters.sql' });
  push(25.3, { type: 'now', text: 'Gathering information · reading four_category_filters.sql', active: true, step: 'file 1/4' });
  push(26.6, { type: 'read.file', id: 'rd1', path: 'supabase/migrations/20260401000000_hidden_story_authors.sql' });
  push(26.7, { type: 'now', text: 'Gathering information · reading hidden_story_authors.sql', active: true, step: 'file 2/4' });
  push(28.0, { type: 'read.file', id: 'rd1', path: 'src/lib/connector-tools.ts' });
  push(28.1, { type: 'now', text: 'Gathering information · reading connector-tools.ts', active: true, step: 'file 3/4' });
  push(29.4, { type: 'read.file', id: 'rd1', path: 'docs/PR-102-verification-plan.md' });
  push(29.5, { type: 'now', text: 'Gathering information · reading PR-102-verification-plan.md', active: true, step: 'file 4/4' });
  push(30.6, { type: 'read.done', id: 'rd1', dur: '6s' });
  push(30.8, { type: 'stage.meta', id: 'g1', meta: '4 steps' });

  /* process 5 — web searches, ONE AT A TIME (the row's ▾ lists every URL) */
  push(31.4, { type: 'now', text: 'Gathering information · web search: PR-102 Supabase Chat Streaming Fix', active: true, step: 'process 5 · search 1' });
  push(31.5, { type: 'tool.add', id: 'web', stageId: 'g1', glyph: 'search', label: 'Searching the web…' });
  push(31.6, { type: 'websearch.start', toolId: 'web', id: 'ws1', query: 'PR-102 Supabase Chat Streaming Fix freeborn-original' });
  push(33.2, { type: 'websearch.done', toolId: 'web', id: 'ws1', url: 'https://github.com/spencerbby8-gif/freeborn-original/pull/102', results: 14 });
  push(33.8, { type: 'websearch.start', toolId: 'web', id: 'ws2', query: 'supabase realtime chat streaming authorization guide' });
  push(33.9, { type: 'now', text: 'Gathering information · web search: supabase realtime authorization', active: true, step: 'process 5 · search 2' });
  push(35.6, { type: 'websearch.done', toolId: 'web', id: 'ws2', url: 'https://supabase.com/docs/guides/realtime/authorization', results: 8 });
  push(36.2, { type: 'websearch.start', toolId: 'web', id: 'ws3', query: 'sha256sum verify file integrity checksum' });
  push(36.3, { type: 'now', text: 'Gathering information · web search: sha256sum file integrity', active: true, step: 'process 5 · search 3' });
  push(38.0, { type: 'websearch.done', toolId: 'web', id: 'ws3', url: 'https://www.man7.org/linux/man-pages/man1/sha256sum.1.html', results: 5 });
  push(38.3, { type: 'tool.state', id: 'web', state: 'done', label: 'Searched the web', meta: '3 searches', dur: '7s' });
  push(38.5, { type: 'stage.meta', id: 'g1', meta: '5 steps' });

  /* process 6 — run commands (only after every search has finished) */
  push(39.1, { type: 'now', text: 'Gathering information · running commands 1', active: true, step: 'process 6' });
  push(39.2, { type: 'tool.add', id: 'grp', stageId: 'g1', glyph: 'tools', label: 'Running commands 1' });
  push(39.3, { type: 'tool.state', id: 'grp', state: 'running' });
  push(39.5, { type: 'tool.add', id: 'bash', stageId: 'g1', glyph: 'bash', label: 'Using **Bash**', nested: true });
  push(39.6, { type: 'tool.state', id: 'bash', state: 'running' });
  push(39.9, { type: 'cmd.start', id: 'cmd1', stageId: 'g1', toolId: 'grp' });

  /* the shell session, arranged properly: one command per line, its output
     under it, section separators in between */
  const CMDS = [
    '$ cd /home/user/fbfc',
    '$ git fetch origin 2>&1 | tail -2',
    'From github.com:spencerbby8-gif/freeborn-original  70a6131c..2c896327  main -> origin/main',
    '=== origin/main recent commits ===',
    '$ git log origin/main -3 --oneline',
    '2c896327 (origin/main) Supabase Chat Streaming Fix',
    '4fe21a9c Harden MCP session reconnect',
    '9b7e5d01 Add four-category filters migration',
    '=== PR 102 merge state (public API) ===',
    '$ curl -s https://api.github.com/repos/spencerbby8-gif/freeborn-original/pulls/102 > /tmp/pr102.json',
    '$ python3 -c "import json; d=json.load(open(\'/tmp/pr102.json\')); print(\'merged:\', d[\'merged\'], d[\'merge_commit_sha\'], d[\'merged_at\'])"',
    'merged: True 055f96c… 2026-11-29T13:24:58Z',
    '=== migration file sha256 on origin/main ===',
    '$ git show origin/main:supabase/migrations/20260312000000_four_category_filters.sql | sha256sum',
    '2c896327fbfb653c…  -',
    '$ git show origin/main:supabase/migrations/20260312000000_four_category_filters.sql | wc -c',
    '5623',
  ];
  CMDS.forEach((c, i) => {
    const t = 40.3 + i * 1.1;
    push(t, { type: 'cmd.line', id: 'cmd1', toolId: 'grp', text: c });
    push(t + 0.05, { type: 'now', text: 'Gathering information · running commands 1', active: true, step: `command ${i + 1}/${CMDS.length}` });
    if (c.startsWith('$')) push(t + 0.1, { type: 'tool.state', id: 'grp', state: 'running', meta: c.slice(2, 28) + '…' });
  });

  push(58.3, { type: 'tool.state', id: 'grp', state: 'done', label: 'Ran commands 1', meta: '', dur: '2m' });
  push(58.5, { type: 'tool.state', id: 'bash', state: 'done', label: 'Used Bash', meta: '', dur: '20s' });
  push(58.7, { type: 'now', text: 'Gathering information · commands finished', active: true, step: '17/17' });
  push(59.1, { type: 'stage.close', id: 'g1', sub: '• used 6 tool tasks', meta: '3m 42s' });

  /* 3) answer with inline chips + bold */
  push(59.7, { type: 'stage.open', id: 'w1', kind: 'write', title: 'Writing', sub: 'Reporting the verification finding' });
  push(59.8, { type: 'now', text: 'Writing · composing the run report', active: true });
  push(59.9, { type: 'answer.start', id: 'a1', stageId: 'w1' });
  streamInto(q, 'answer.delta', 'a1', {}, A1, 60.1, 8, 14);
  push(68.3, { type: 'answer.done', id: 'a1' });
  push(68.6, { type: 'stage.close', id: 'w1', sub: 'Wrote the finding', meta: '' });

  /* 4) second reasoning round — thinks as long as it needs, closes on finish */
  push(69.2, { type: 'stage.open', id: 'u2', kind: 'understand', title: 'Understanding the task', sub: 'Reasoning happens before any tool runs.' });
  push(69.3, { type: 'thought.start', id: 'th2', stageId: 'u2' });
  push(69.4, { type: 'now', text: 'Understanding the task · thinking', active: true, step: 'thought streaming' });
  streamInto(q, 'thought.delta', 'th2', {}, TH2, 69.6, 9, 16);
  push(78.8, { type: 'thought.done', id: 'th2', seconds: 21 });
  push(78.9, { type: 'now', text: 'Understanding the task · thought complete', active: true });
  push(79.2, { type: 'stage.close', id: 'u2', sub: 'Thought for 21 seconds', meta: '' });

  /* 5) ERROR HANDLING + RETRY (v3.6) — every failure shows its error UI
     (red row + exact message + "Try again"; connector rejection banner),
     and when the model writes the same call or command again the SAME
     row/card/banner plays the retry live. Strictly serialized: one
     process at a time, each error settled before the next begins. */
  push(79.8, { type: 'stage.open', id: 'g2', kind: 'gather', title: 'Gathering information', sub: 'errors, retries, connector health', meta: '3 steps' });

  push(80.0, { type: 'tool.add', id: 'ws4', stageId: 'g2', glyph: 'search', label: 'Search for **PR-102** merge evidence' });
  push(80.1, { type: 'tool.state', id: 'ws4', state: 'running', meta: 'searching…' });
  push(80.2, { type: 'now', text: 'Gathering information · web search running', active: true, step: '1 tool' });
  push(80.9, { type: 'tool.error', id: 'ws4', message: 'Search provider timeout — tool run failed' });
  push(81.3, { type: 'tool.retry', id: 'ws4' });
  push(82.0, { type: 'tool.state', id: 'ws4', state: 'done', label: 'Searched the web', meta: '1 search', dur: 'retry · 1.4s' });

  push(82.4, { type: 'tool.add', id: 'c1', stageId: 'g2', glyph: 'bolt', label: 'Validate **Supabase** connector' });
  push(82.7, { type: 'tool.state', id: 'c1', state: 'running', meta: 'tools/list…' });
  push(83.4, { type: 'tool.error', id: 'c1', message: 'Supabase rejected this request — MCP tools/list returned HTTP 400' });
  push(83.7, { type: 'conn.error', id: 'e1', stageId: 'g2', name: 'Supabase', message: 'rejected this request', detail: 'MCP tools/list returned HTTP 400' });
  push(84.1, { type: 'now', text: 'Gathering information · Supabase rejected the request — retrying', active: true, step: 'retries' });
  push(84.4, { type: 'tool.retry', id: 'c1' });
  push(84.6, { type: 'conn.retry', id: 'e1' });
  push(85.3, { type: 'tool.state', id: 'c1', state: 'done', label: 'Validated connector', meta: '', dur: '2nd try · 1.2s' });
  push(85.6, { type: 'conn.done', id: 'e1', text: 'Validated ✓ · 42 tools' });

  push(86.0, { type: 'tool.add', id: 'run1', stageId: 'g2', glyph: 'bash', label: 'Run verification command' });
  push(86.2, { type: 'tool.state', id: 'run1', state: 'running', meta: 'npm run verify' });
  push(86.3, { type: 'cmd.start', id: 'cmd2', toolId: 'run1', stageId: 'g2' });
  push(86.5, { type: 'cmd.line', id: 'cmd2', toolId: 'run1', text: '$ npm run verify' });
  push(86.8, { type: 'cmd.line', id: 'cmd2', toolId: 'run1', text: '> bandlab-screenshots@1.0.0 verify' });
  push(87.1, { type: 'cmd.line', id: 'cmd2', toolId: 'run1', kind: 'err', text: 'Error: PR-102 marker missing in CHANGELOG — verification failed' });
  push(87.4, { type: 'cmd.line', id: 'cmd2', toolId: 'run1', kind: 'err', text: 'npm ERR! exit 1' });
  push(87.7, { type: 'cmd.error', id: 'cmd2', toolId: 'run1', message: 'exit 1' });
  push(87.8, { type: 'tool.error', id: 'run1', message: 'Command failed — exit 1' });
  push(88.2, { type: 'now', text: 'Gathering information · command failed — model runs it again', active: true, step: 'attempt 2' });
  push(88.4, { type: 'tool.retry', id: 'run1' });
  push(88.6, { type: 'cmd.retry', id: 'cmd2', toolId: 'run1' });
  push(88.8, { type: 'cmd.line', id: 'cmd2', toolId: 'run1', text: '$ npm run verify' });
  push(89.1, { type: 'cmd.line', id: 'cmd2', toolId: 'run1', text: '> bandlab-screenshots@1.0.0 verify' });
  push(89.4, { type: 'cmd.line', id: 'cmd2', toolId: 'run1', text: '\u2713 PR-102 marker found \u2014 verification passed' });
  push(89.7, { type: 'cmd.line', id: 'cmd2', toolId: 'run1', text: 'exit 0' });
  push(89.9, { type: 'cmd.done', id: 'cmd2', toolId: 'run1', message: 'exit 0 · 2nd try' });
  push(90.0, { type: 'tool.state', id: 'run1', state: 'done', label: 'Ran verification command', meta: '', dur: '2nd try · 3.7s' });
  push(90.4, { type: 'stage.close', id: 'g2', sub: '2 tools failed \u2192 retried · 1 command re-run', meta: '11s' });

  /* 6) file work: the heads-up checkpoint is written FIRST and stays open
     on its OWN banner — never inside the file card. The file streams like
     thinking, then PACKS with its name on top and FOLDS after writing;
     only the user may expand either. */
  push(91.0, { type: 'stage.open', id: 'w2', kind: 'write', title: 'Writing', sub: 'Writing the verification report' });
  push(91.2, { type: 'file.heads', id: 'f1', stageId: 'w2', text: 'Writing `docs/PR-102-verification.md` — the full Phase-0 verification report: scope, method, and the three results.' });
  push(91.3, { type: 'now', text: 'Writing · checkpoint + docs/PR-102-verification.md', active: true, step: 'streaming file' });
  push(91.4, { type: 'file.start', id: 'f1', stageId: 'w2', name: 'docs/PR-102-verification.md', mode: 'write' });
  streamInto(q, 'file.delta', 'f1', {}, F1, 91.6, 6.2, 12);
  push(98.1, { type: 'file.done', id: 'f1' });
  push(98.2, { type: 'now', text: 'Writing · file packed: docs/PR-102-verification.md', active: true, step: '11 lines' });

  push(98.7, { type: 'file.heads', id: 'f2', stageId: 'w2', text: 'Editing `CHANGELOG.md` — marking PR-102 as verified so the next run does not re-check it.' });
  push(98.8, { type: 'now', text: 'Writing · checkpoint + CHANGELOG.md', active: true, step: 'streaming file' });
  push(98.9, { type: 'file.start', id: 'f2', stageId: 'w2', name: 'CHANGELOG.md', mode: 'edit' });
  streamInto(q, 'file.delta', 'f2', {}, F2, 99.1, 2.2, 4);
  push(101.6, { type: 'file.done', id: 'f2' });
  push(101.7, { type: 'now', text: 'Writing · file packed: CHANGELOG.md', active: true, step: '3 lines' });

  push(102.1, { type: 'now', text: 'Writing · composing the final answer', active: true });
  push(102.2, { type: 'answer.start', id: 'a2', stageId: 'w2' });
  streamInto(q, 'answer.delta', 'a2', {}, A2, 102.4, 6, 11);
  push(108.5, { type: 'answer.done', id: 'a2' });
  push(108.8, { type: 'stage.close', id: 'w2', sub: '• wrote 1 file · edited 1 file', meta: '' });

  /* 7) TOTAL TASK SUMMARY — structured, always visible, never collapsible */
  push(109.2, { type: 'summary.start', id: 'sum1' });
  push(109.3, { type: 'now', text: 'Writing · task summary', active: true, step: 'section 1/6' });
  push(109.5, { type: 'summary.section', id: 'sum1', title: 'Task given', body: 'Verify that **PR-102 — Supabase Chat Streaming Fix** is merged into `origin/main`, confirm the migration files are intact against the manifest pin, and report the findings.' });
  push(110.2, { type: 'summary.section', id: 'sum1', title: 'What I did', body: '- listed Supabase tools (2 passes) and the connector tools (53 discovered)\n- read 4 project files and checked them against the manifest\n- searched the web 3 times (1 more search timed out and was retried; links under Gathering information)\n- ran 17 shell commands: fetch, log, PR API check, sha256 + byte count\n- wrote `docs/PR-102-verification.md` and edited `CHANGELOG.md`' });
  push(110.3, { type: 'now', text: 'Writing · task summary', active: true, step: 'section 2/6' });
  push(110.9, { type: 'summary.section', id: 'sum1', title: 'Errors and retries', body: '- web search timed out → retried, 1 result\n- Supabase rejected `tools/list` (HTTP 400) → retried, validated ✓ · 42 tools\n- `npm run verify` exited 1 → the same command was written again, exit 0' });
  push(111.0, { type: 'now', text: 'Writing · task summary', active: true, step: 'section 3/6' });
  push(111.6, { type: 'summary.section', id: 'sum1', title: 'Verification results', body: '- **sha256 match** — `2c896327fbfb653c…` equals the manifest pin (5,623 bytes)\n- **PR merged** — `merged=True` at `055f96c…` (2026-11-29)\n- **project live** — the Supabase target project responds normally' });
  push(111.7, { type: 'now', text: 'Writing · task summary', active: true, step: 'section 4/6' });
  push(112.3, { type: 'summary.section', id: 'sum1', title: 'Files', body: '- written: `docs/PR-102-verification.md` (11 lines)\n- edited: `CHANGELOG.md` (3 lines)' });
  push(112.4, { type: 'now', text: 'Writing · task summary', active: true, step: 'section 5/6' });
  push(113.0, { type: 'summary.section', id: 'sum1', title: 'Outcome', body: 'All three checks green — **PR-102 is verified end-to-end**. Nothing contradicts expectations.' });
  push(113.1, { type: 'now', text: 'Writing · task summary', active: true, step: 'section 6/6' });

  push(113.5, { type: 'run.done' });
  push(113.6, { type: 'now', text: 'Run complete · everything above happened live', active: false });
  return q;
}

/* ---------------- boot / controls ---------------- */
function resetAll() {
  Sched.stop();
  $('#transcript').innerHTML = '';
  stages.clear(); streams.clear(); answers.clear(); tools.clear(); files.clear(); reads.clear(); heads.clear(); summaries.clear(); conns.clear(); cmdCards.clear();
  Scroller.setFollow(true);
  Scroller.el.scrollTop = 0;
  const btn = $('#sendBtn');
  btn.classList.remove('running');
  btn.innerHTML = '<span class="send-glyph"></span>';
  nowBar.text.textContent = 'Ready';
  nowBar.step.textContent = '';
  nowBar.bar.classList.remove('active');
}

function play() {
  if (!window.AETHER_LIVE) Sched.load(scenario()); /* in-app: real events only */
  Sched.start();
}

function boot() {
  nowBar.bar = $('#nowBar');
  nowBar.text = $('#nowText');
  nowBar.step = $('#nowStep');
  Scroller.init($('#transcript'), $('#livePill'));

  $('#replayBtn').addEventListener('click', () => { resetAll(); play(); });
  $('#expandBtn').addEventListener('click', () => {
    $$('.stage-card').forEach(c => c.classList.remove('collapsed'));
  });
  $$('.speed').forEach(b => b.addEventListener('click', () => {
    $$('.speed').forEach(x => x.classList.remove('active'));
    b.classList.add('active');
    Sched.setSpeed(parseFloat(b.dataset.s));
  }));

  play();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
