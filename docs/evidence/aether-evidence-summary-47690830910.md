# Aether real-model UI evidence — run 47690830910

Branch `main`, commit `64393cf`-lineage (driver v15), repo `spencerbby8-gif/aether-ui-e2e`.
Workflow: `real-model.yml` → https://github.com/spencerbby8-gif/aether-ui-e2e/actions/runs/47690830910
Job: **success** (hardware-accelerated x86_64 emulator, Android/API 30, shipped APK
`aether-v10-debug.apk` = `e14357ca263941e93a8472164cba1787`).

Driver: `real_model_drive.py` — pure UI automation (uiautomator dumps + `input` taps/typing);
the arena API key is entered only through the app's masked field and is never persisted.

## What the device actually proved

| stage | result | what it establishes |
|---|---|---|
| BYOK form | OK | Provider connector **Custom OpenAI-compatible**; all 4 fields typed and read-back verified (key verified by 32-dot mask length only) |
| TEST & DISCOVER | **"Provider responded successfully with 39 models."** | a real `GET https://api.arena.ai/v1/models` from the emulator; the discovered model IDs fill the field |
| SAVE PROVIDER | OK | manage list shows `arena API` **verified** |
| Model selection | OK | composer chip = **`arena API · claude-coding-router-preview`** (chip-region ground truth) |
| Prompt | OK | 107 chars chunked-typed and read back exactly: *"Use the write_file tool to create hello.txt containing the single word hello, then reply with exactly: done"* |
| Run display | **PASS** | `panel_present` · `live_tool_or_file` (`Writing hello.txt` → file card `• hello.txt (write)`) · `answer_done` (`done`) · `status_complete` (`Run complete`) · `old_display_absent` (no legacy ghosts) · summary sections `Task summary` / `Tools used` / `Files touched` / `Errors` |

Verdict: **`PASS - real model drove the approved run display`**.

## Artifacts (this folder)

- `08-panel-live.png` — the approved run page rendering live during the run
- `09-file-card.png` — the live file card for `hello.txt` while the tool runs
- `11-final.png` — end state: `Run complete`, `1 file · answer`, ground summary, answer `done`
- `real-model-evidence.json` — machine verdict + timestamped step log
- `steps.log` — the full hands-on tap/typing trace (scrubbed)

Scrubs: `wiring/scrub_artifacts.py` + post-run scans — no key material in any artifact.

## Fixes the evidence produced (in the harness, all earlier failures were harness-side)

1. Custom preset must be selected before typing the URL (the OpenAI preset disables the field).
2. Discover-success = the filled Model-ID list; status/action row sit below the fold after fill.
3. Picker rows select via the parent row area; label taps can hit badges.
4. Composer-chip checks must be region-restricted (picker rows share the same model names).
5. Long prompts must be chunk-typed with read-back (`input text` truncates).
6. Boot ANR dialogs ("Pixel Launcher isn't responding") must be dismissed with *Wait*.

The app itself needed **no fix** during this test campaign — the shipped build passed as-is.
