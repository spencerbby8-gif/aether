# Aether Runtime Animations — Evidence & Spec (from video `1U5JBXFhyp65hFA33ho2OBncoKgaxo-eH`)

Source: Google Drive `Record_2026-11-28-23-34-45_a87fd7db6caa850b517aa6fa9d2fcd0e.mp4`
720×1600 portrait screen recording, 125.84 s, h264 51 fps, **audio track fully silent** (RMS 0.0 in every 2 s window — no narration, so all evidence is visual).

## Method (hard evidence trail)

1. Full-video contact sheets at 2 fps (13 sheets × 10 s) — `video-work/sheets/`
2. Full-resolution key frames at 10 timestamps — `video-work/key/t*.jpg` (copies in `evidence/`)
3. 10 fps probe windows at the three motion hotspots (stream 23.5–26.5 s, tool rows 50–54 s, entrance 41–44 s) — `video-work/probe/`
4. Per-pixel temporal diffs (PIL ImageChops) per region to locate every animated pixel and its cadence
5. Time-strips (same region × 16 consecutive frames) for the icon, tail dot, and tool rows — `evidence/*_strip.png`
6. Region statistics (median flat areas, dark-percentile glyph sampling) for the palette

## What the video shows (timeline)

| Time | State |
|---|---|
| 0:00–0:41 | **Thinking stream #1** — mono reasoning streams for ~41 s under a "Thinking…" header |
| 0:41 | Collapse → **"Thought for 49 seconds"**, answer text begins streaming ("Starting **PHASE 0 — TARGET + FILE VERIFICATION**…") |
| 0:43 | **Tool rows enter as loading skeletons**: `Loading Supabase tools…`, `Loading Connector tools…` |
| ~0:44 | Rows resolve → `List of Supabase tools  42 tools ˅`, `List of Vercel tools  53 tools ˅` (counts tick as inventory loads: "10 tools" observed before "53 tools") |
| ~0:45 | Nested group enters: `˅ >‿ Running commands 1` + child `˅ Using **Bash**` |
| 0:51–0:57 | **COMMAND card** streams the bash script (`$ cd /home/user/bb8 && git fetch origin …`) |
| ~0:57–1:00 | Completion: `Ran commands 1` (past tense, ink) + duration meta; `Used Bash` + `20s` |
| 1:00–1:03 | Answer text continues with **inline code chips** (`git`, `git show origin/main:…`, `2c896327fbfb653c…`) and inline bold |
| 1:04–1:18 | **Thinking stream #2** (mono with bold-mono headings like `0.3 Vercel production deployment status:`) |
| ~1:18 | More rows complete; `⚡ Supabase list projects` (green brand bolt) row; runs continue to cut at 2:05 |

## Palette (measured, ±2/255 JPEG tolerance)

| Role | Hex | Evidence |
|---|---|---|
| Canvas | `#FBFAF8` | median of flat areas (t2.0/t42.5) |
| User prompt card | `#EFEAE6` | median flat card area |
| Card/answer ink | `#2F2E2C` | dark-percentile glyph core |
| Ink secondary | `#55504D` | user-card text glyph core |
| Muted (labels, meta, loading) | `#A5A4A2` | faded stream glyph, meta counts |
| Faded stream tail | `#B9B5AF` … `#A5A4A2` (≈40–55 % opacity over ink) | bottom 1–2 lines of every stream |
| Inline code chip bg | `#F4F0EC` | median chip area (t118.5) |
| Hairline/border | `#E4E0DA` | rail & card borders |
| Stream-tail dot | `#1F1D1B` solid | dot crop |
| Supabase bolt | `#3ECF8E` (brand green) | t118.5 icon |
| Input bar | `#FFFFFF` | median |

## Typography (measured against 720 px width)

| Element | Spec |
|---|---|
| Reasoning/thought mono | ~15.5 px mono (SF Mono/JetBrains-like), line-height ≈ 28 px, ink; bold-mono for headings |
| Answer text | system sans ≈ 22 px / 1.35, ink; inline bold; inline code chips mono ≈ 15 px, padding 1 px 6 px, radius 5 px |
| "Thinking…" / "Thought for N seconds" | sans ≈ 17 px; "Thinking…" muted, "Thought…" ink |
| Tool row title | sans ≈ 19–20 px; meta count ≈ 15 px muted |
| COMMAND label | sans ≈ 12 px, uppercase, letterspacing ≈ .08 em, muted |
| COMMAND body | mono ≈ 15 px, `$ ` prompt prefix |

## A. Reasoning / thinking stream (the core animation)

Evidence: t=2.0, t=24.0, t=75.5, t=118.5 + `icon_strip.png`, `dot_full.png`, stream diffs.

1. **Header**: outline **brain glyph** ≈ 22 px (static — temporal diff of the icon box shows no shape rotation; the glyph never spins) + label `Thinking…` in muted. On completion the same header becomes `Thought for N seconds` in ink (N = real elapsed seconds, e.g. 48/49).
2. **Body**: monospace paragraphs on a **left hairline rail** (1 px `#E4E0DA`, x ≈ 78 px from frame left) with `•` bullets per block. Paragraph breaks = blank lines. Bold-mono supported.
3. **Streaming reveal**: text appears progressively; the **bottom ~2 lines are rendered at reduced opacity (≈40–55 %)** while fresh, then solidify as newer lines push in (auto-scroll). Both top and bottom edges of the viewport fade (mask gradient ≈ 48 px) — visible at t=2.0 where the top cut line "from origin/main" and the bottom line "Also the migration sha256…" are both faded while mid-body is crisp.
4. **Stream-tail dot**: solid black circle below the block (left-aligned with text). Measured at 10 fps: diameter oscillates **17 px ↔ 23 px (1.33× scale pulse)**, dark-area 232↔380 px, period ≈ 0.8–1.0 s, sinusoidal (ease-in-out infinite). See `dot_full.png`.
5. **Multiple blocks**: thinking blocks interleave with answers and tool rows (t=118.5 shows Thinking #2 after tool rows). A new block starts with a fresh "Thinking…" header.

## B. Answer / runtime text streaming

Evidence: enter-stack t=41.2–43.8, t=118.5.

- System sans 22 px; streams word-by-word with the same faded-tail treatment (t=42.3 "file in parallel:" still soft, crisp one frame class later).
- **Inline bold** spans render bold while streaming (`**working tree survived**` style emphasis).
- **Inline code chips**: bg `#F4F0EC`, mono, radius ≈ 5 px (t=118.5: `git`, `git show origin/main:…`, `2c896327fbfb653c…`).

## C. Tool rows — loading / running / done (runtime + loading animations)

Evidence: enter-stack (t=43.8), t=51.5, t=56.5, t=63.5, t=118.5, rows strips.

| State | Visual |
|---|---|
| **Loading** | Icon + muted text `Loading Supabase tools…` / `Loading Connector tools…` (t=43.8) |
| **Loaded** | Crossed-tools icon + ink `List of Supabase tools` + muted count `42 tools` + chevron `˅` (count ticks up while inventory arrives: `10 tools` → `53 tools` observed on the Vercel row) |
| **Running group** | `˅` + terminal glyph `>‿` + **muted** `Running commands 1` (present-progressive verb), child `˅ Using **Bash**` muted with bold tool name |
| **Done** | Verb flips to past + ink: `Ran commands 1`, `Used Bash`; duration meta appears (`2m`, `20s`) |
| **Brand tool** | Brand icon + ink name — `⚡ Supabase list projects` with green bolt `#3ECF8E` (t=118.5) |

Rows are expandable (chevrons) and nested one level (group → child tool → COMMAND card). No ring spinner exists anywhere in the reference — **the loading language is: muted color + progressive verb + the pulsing tail dot + "Loading …" skeleton rows.**

## D. Code running — COMMAND card

Evidence: t=51.5, t=56.5, t=63.5.

- Card: 1 px `#E4E0DA` border, radius ≈ 10 px, canvas/white fill.
- Header strip: `COMMAND` (uppercase, letterspaced, muted) + copy icon (two-rect glyph) at right.
- Body: mono 15 px ink; every command line prefixed `$ `; lines **stream** as the tool executes (t=51.5 shows `$ cd /home/user/bb8 && git fetch origin &&` partial, t=63.5 shows the full multi-command script wrapped across lines).
- While the output can scroll, a **↓ pill FAB** (white rounded pill, soft shadow, down-arrow glyph) floats at bottom-center over the card (t=63.5) to return to the stream tail.

## E. Composer chrome (runtime state)

Evidence: t=2.0, all frames.

- Input bar: white, radius ≈ 20 px, placeholder `What would you like to do?` muted.
- **While the run is active the send button becomes a dark rounded square (stop), ≈ 28 px, radius ≈ 8 px** — present in every streaming frame; reverts to the send arrow when idle.
- Footer inside the bar: `⊞ Agent ˅` left, `Model ˅` right.
- Transcript follows the tail; copy glyph appears beside finished blocks (right-aligned above each block).

## Micro-animation summary (what must be rebuilt)

1. **Pulsing tail dot** — 1.0↔1.33 scale, ~0.9 s ease-in-out loop (the universal "working" indicator)
2. **Faded-tail streaming reveal** — new text at ~40–55 % opacity, solidifies as it scrolls up (both text styles)
3. **Edge mask fades** — top/bottom ≈ 48 px gradient over stream viewports
4. **"Thinking…" → "Thought for N seconds"** header swap (color + label change, brain glyph constant)
5. **Tool-row state machine**: loading-skeleton → loaded (ticking count) → running (muted, progressive verb) → done (ink, past verb + duration)
6. **COMMAND card** line streaming + copy affordance + ↓ pill when scrolled
7. **Composer stop-square** while running
8. Smooth auto-scroll that trails the stream tail

## Fidelity checklist for the build

- [x] Palette + typography tables reproduced
- [x] Brain glyph, crossed-tools glyph, terminal glyph, Supabase bolt (SVG, stroke ≈ 1.8 px)
- [x] Pulsing dot measured values (17↔23 px, 0.9 s)
- [x] Faded-tail stream (mono + sans) with bold + inline-code chips
- [x] Tool-row 4-state machine with ticking counts
- [x] COMMAND card with `$` streaming + copy + ↓ pill
- [x] Stop-square composer state
- [x] Scripted demo replaying the video's exact choreography (Thinking → Thought-for → answer → loading rows → running → COMMAND stream → done → Thinking #2 → brand row)

## Rewatch addendum (second full pass, 2026-12-05)

New facts caught on rewatch (probes `probe/swap*`, `probe/enter*`, t24/t75.5 line-luminance scans):

1. **Inline code chips exist INSIDE the mono reasoning stream** — `git status --porcelain`,
   `git add -A`, `git commit --amend`, `git bundle create` render as beige rounded chips
   within the mono text (t=75.5 region), the same chip style as in answer text.
2. **The tail fade is a 2–3 line gradient, deeper than first measured** — line-luminance
   scan at t=24.0 shows ink-luminance 150 (crisp) → 196 → 237 → 247 → 250 across the last
   four lines: the freshest line sits at ≈35 % of full ink before solidifying.
3. **Tool rows insert instantly (≤ 0.1 s)** — no opacity ramp across the 10 fps entrance
   probe (row-area mean luminance steps 242.8 → 245.6 in one frame). Only the text
   content fades; row insertion itself is immediate.
4. The `Thought for N seconds` swap keeps the full mono body in place — there is no
   collapse animation of the reasoning text.

## Aether design-system mapping (measured from device screenshots)

Sources: `uploads/Screenshot_2026-12-05-01-09-13…` (chat + runtime cards),
`…-01-03-35…`, `…-08-54-57…` (connector sheet), `…-09-01-36…` (agent report).

| Token | Value | Source |
|---|---|---|
| Canvas | `#0C0D12` | sampled app background |
| Card / bubble / stage card | `#1B2131` | sampled |
| Composer well | `#151B27` | sampled |
| Accent (links, send, active) | `#6FA8FF` | sampled send button + "Configure permissions ›" |
| Status dot | `#3ECF8E` | green dot on "Gathering information" card |
| Error text | `#E5646C` | "Provider error: timeout" / OAuth failure text |
| Display + chat type | script/handwriting face ("Aether" wordmark, bubble copy) | screenshots |
| Code type | mono | reasoning + COMMAND card in reference video |

Aether's own runtime language (from the chat screenshot) = **stage cards**:
`Understanding the task` ("Reasoning happens before any tool runs. Private thoughts are
never shown.") / `Writing` (waveform tile) / `Gathering information` (search tile, right
meta "1 step", "• Used a tool" subtitle, green status dot, chevron). The rebuild maps the
video's animations onto these cards: the thinking stream lives in an expanded
"Understanding the task" card, tool rows + COMMAND card in "Gathering information",
answer streaming in "Writing"; the measured pulsing dot drives the live card indicator
(1.0↔1.33 @ 0.9 s), and the composer reproduces the app's stop-square ↔ blue-send states.

---

## v3 addendum — activity-driven rebuild (2026-12-05, follow-up)

User requirements for this revision: **do not change the Aether type bar / UI**;
the animation must be **driven by the AI's actual activities during a run**;
thoughts must be the **model's actual thoughts**, run for **any duration**, and
**close cleanly when thinking finishes — a thought is NEVER discarded**
(clarification 2026-12-05); file writes/edits must stream **just the way
thinking loads**, then **pack with the file name on top**; upgrade clarity so
the panel showcases **everything the agent is doing while doing it**; the view
must **move up gradually and smoothly, following the model**, so the user never
scrolls to find the run.

### Event contract (`aether-run.js` — RunBus)
Every visual change is a reaction to an event. The demo feeds the events from a
scripted scenario (`scenario()`); in the app the identical events are emitted by
the agent runtime (thought deltas from the model stream, tool lifecycle
callbacks, command stdout, answer deltas). Renderer needs no changes to go live.

| event | payload | effect |
|---|---|---|
| `run.start` | — | user bubble + send button → stop state |
| `stage.open` | id, kind, title, sub, meta | new live stage card |
| `stage.meta` | id, sub?, meta? | live counter updates ("1 step"→"2 steps") |
| `stage.close` | id, sub?, meta? | done (green dot) + **collapses** so the live stage stays in view |
| `thought.start` | id, stageId | mono stream block + tail dot |
| `thought.delta` | id, text | **verbatim append** (engine only ever appends) |
| `thought.done` | id, seconds | **closes the thought**: tail solidifies, dot stops; stage meta → "Thought for N seconds" |
| `file.start` / `file.delta` / `file.done` | id, stageId, name, mode / id, text / id | file content streams **exactly like a thought loads**, then **packs into a card with the file name on top** (compact, tap to expand) |
| `answer.done` | id | answer tail solidifies (stream closed) |
| `tool.add` | id, stageId, glyph, label, nested | tool row (loading) |
| `tool.state` | id, state, label?, meta?, dur? | 4-state machine: loading → done/running with ticking meta + duration |
| `cmd.start` / `cmd.line` | id, toolId, text | COMMAND card, live `$`-prompted stdout streaming with ↓-pill |
| `answer.start` / `answer.delta` | id, stageId, text | sans answer with **bold** + `code` chips, faded-tail reveal |
| `now` | text, active, step? | NOW bar = "everything he's doing, while doing it" |
| `run.done` | — | send button → send state |

### Thought lifecycle (rule 2 — CORRECTED 2026-12-05, supersedes the earlier
"discard semantics" text) A thought stream is the model's actual thought,
rendered verbatim. **A thought is NEVER discarded.** The agent thinks for as
long as it needs — any duration — and the thought CLOSES cleanly when it
finishes: the faded tail solidifies into finished text, the tail dot stops,
and the header reports "Thought for N seconds". There is no discard state in
the engine or the visuals.

### File writes/edits (user requirement 2026-12-05)
While the agent writes or edits a file, the content streams **exactly the way
thinking loads** (same mono stream, faded tail, pulsing tail dot). When it
completes, the stream **packs**: the same content is wrapped in a card with
the **file name on top of it** (e.g. `docs/PR-102-verification.md`,
`CHANGELOG.md`), shown compact (faded bottom edge) and expandable on tap; the
meta reads "written · N lines" / "edited · N lines". A write and an edit are
both demonstrated in the run.

### Auto-follow (rule 3)
`#transcript` scrolling is owned by a rAF lerp (factor 0.085 ≈ gradual,
smooth easing toward the live edge; 1.0 under `prefers-reduced-motion`).
Scrolling up (wheel/touch/keys) pauses the follow and shows a **"↓ Jump to
live"** pill; clicking it — or scrolling back to the bottom — resumes it.
Finished stage cards collapse to single rows, so the live work is always near
the viewport's focus point.

### NOW bar (clarity upgrade)
A slim strip under the header shows the current activity and step counter
("Understanding the task · thinking · thought streaming", "Gathering
information · running commands 1 · command 4/10", "Writing · composing the
final report"), with a pulsing dot + shimmer sweep while the run is active.

### Unchanged (per user constraint)
Header, stage-card design, composer / type bar, pill row, send button, and all
tokens in `aether-theme.css` are exactly as measured and shipped in the v2
Aether rebuild. Only engine behavior (`aether-run.js`) and small animation-only
styles (NOW bar, follow pill, discard markers, tail opacities) were added.
`reference.html` + `aether-runtime.js` remain the archived reference-styled build.

### v3.1 — live web-search list + hardening pass (2026-12-05)

**Web searches under "Gathering information" (user request):** a
"Searching the web" tool row carries a working **▾** that opens the full list
of every search the agent made — **any amount** — each entry streaming in live
as `searching…` and resolving to its **URL** (clickable, `target=_blank`,
only `http(s)` schemes are ever linked) with result count. Rows tick their
count live ("1 search" → "4 searches") and the NOW bar names the live query.
The demo performs 4 searches interleaved with the running commands.

New events added to the contract:

| event | payload | effect |
|---|---|---|
| `websearch.start` | toolId, id, query | pending entry in the row's expandable list |
| `websearch.done` | toolId, id, url, results? | entry resolves to the URL + result count |

**Every "▾" now works** (no dead chevrons): the web row opens its URL list,
the command row opens/closes its COMMAND card (auto-opens while running), and
any other row opens a one-line status detail derived from its own event data.

**Hardening sweep (bug check) — findings fixed/verified:**
1. `cmd.start` crash path if its tool row was missing → falls back to a safe
   host entry (fixed in v3, re-verified).
2. `tool.state` on a non-row tool entry could throw → guarded `!t.row`.
3. Dead chevrons (visual-only affordances) → all rows now toggleable.
4. URL injection surface: `websearch.done` only promotes `http(s)` strings to
   anchors; anything else renders as inert text.
5. Node harness `validate-run.js` executes the REAL handlers over the full
   scenario (stub DOM): **150/150 checks passed** — including byte-verbatim
   thought/answer reconstruction, discard-stop (late delta dropped), 4/4
   linkable search URLs, 10/10 command lines, and full reference integrity
   (no use-before-create, no duplicate ids).
6. Verified unchanged: Aether chrome, type bar, `aether-theme.css`,
   `reference.html` archive — untouched this pass.

### v3.2 — corrections (2026-12-05, user clarification)
1. **Thoughts are never discarded** — the earlier "discard = STOP" demo and all
   its visuals (stop-caret, "thought discarded" badge, discard event) are
   REMOVED from the engine and the run. The agent thinks for any duration and
   the thought closes cleanly when it finishes (tail solidifies, dot stops,
   "Thought for N seconds"). Anything above that describes discarding is
   historical and superseded by "Thought lifecycle".
2. **File writes/edits** stream exactly like thinking loads, then pack into a
   card with the file name on top (see "File writes/edits" above). The run
   demonstrates one write (`docs/PR-102-verification.md`) and one edit
   (`CHANGELOG.md`).
3. Re-validated with the Node harness (`validate-run.js`): **177/177 checks
   passed** — verbatim reconstruction of both thoughts, both answers and both
   files; thoughts close on finish with no discard state in the engine;
   packed file cards carry the verbatim name on top and the verbatim content
   inside; 4/4 search URLs linkable; full reference integrity.

### v3.3 — reading files + strict model-position serialization (2026-12-05)

**Gap audit result:** the demo had no reading-files visualization and its
timeline overlapped processes (searches ran while commands streamed). Both are
fixed.

**Reading files (eye + ✓):** `read.start` opens a tool row marked with an
**eye symbol** ("Reading files…"). The task **persists and holds open** while
the agent reads. Its list **loads upward exactly like the thinking stream**
(same mono body, faded-tail reveal, pulsing tail dot): each `read.file` event
lists a file path verbatim; the file currently being read carries the **eye
mark**, and once it has been read it gets **"✓" in front of it**. `read.done`
marks the last file ✓, stops the dot, and the row reports "Read files · N
files" with its duration.

| event | payload | effect |
|---|---|---|
| `read.start` | id, stageId | eye row + holding open stream list |
| `read.file` | id, path | new file enters the list (eye = reading now); previous file gets ✓ |
| `read.done` | id, dur? | last file gets ✓; task closes cleanly |

**Process serialization (model position):** everything in the run is decided
by the position of the model. Each process **waits for the previous process to
FINISH** before the next begins — tool listings run twice or more (Supabase
tools listed at 2×, connector tools 1×) but never overlap; web searches run
one at a time; commands start only after every search completes. The harness
proves it: 13 ordered process windows (thoughts, listings, reading, searches,
commands, files, answers) with **zero overlap**.

Re-validated: **219/219 checks passed** (`node validate-run.js`) — adds the
verbatim read list + ✓ states + hold-open check and the serialization proof
on top of the previous 177.

### v3.4 — task summary, checkpoints, no auto-collapse, arranged commands (2026-12-05)

**Total task summary (user request):** at the end of the run, after the work
finishes, a **Task summary** block is written — a fully structured, plain-
language account of the whole job with five sections: *Task given · What I
did · Verification results · Files · Outcome*. It is **not a collapsible
stage** — no chevron, always fully visible, with the same answer typography,
bullets and code chips. Events: `summary.start {id}` then
`summary.section {id, title, body}` (added section by section).

**Heads-up checkpoints (user request):** wherever the agent writes or edits a
file it writes a **Checkpoint heads-up FIRST** — a separate visible callout
("Writing `docs/PR-102-verification.md` — the full Phase-0 verification
report…"). It **stays OPEN**; only the user may collapse it (its own chevron).
Event: `file.heads {id, stageId, text}`.

**No auto-collapse after writing (user request):** file cards now pack with
the file name on top but stay **open** after writing (the user's chevron
collapses them), and **Writing stages never auto-fold** — the agent's write-up
and heads-ups remain visible; only the user may collapse them. Thinking and
gathering stages still fold to a single row when done.

**Commands arranged properly (user request):** the COMMAND card now shows a
real shell session — one command per `$` line (the mashed `cd … git fetch`
and `curl | python3` lines are split correctly), each output under its
command, and `=== section ===` separators styled as small-caps dividers
(prompts in ink, outputs muted). 17 arranged lines.

Re-validated: **264/264 checks passed** — adds verbatim checkpoint texts,
open-state rules (cards/heads-ups open, write stages not collapsed, activity
stages folded), and byte-verbatim summary sections (5/5) on top of the
previous 219.

---

## v3.5 addendum — corrections from home-screen re-inspection (2026-12-05)

Sources re-examined: `uploads/Screenshot_2026-12-05-01-03-35…` (idle chat home),
`…-01-09-13…` (running chat), `…-01-10-57…` (error + try-again), `…-09-00-12…`
(OAuth callback), `…-09-01-36…` (repo answer), `…-08-54-57…` (Supabase connector
sheet), `…-01-09-13…` arena tab + `video-work/crops/aether-screens.png` composite.

1. **REAL FONT — Choco Cooky.** Every Aether screen renders the bubbly marker
   handwriting face **Choco Cooky** (Samsung), not a Segoe-Script-class face.
   Evidence side-by-side: `evidence/11-font-match.png`. The exact webfont is now
   embedded locally at `fonts/Chococooky.woff` via `@font-face` (local() first for
   devices that have it). `--a-hand` and `--a-sans` both lead with "Choco Cooky";
   `--a-mono` (code/commands) unchanged.
2. **File packages COLLAPSE after writing.** `file.done` → `.file-card.packed`
   (no `open`) — the stream packs with the file name on top and folds; the user
   may expand it. The heads-up/checkpoint text is **never inside** the file card.
3. **Heads-up checkpoints stay OPEN** (`.heads-up.open`, user-only chevron) —
   written separate at every file write/edit, right at that position.
4. **Summary is written "in the ground of Aether"** — NOT a banner/card.
   `.summary-card` → `.summary-block`: bare content on the canvas, hand-underlined
   headings (matching the chat screen's underlined section heads), full structured
   sections, never collapsible.
5. **Composer/home-screen blend** (from idle + running screenshots):
   - Send button = **blue rounded-square** (radius 17px) with paper-plane when
     idle; dark rounded-square with stop square while running (was: circle).
   - Provider row ("one AI API key · deeposeek…") = plain **accent-blue text**
     (no chip background), matching the home screens.

Everything else (thoughts verbatim + never discarded, upward loads, eye/✓ reads,
serialized processes, 17-line arranged COMMAND session, heads-ups, total summary
content structure, auto-follow, now-bar, Aether chrome) unchanged from v3.4.
Behavior contract re-verified: **266/266 validator checks pass** (file cards
asserted packed+not-open; heads-ups asserted open + outside the file package).

---

## v3.6 addendum — video-exact fonts, true file fold, error + retry (2026-12-05)

1. **FONT — the exact fonts of the Arena AI video (Drive, 82 MB).** The run UI
   in the video is Arena's own UI: **Basel Grotesk** (sans — thoughts, tool rows,
   chat, labels) and **Basel Grotesk Mono** (COMMAND card streams). Verified
   glyph-for-glyph against frames t51.5/t63.5: `evidence/12-font-match-video.png`.
   The five files Arena serves (`Basel_Grotesk_{Regular,Book,Medium,Bold}` +
   `Basel_Grotesk_Mono_Regular` woff2) are embedded at `fonts/` and set as
   `--a-hand` / `--a-sans` / `--a-mono`. (Choco Cooky from v3.5 removed.)
   NOTE: a v3.5 theme edit had silently no-op'd — the old Segoe-Script chain was
   still shipping; now fixed with hard assertions.
2. **File cards TRULY FOLD after writing.** The packed card previously showed a
   120px masked peek; now `.file-card.packed:not(.open) .file-body { display:
   none }` — the card collapses to the file name bar ("written/edited · N lines")
   the moment writing finishes; tapping the name bar expands it. Verified by
   static CSS contract in the validator. Applies to every write/edit anywhere.
3. **Heads-up checkpoints: own banner, always open, never inside the file
   package.** Each checkpoint text sits on its own accent-bar banner
   (`.heads-up.open`), the file card contains ONLY the file, and the validator
   proves `heads ∉ file-card.children` + heads stay open.
4. **ERROR HANDLING + RETRY (new).** Every failure has visible UI:
   - *Tool running error* → row turns red (`.tool-row.err`), exact message in an
     error strip (`.err-msg`), with a "Try again" affordance. `tool.retry` clears
     it and the same row runs again ("retried · running…").
   - *Connector rejection* ("Supabase rejected this request — MCP tools/list
     returned HTTP 400") → its own red banner (`.err-banner`, Aether's
     "Provider error: …" pattern) + "Try again"; `conn.retry` → "Retrying…" →
     `conn.done` → green "Validated ✓ · 42 tools".
   - *Command failure* → `.cl.err` stderr lines + "failed · exit 1" badge
     (`.c-badge`); when the model writes the SAME command again `cmd.retry`
     shows "retry · attempt 2" on the same card → `cmd.done` "exit 0 · 2nd try".
   Also fixed: `cmd.line` now applies `cl in|sep|out|err` kind classes (the
   arrangement CSS from v3.4 finally lights up: 7 prompts / 3 separators /
   7 outputs on the 17-line session).
   Scenario: a serialized "errors, retries, connector health" gather (79.8–90.4)
   demonstrates search timeout→retry, Supabase rejection→retry, and
   `npm run verify` failing→same command re-run→exit 0. The end summary gains an
   **"Errors and retries"** section (6 sections total).
   Behavior contract: **343/343 validator checks pass** (was 266).
