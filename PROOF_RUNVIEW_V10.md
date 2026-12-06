# PROOF — the live run view (Basel page) replaces Aether's old running display

Build: **`apk/aether-3.1.0-debug.apk`** — versionName `3.1.0-debug`, versionCode 49
md5 `e14357ca263941e93a8472164cba1787` · sha256 `4daaad43f50ec5bbb97bce23f2607c96a0febea787e585c8d3fc392602f70658`
(also distributed as `aether-v10-debug.apk`)

## What changed in this version

1. **The old running display is removed entirely.** `AgentTimelineView` is deleted and every
   proactive placement path (`RunView.place()`, `renderStaged()`) is gutted. Nothing of the
   legacy animation stack runs or renders.
2. **The approved Basel run page is wired in its place.** `RunView.java` = a mini-header
   (ic_launcher 22dp + `Aether · Live run` + the `run_status` label) over a WebView at
   dp(430) loading `file:///android_asset/runview/index.html`, attached once at
   `ChatActivity:1483`.
3. **Type bar and the top of the screen are untouched** — only the run surface changed.

## The shipped run surface (`android/app/src/main/assets/runview/`)

| file | bytes | role |
|---|---|---|
| `index.html` | 13,967 | the approved page structure (transcript, heads-up banner, file cards, summary in the ground) |
| `aether-run.js` | 56,327 | the approved event engine (stages, verbatim thinking, tool rows, command cards, file folding, auto-follow) |
| `aether-theme.css` | 11,628 | Basel Grotesk/Mono theme |
| `inapp.js` | 1,776 | in-app sizing shim (`#transcript{height:calc(100vh - 46px)}`); `native-bridge.js` deliberately absent |
| `fonts/` | 5 × woff2 | Basel Grotesk Regular/Book/Medium/Bold + Basel Grotesk Mono |

The design source, animation spec, reference page, and validation script live in
`docs/runview/` (`ANIMATION-SPEC.md`, `reference.html`, `validate-run.js`, `evidence/`).
The bytes in `assets/runview/` are the **built** page (design source + gate line + shim).

## Runtime contract

- Events enter the page via `window.AetherRun.emit(<json>)` → `RunBus.emit`; the page calls
  back through `AetherNative.status(...)` / `AetherNative.retry(...)`.
- `RunEvents` types: `run.start/done`, `tools.available`, `stage.open/close`,
  `thought.start/delta/done`, `answer.start/reset/delta/done`, `file.start/heads/delta/done`,
  `tool.add/state`, `summary.start/section`, `cmd.line/start`, `conn.error/retry`
  (deltas carry `t` + `text`; thinking is verbatim).
- Seeded console prefs (`aether_console.xml`) configure the demo run for the launcher showcase.

## What the real run proved (run 47690830910, live emulator)

The approved checklist was verified against the running page, driven by a real model
(see `PROOF_REAL_MODEL_RUN.md`):

| approved behaviour | observed live |
|---|---|
| heads-up own banner, left open | `Aether — Runtime Animations (Aether design system)` banner present |
| live tool/file rows | `Writing hello.txt` stage → file card `• hello.txt (write)` |
| file counter | `1 file · answer` |
| summary in the ground of Aether (structured) | `Task summary` · `Tools used` · `Files touched` · `Errors` |
| completion state | `Run complete` + the model's final answer `done` |
| old display absent | zero legacy "Used a tool ×" / "Read a Source ×" ghosts |

Screenshot evidence: `docs/evidence/real-model-47690830910-08-panel-live.png`,
`-09-file-card.png`, `-11-final.png`.
