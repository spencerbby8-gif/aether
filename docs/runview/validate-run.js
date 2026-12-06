'use strict';
/* ================================================================
   validate-run.js — engine smoke test for aether-run.js
   Runs the REAL RunBus handlers over the full scenario() with a
   stub DOM, then asserts the hard requirements:
     1. thought/answer/file buffers reconstruct the model's actual
        text VERBATIM (no edits, no lost/duplicated characters)
     2. a thought NEVER gets discarded — it runs for any duration and
        closes cleanly when it finishes (dot stops, meta reports
        "Thought for N seconds")
     3. file writes/edits stream like thinking and PACK with the
        file name on top (verbatim name, verbatim content)
     4. reading files: eye task holds open while reading; the list loads
        upward like thinking; every read file carries "✓"; paths verbatim
     5. web searches: any amount, each with a linkable http(s) URL
     6. file cards collapse after writing; heads-up checkpoints stay OPEN
        collapse them); write stages never auto-collapse
     7. the end-of-run TASK SUMMARY is structured, verbatim, and never
        collapsible
     8. strict PROCESS SERIALIZATION — every process waits for the previous
        one to finish before the next begins (model-position driven)
     9. every event reference resolves (no use-before-create)
    10. error handling + retry — every failure shows its error UI (red row,
        verbatim message, "Try again"; connector rejection banner) and the
        model's re-run plays as a live retry on the same row/card/banner
   Run: node validate-run.js
   ================================================================ */
const fs = require('fs');
const vm = require('vm');
const path = require('path');

let passed = 0;
function assert(cond, msg) {
  if (!cond) { console.error('FAIL: ' + msg); process.exit(1); }
  passed++;
}

/* match appended children by tag or .class, like the real DOM would */
function findInTree(node, sel) {
  const isTag = /^[a-zA-Z0-9]+$/.test(sel);
  const cls = /^\.(.+)$/.exec(sel);
  if (!isTag && !cls) return null;
  const stack = node.children.slice();
  while (stack.length) {
    const n = stack.shift();
    if (isTag ? n.tag === sel : n._cls.has(cls[1])) return n;
    stack.push(...n.children);
  }
  return null;
}

function stubNode(tag) {
  const n = {
    tag, children: [], dataset: {}, style: {},
    _cls: new Set(), _qmap: {},
    innerHTML: '', textContent: '',
    href: '', target: '', rel: '',
    scrollTop: 0, scrollHeight: 0, clientHeight: 0,
  };
  /* keep className and classList in sync exactly like the real DOM */
  Object.defineProperty(n, 'className', {
    get() { return Array.from(n._cls).join(' '); },
    set(v) { n._cls = new Set(String(v).split(/\s+/).filter(Boolean)); },
    configurable: true,
  });
  n.classList = {
    add: (...c) => c.forEach(x => n._cls.add(x)),
    remove: (...c) => c.forEach(x => n._cls.delete(x)),
    toggle: (c, f) => {
      const on = (f === undefined) ? !n._cls.has(c) : !!f;
      if (on) n._cls.add(c); else n._cls.delete(c);
      return on;
    },
    contains: c => n._cls.has(c),
  };
  n.setAttribute = () => {};
  n.getAttribute = () => null;
  n.addEventListener = () => {};
  n.appendChild = ch => { n.children.push(ch); return ch; };
  n.removeChild = ch => { const i = n.children.indexOf(ch); if (i >= 0) n.children.splice(i, 1); return ch; };
  n.remove = () => {};
  n.querySelector = sel => {
    if (n._qmap[sel]) return n._qmap[sel];
    return (n._qmap[sel] = findInTree(n, sel) || stubNode('stub ' + sel));
  };
  n.querySelectorAll = () => [];
  Object.defineProperty(n, 'lastChild', { get: () => n.children[n.children.length - 1] || null });
  return n;
}

const docCache = {};
const sandbox = {
  console,
  performance: { now: () => Date.now() },
  requestAnimationFrame: () => 0,
  setTimeout, clearTimeout,
  window: { matchMedia: () => ({ matches: false }) },
  document: {
    readyState: 'loading',               /* prevents auto-boot */
    addEventListener: () => {},
    createElement: t => stubNode(t),
    querySelector: sel => docCache[sel] || (docCache[sel] = stubNode('doc ' + sel)),
    querySelectorAll: () => [],
  },
};
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(__dirname, 'aether-run.js'), 'utf8'), sandbox);
assert(true, 'engine loads without exceptions');

/* wire the NOW bar by hand (boot() is intentionally not run here) */
vm.runInContext(
  "nowBar.bar = document.querySelector('#nowBar');" +
  "nowBar.text = document.querySelector('#nowText');" +
  "nowBar.step = document.querySelector('#nowStep');", sandbox);

const RunBus = vm.runInContext('RunBus', sandbox);
const chunkText = vm.runInContext('chunkText', sandbox);
const queue = vm.runInContext('scenario()', sandbox).slice().sort((a, b) => a.at - b.at);

/* ---- 0. chunker round-trip is byte-verbatim ---- */
const probe = 'alpha beta\n\ngamma `code` and **bold** delta';
const rebuilt = chunkText(probe, 3).map((c, i) => (i ? ' ' : '') + c).join('');
assert(rebuilt === probe, 'chunker round-trip is not verbatim');

/* ---- 1. reference integrity (no use-before-create / dup ids) ---- */
const seen = { stage: new Set(), thought: new Set(), tool: new Set(), cmd: new Set(), ws: new Set(), answer: new Set(), file: new Set(), read: new Set(), sum: new Set(), conn: new Set() };
for (const { ev } of queue) {
  switch (ev.type) {
    case 'stage.open': assert(!seen.stage.has(ev.id), 'duplicate stage id ' + ev.id); seen.stage.add(ev.id); break;
    case 'stage.meta': case 'stage.close': assert(seen.stage.has(ev.id), ev.type + ' before stage.open: ' + ev.id); break;
    case 'thought.start': seen.thought.add(ev.id); assert(seen.stage.has(ev.stageId), 'thought on missing stage'); break;
    case 'thought.delta': case 'thought.done': assert(seen.thought.has(ev.id), ev.type + ' before thought.start: ' + ev.id); break;
    case 'answer.start': seen.answer.add(ev.id); assert(seen.stage.has(ev.stageId), 'answer on missing stage'); break;
    case 'answer.delta': case 'answer.done': assert(seen.answer.has(ev.id), ev.type + ' before answer.start'); break;
    case 'file.start': seen.file.add(ev.id); assert(seen.stage.has(ev.stageId), 'file on missing stage'); break;
    case 'file.delta': case 'file.done': assert(seen.file.has(ev.id), ev.type + ' before file.start: ' + ev.id); break;
    case 'read.start': seen.read.add(ev.id); assert(seen.stage.has(ev.stageId), 'read on missing stage'); break;
    case 'read.file': case 'read.done': assert(seen.read.has(ev.id), ev.type + ' before read.start: ' + ev.id); break;
    case 'file.heads': assert(seen.stage.has(ev.stageId), 'heads-up on missing stage'); break;
    case 'summary.start': seen.sum.add(ev.id); break;
    case 'summary.section': assert(seen.sum.has(ev.id), 'summary.section before summary.start'); break;
    case 'tool.add': seen.tool.add(ev.id); assert(seen.stage.has(ev.stageId), 'tool on missing stage'); break;
    case 'tool.state': assert(seen.tool.has(ev.id), 'tool.state before tool.add: ' + ev.id); break;
    case 'tool.error': case 'tool.retry':
      assert(seen.tool.has(ev.id), ev.type + ' before tool.add: ' + ev.id); break;
    case 'cmd.start': seen.cmd.add(ev.id); break;
    case 'cmd.line': assert(seen.cmd.has(ev.id), 'cmd.line before cmd.start'); break;
    case 'cmd.error': case 'cmd.retry': case 'cmd.done':
      assert(seen.cmd.has(ev.id), ev.type + ' before cmd.start: ' + ev.id); break;
    case 'conn.error': seen.conn.add(ev.id); assert(seen.stage.has(ev.stageId), 'conn.error on missing stage'); break;
    case 'conn.retry': case 'conn.done':
      assert(seen.conn.has(ev.id), ev.type + ' before conn.error: ' + ev.id); break;
    case 'websearch.start': seen.ws.add(ev.id); assert(seen.tool.has(ev.toolId), 'websearch on missing tool'); break;
    case 'websearch.done': assert(seen.ws.has(ev.id), 'websearch.done before websearch.start: ' + ev.id); break;
    case 'run.start': case 'run.done': case 'now': break;
    default: assert(false, 'unknown event type ' + ev.type);
  }
}

/* ---- 1b. PROCESS SERIALIZATION: everything is decided by the model's
   position — each process waits for the PREVIOUS one to FINISH before the
   next begins (e.g. Supabase tools are listed twice, never overlapping) ---- */
const GROUPS = [
  ['th1'], ['sup1'], ['con1'], ['sup3'], ['rd1'],
  ['web', 'ws1', 'ws2', 'ws3'], ['grp', 'bash', 'cmd1'],
  ['a1'], ['th2'], ['ws4'], ['c1', 'e1'], ['run1', 'cmd2'],
  ['f1'], ['f2'], ['a2'], ['sum1'],
];
const procIds = ev =>
  (ev.type.startsWith('stage.') || ev.type === 'now' || ev.type.startsWith('run.'))
    ? [] : [ev.id, ev.toolId].filter(Boolean);
let prevEnd = -Infinity;
for (const g of GROUPS) {
  const set = new Set(g);
  let start = Infinity, end = -Infinity;
  for (const { at, ev } of queue) {
    if (procIds(ev).some(x => set.has(x))) {
      start = Math.min(start, at);
      end = Math.max(end, at);
    }
  }
  assert(start !== Infinity, 'process group empty: ' + g.join('+'));
  assert(start >= prevEnd,
    'PROCESS OVERLAP: ' + g.join('+') + ' starts at ' + start + ' before previous process ended at ' + prevEnd);
  prevEnd = end;
}

const streams = vm.runInContext('streams', sandbox);
const answers = vm.runInContext('answers', sandbox);
const tools = vm.runInContext('tools', sandbox);
const stages = vm.runInContext('stages', sandbox);
const files = vm.runInContext('files', sandbox);
const conns = vm.runInContext('conns', sandbox);
const cmdCards = vm.runInContext('cmdCards', sandbox);
const reads = vm.runInContext('reads', sandbox);
const heads = vm.runInContext('heads', sandbox);
const summaries = vm.runInContext('summaries', sandbox);
const parseBlocks = vm.runInContext('parseBlocks', sandbox);

/* snapshot the error UI exactly as the user sees it at the moment of
   failure — before any retry clears it (used by section 10) */
const snaps = [];
function kidByCls(node, cls) {
  if (!node) return null;
  for (const ch of node.children) if (ch.classList.contains(cls)) return ch;
  return null;
}
RunBus.on('tool.error', ev => {
  const t = tools.get(ev.id);
  const msg = t && t.item ? kidByCls(t.item, 'err-msg') : null;
  snaps.push({
    kind: 'tool.error', id: ev.id, message: ev.message,
    cls: t && t.row ? t.row.className : '',
    msgText: msg ? kidByCls(msg, 'em-text').textContent : null,
    msgRetry: msg ? kidByCls(msg, 'em-retry').textContent : null,
  });
});
RunBus.on('tool.retry', ev => {
  const t = tools.get(ev.id);
  snaps.push({
    kind: 'tool.retry', id: ev.id,
    cls: t && t.row ? t.row.className : '',
    msgGone: !(t && t.item ? kidByCls(t.item, 'err-msg') : null),
  });
});
RunBus.on('conn.error', ev => {
  const el = conns.get(ev.id);
  snaps.push({
    kind: 'conn.error', id: ev.id,
    title: el ? kidByCls(el, 'eb-title').textContent : null,
    detail: el ? kidByCls(el, 'eb-detail').textContent : null,
    retry: el ? kidByCls(el, 'eb-retry').textContent : null,
  });
});
RunBus.on('conn.retry', ev => {
  const el = conns.get(ev.id);
  snaps.push({
    kind: 'conn.retry', id: ev.id,
    cls: el ? el.className : '',
    retry: el ? kidByCls(el, 'eb-retry').textContent : null,
  });
});
RunBus.on('conn.done', ev => {
  const el = conns.get(ev.id);
  snaps.push({
    kind: 'conn.done', id: ev.id,
    cls: el ? el.className : '',
    title: el ? kidByCls(el, 'eb-title').textContent : null,
  });
});
const badgeOf = card => {
  if (!card) return null;
  const head = card.querySelector('.cmd-head');
  const b = head ? head.querySelector('.c-badge') : null;
  return b ? b.textContent : null;
};
RunBus.on('cmd.error', ev => {
  const card = cmdCards.get(ev.id);
  snaps.push({ kind: 'cmd.error', id: ev.id, cls: card ? card.className : '', badge: badgeOf(card) });
});
RunBus.on('cmd.retry', ev => {
  const card = cmdCards.get(ev.id);
  snaps.push({ kind: 'cmd.retry', id: ev.id, cls: card ? card.className : '', badge: badgeOf(card) });
});
RunBus.on('cmd.done', ev => {
  const card = cmdCards.get(ev.id);
  snaps.push({ kind: 'cmd.done', id: ev.id, cls: card ? card.className : '', badge: badgeOf(card) });
});


/* ---- 2. run every event through the REAL handlers ---- */
for (const { ev } of queue) RunBus.emit(ev);
assert(true, 'all ' + queue.length + ' events emit without exceptions');

/* ---- 3. thoughts/answers/files are VERBATIM ---- */
const EXPECT_TH1 =
  '- Extract the migration file from origin/main.\n\n' +
  '- Patch origin/main at merge HEAD.\n\n' +
  'Compare byte-identical against the reviewed version – the "bundle copy" = the migration in my local branch (which is what was reviewed/PR\'d). Since PR merged (probably squash or merge commit), the file content on main should be identical. Compare sha256.\n\n' +
  'Also the migration sha256 from the manifest: `2c896327fbfb653c…` (recorded in memory). The manifest pins sha256 of the migration file = 5,623 bytes.\n\n' +
  'Phase 0:\n' +
  '1. `list_connector_tools(supabase)` serial? check for a tool to list tool sets. Or fetch both inventories?\n' +
  '2. Vercel deployment status: `vercel list_deployments` (target=production). Report env + state.\n\n' +
  'Wait: the expected catalog: main manifest migrated through all migrations EXCEPT `hidden_story_authors` + `chat_realtime_fresh_authorization` (per drift note).';
const EXPECT_TH2 =
  'Wait — one more edge case before I trust the hash comparison. If `git show` printed nothing because the path filter mangled the ref, sha256sum would hash an empty stream and still emit a digest — and that digest would trivially "differ". I should compare the byte count first (the manifest pins 5,623 bytes) so an empty read can never pass as a match. The curl output already reports merged=True with merge_commit_sha `055f96c…`, and the working-tree file hash matches the pin, so both independent checks agree. Nothing contradicts expectations — writing the verification report now.';
const EXPECT_A1 =
  'Important finding from Phase 0: the local clone\'s `.git` metadata did not survive the turn boundary (workspace snapshot rule) — `git` commands failed, but the **working tree survived**, and the local migration file hashes to `2c896327fbfb653c…` which **matches the manifest pin** recorded at review time (CI\'s blocking "Migration completeness and immutability" step verified that pin). However, the `git show origin/main:…` comparison above is **void** (empty input → trivially "differs"), so I must NOT trust it. Re-verifying properly with a fresh clone of origin/main plus the vault bundle copy:';
const EXPECT_A2 =
  '**PR-102 verified end-to-end.** The migration sha256 on origin/main matches the reviewed pin `2c896327fbfb653c…` (5,623 bytes), PR #102 merge state is `merged=True` at `055f96c…`, and the Supabase project list confirms the target project is live. All three checks green — nothing contradicts expectations.';
const EXPECT_F1 =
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
const EXPECT_F2 =
  '## Unreleased\n' +
  '- verify PR-102 migration integrity (sha256 pinned)\n' +
  '- mark Supabase chat streaming fix as verified';

assert(streams.get('th1').buf === EXPECT_TH1, 'th1 does not match the model thought VERBATIM');
assert(streams.get('th2').buf === EXPECT_TH2, 'th2 does not match the model thought VERBATIM');
assert(answers.get('a1').buf === EXPECT_A1, 'answer a1 not verbatim');
assert(answers.get('a2').buf === EXPECT_A2, 'answer a2 not verbatim');
assert(files.get('f1').buf === EXPECT_F1, 'file f1 content not verbatim');
assert(files.get('f2').buf === EXPECT_F2, 'file f2 content not verbatim');

/* ---- 4. a thought NEVER gets discarded — it closes on finish ---- */
assert(!('discarded' in streams.get('th1')), 'discard state must not exist in the engine');
assert(streams.get('th1').dot.classList.contains('gone'), 'th1 dot did not stop on finish');
assert(streams.get('th2').dot.classList.contains('gone'), 'th2 dot did not stop on finish');
assert(stages.get('u1').subEl.textContent === 'Thought for 49 seconds', 'u1 thought label wrong');
assert(stages.get('u2').subEl.textContent === 'Thought for 21 seconds', 'u2 thought label wrong');

/* ---- 5. file work packs with the file name ON TOP ---- */
const f1 = files.get('f1');
assert(f1.el.classList.contains('file-card') && f1.el.classList.contains('packed'), 'f1 did not pack into a file card');
assert(f1.el.querySelector('.file-name').textContent === 'docs/PR-102-verification.md', 'f1 name on top is wrong');
assert(f1.el.querySelector('.file-meta').textContent === 'written · ' + EXPECT_F1.split('\n').length + ' lines', 'f1 meta wrong');
assert(f1.el.querySelector('.file-body').children[0] === f1.body, 'f1 packed content node not preserved verbatim');
const f2 = files.get('f2');
assert(f2.el.classList.contains('file-card') && f2.el.classList.contains('packed'), 'f2 did not pack into a file card');
assert(f2.el.querySelector('.file-name').textContent === 'CHANGELOG.md', 'f2 name on top is wrong');
assert(f2.el.querySelector('.file-meta').textContent === 'edited · ' + EXPECT_F2.split('\n').length + ' lines', 'f2 meta wrong');

/* ---- 6. web searches: any amount, each with a linkable URL ---- */
assert(stages.size === 6, 'expected 6 stage cards, got ' + stages.size);
const web = tools.get('web');
assert(web.searchEls.size === 3, 'expected 3 searches in the expandable list, got ' + web.searchEls.size);
for (const [id, item] of web.searchEls) {
  assert(!item.classList.contains('pending'), 'search ' + id + ' still pending');
  const a = item.querySelector('.s-url').children[0];
  assert(a && /^https?:\/\//.test(a.href), 'search ' + id + ' has no linkable http(s) URL');
}
assert(web.metaEl.textContent === '3 searches', 'search count label wrong: ' + web.metaEl.textContent);
assert(tools.get('grp').cmdBody.children.length === 17, 'arranged command session line count wrong');

/* ---- 7. reading files: eye task, ✓ list, holds while reading ---- */
const EXPECT_READS = [
  'supabase/migrations/20260312000000_four_category_filters.sql',
  'supabase/migrations/20260401000000_hidden_story_authors.sql',
  'src/lib/connector-tools.ts',
  'docs/PR-102-verification-plan.md',
];
const rd = reads.get('rd1');
assert(rd.entries.map(e => e.path).join('\n') === EXPECT_READS.join('\n'), 'read list is not verbatim');
assert(rd.entries.every(e => e.read), 'every read file must end with the ✓ state');
assert(tools.get('rd1').labelEl.innerHTML.includes('Read files'), 'read row label wrong');
assert(tools.get('rd1').metaEl.textContent === '4 files', 'read count label wrong');
assert(tools.get('rd1').durEl.textContent === '6s', 'read duration wrong');
assert(tools.get('rd1').item.classList.contains('open'), 'reading task must hold open');

/* ---- 8. v3.5 — file cards COLLAPSE after writing; heads-ups stay open,
        and the heads-up text is never inside the file package ---- */
assert(f1.el.classList.contains('packed') && !f1.el.classList.contains('open'),
  'f1 card must COLLAPSE after writing (packed, not open)');
assert(f2.el.classList.contains('packed') && !f2.el.classList.contains('open'),
  'f2 card must COLLAPSE after editing (packed, not open)');
const hIn1 = files.get('f1').el.children.indexOf(heads.get('f1')) >= 0;
const hIn2 = files.get('f2').el.children.indexOf(heads.get('f2')) >= 0;
assert(!hIn1 && !hIn2,
  'heads-up text must live OUTSIDE the file package (never inside the file card)');
assert(heads.get('f1').classList.contains('open') && heads.get('f2').classList.contains('open'),
  'heads-up checkpoints stay OPEN after writing');
assert(heads.get('f1').classList.contains('open') && !heads.get('f1').classList.contains('collapsed'), 'heads-up f1 must stay open');
assert(heads.get('f2').classList.contains('open') && !heads.get('f2').classList.contains('collapsed'), 'heads-up f2 must stay open');
assert(heads.get('f1').querySelector('.hu-text').innerHTML.includes('docs/PR-102-verification.md'), 'heads-up f1 text wrong');
assert(heads.get('f2').querySelector('.hu-text').innerHTML.includes('CHANGELOG.md'), 'heads-up f2 text wrong');
assert(stages.get('w1').card.classList.contains('done') && !stages.get('w1').card.classList.contains('collapsed'), 'write stages must NOT auto-collapse');
assert(stages.get('w2').card.classList.contains('done') && !stages.get('w2').card.classList.contains('collapsed'), 'write stages must NOT auto-collapse');
assert(stages.get('u1').card.classList.contains('collapsed'), 'activity stages still fold to a row');

/* ---- 9. total task summary: structured, verbatim, never collapsible ---- */
const sum = summaries.get('sum1');
assert(sum.classList.contains('summary-block'), 'summary block missing (ground block, no banner)');
assert(sum.children.length === 6, 'summary must have 6 sections, got ' + sum.children.length);
const EXPECT_SUMMARY = [
  ['Task given', 'Verify that **PR-102 — Supabase Chat Streaming Fix** is merged into `origin/main`, confirm the migration files are intact against the manifest pin, and report the findings.'],
  ['What I did', '- listed Supabase tools (2 passes) and the connector tools (53 discovered)\n- read 4 project files and checked them against the manifest\n- searched the web 3 times (1 more search timed out and was retried; links under Gathering information)\n- ran 17 shell commands: fetch, log, PR API check, sha256 + byte count\n- wrote `docs/PR-102-verification.md` and edited `CHANGELOG.md`'],
  ['Errors and retries', '- web search timed out → retried, 1 result\n- Supabase rejected `tools/list` (HTTP 400) → retried, validated ✓ · 42 tools\n- `npm run verify` exited 1 → the same command was written again, exit 0'],
  ['Verification results', '- **sha256 match** — `2c896327fbfb653c…` equals the manifest pin (5,623 bytes)\n- **PR merged** — `merged=True` at `055f96c…` (2026-11-29)\n- **project live** — the Supabase target project responds normally'],
  ['Files', '- written: `docs/PR-102-verification.md` (11 lines)\n- edited: `CHANGELOG.md` (3 lines)'],
  ['Outcome', 'All three checks green — **PR-102 is verified end-to-end**. Nothing contradicts expectations.'],
];
EXPECT_SUMMARY.forEach(([title, bodyText], i) => {
  const sec = sum.children[i];
  assert(sec.querySelector('h4').textContent === title, 'summary section ' + i + ' title wrong');
  const blocks = parseBlocks(bodyText);
  const body = sec.querySelector('.sum-body');
  assert(body.children.length === blocks.length, 'summary section ' + i + ' body block count wrong');
  blocks.forEach((b, j) => {
    assert(body.children[j].innerHTML === (b.html || '&nbsp;'), 'summary section ' + i + ' block ' + j + ' not verbatim');
  });
});

/* ---- 10. error handling + retry (v3.6) ---- */
const S = k => snaps.filter(x => x.kind === k);

/* tool error UI: red row, verbatim message, "Try again" affordance */
assert(S('tool.error').length === 3, 'expected 3 tool errors, got ' + S('tool.error').length);
for (const sn of S('tool.error')) {
  assert(sn.cls.includes('err'), 'tool ' + sn.id + ' row must show the error state');
  assert(sn.msgText === sn.message, 'tool ' + sn.id + ' error message must be verbatim');
  assert(sn.msgRetry === 'Try again', 'tool ' + sn.id + ' must offer "Try again"');
}
assert(S('tool.error')[0].message === 'Search provider timeout — tool run failed', 'search error message wrong');
assert(S('tool.error')[1].message === 'Supabase rejected this request — MCP tools/list returned HTTP 400', 'connector error message wrong');
assert(S('tool.error')[2].message === 'Command failed — exit 1', 'command error message wrong');

/* retry: the same row clears the error and runs again */
assert(S('tool.retry').length === 3, 'expected 3 tool retries');
for (const sn of S('tool.retry')) {
  assert(sn.cls.includes('running') && !sn.cls.includes('err'), 'retry of ' + sn.id + ' must re-enter running state');
  assert(sn.msgGone, 'retry of ' + sn.id + ' must clear the error message');
}
assert(tools.get('ws4').durEl.textContent === 'retry · 1.4s', 'search retry label wrong');
assert(tools.get('c1').durEl.textContent === '2nd try · 1.2s', 'connector retry label wrong');
assert(tools.get('run1').durEl.textContent === '2nd try · 3.7s', 'command retry label wrong');

/* connector rejection banner: its own UI, verbatim, then live retry -> green */
const e1snap = S('conn.error')[0];
assert(e1snap.title === 'Supabase rejected this request', 'connector banner title wrong: ' + e1snap.title);
assert(e1snap.detail === 'MCP tools/list returned HTTP 400', 'connector banner detail not verbatim');
assert(e1snap.retry === 'Try again', 'connector banner must offer "Try again"');
const e1r = S('conn.retry')[0];
assert(e1r.cls.includes('retrying') && e1r.retry === 'Retrying…', 'connector banner must show the retry live');
const e1d = S('conn.done')[0];
assert(e1d.cls.includes('done') && e1d.title === 'Validated ✓ · 42 tools', 'connector banner must resolve green');

/* command error + the SAME command written again */
const cmd2 = tools.get('run1').cmdBody;
assert(cmd2.children.length === 8, 'retry command session line count wrong: ' + cmd2.children.length);
const errLines = cmd2.children.filter(c => c.className === 'cl err');
assert(errLines.length === 2, 'command session must show 2 error output lines');
assert(errLines[0].innerHTML.includes('Error: PR-102 marker missing in CHANGELOG — verification failed'), 'stderr line 1 not verbatim');
assert(errLines[1].innerHTML.includes('npm ERR! exit 1'), 'stderr line 2 not verbatim');
const prompts = cmd2.children.filter(c => c.className === 'cl in');
assert(prompts.length === 2, 'the same command must appear as 2 prompts (original + re-run)');
assert(prompts[0].innerHTML === prompts[1].innerHTML, 'retried command must be the SAME command text');
assert(S('cmd.error')[0].badge === 'failed · exit 1', 'command card must show failed badge');
assert(S('cmd.retry')[0].badge === 'retry · attempt 2', 'command card must show retry badge');
assert(S('cmd.done')[0].badge === 'exit 0 · 2nd try', 'command card must end with success badge');
assert(!cmdCards.get('cmd2').className.includes('failed'), 'command card must clear failed state on retry');

/* line-kind classes really land (in/sep/out/err) on the 17-line session */
const cmd1 = tools.get('grp').cmdBody;
const kinds = { 'cl in': 0, 'cl sep': 0, 'cl out': 0 };
for (const c of cmd1.children) kinds[c.className] = (kinds[c.className] || 0) + 1;
assert(kinds['cl in'] === 7, 'expected 7 prompt lines (cl in), got ' + kinds['cl in']);
assert(kinds['cl sep'] === 3, 'expected 3 separator lines (cl sep), got ' + kinds['cl sep']);
assert(kinds['cl out'] === 7, 'expected 7 output lines (cl out), got ' + kinds['cl out']);

/* the fold + error styles exist in the page (static CSS contract) */
const htmlSrc = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
assert(/\.file-card\.packed:not\(\.open\) \.file-body\s*\{\s*display:\s*none/.test(htmlSrc),
  'packed file card must truly FOLD (display:none) after writing');
assert(htmlSrc.includes('.err-banner') && htmlSrc.includes('.cmd-body .cl.err') && htmlSrc.includes('.err-msg'),
  'error UI styles must be present in the page');

console.log('ALL ' + passed + ' CHECKS PASSED — engine behavior verified');
