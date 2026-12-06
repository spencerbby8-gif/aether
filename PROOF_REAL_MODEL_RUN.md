# PROOF — real-model hands-on UI test (arena API key, no mocks)

GitHub Actions run **47690830910** (workflow `real-model.yml`, repo
`spencerbby8-gif/aether-ui-e2e`) → **success** · verdict: **PASS — real model drove the
approved run display**.

This is the acceptance test the owner demanded: the app driven **by hand through its UI**
on a hosted Android 11 emulator, with a **real BYOK provider** (the owner's arena API key),
a **real model** (`claude-coding-router-preview`), and a **real prompt** — no mock provider,
no fixtures, no shortcut. Every action below is a UI tap/keystroke logged in
`docs/evidence/aether-evidence-summary-47690830910.md` and `steps.log`.

## The hands-on run, step by step

| # | what the "hands" did | what the app did |
|---|---|---|
| 1 | Model picker → **＋ Manage personal providers** → **Add a provider** | opens the personal-provider form |
| 2 | Provider connector spinner → **Custom OpenAI-compatible** | unlocks the URL field (OpenAI preset locks it) |
| 3 | Typed Display name `arena API`, base `https://api.arena.ai/v1`, the API key (masked field), Model IDs | all four fields read back verified (key verified by mask length only — never displayed) |
| 4 | **TEST & DISCOVER MODELS** | **"Provider responded successfully with 39 models."** — a real `GET /models` to the live arena endpoint; the 39 discovered IDs fill the field |
| 5 | **SAVE PROVIDER** | manage list shows `arena API` — **verified** ("A successful test is the only thing that marks a provider verified") |
| 6 | Picker → tapped the model rows until the composer chip read **`arena API · claude-coding-router-preview`** | selection applied; chip is ground truth |
| 7 | Typed the prompt (107 chars, chunked, read-back verified): *Use the write_file tool to create hello.txt containing the single word hello, then reply with exactly: done* | composer held the exact text |
| 8 | **Send** | the run display took over the run |

## What the run display showed (the approved page, live)

`RUN PANEL PRESENT` → `Writing hello.txt` (live tool stage) → **file card `• hello.txt (write)`** →
`1 file · answer` → `Task summary` / `Tools used` / `Files touched` / `Errors` →
**`Run complete`** → the model's answer: **`done`**.

## Verdict (machine-checked, `real-model-evidence.json`)

```json
{
  "panel_present": true,
  "live_tool_or_file": true,
  "answer_done": true,
  "status_complete": true,
  "old_display_absent": true,
  "runview_pipeline_events": 10
}
```

`PASS` requires all six. Screenshots: `docs/evidence/real-model-47690830910-08-panel-live.png`,
`-09-file-card.png`, `-11-final.png`.

## Found from the evidence, not guessed

Runs 1–18 of the harness exposed real UI mechanics (all app-side behaviour was correct;
every failure was the test harness misunderstanding the UI):

1. The **Provider connector preset locks the API base URL** (`enabled=false`) — typing into it
   silently does nothing; select *Custom OpenAI-compatible* first.
2. **TEST & DISCOVER is async and its result is the filled Model-ID list** — the status line and
   the action row scroll below the fold once 39 models fill the field.
3. **Keyboard state reflows the form** — one Back dismisses the keyboard, a second exits the form.
4. Picker **rows select on the parent row area**; tapping label text can hit child badges.
5. **Chip checks must be restricted to the composer region** — the picker's own rows contain the
   same model names (false positives).
6. `input text` **truncates long prompts** — chunked typing + read-back + retype is mandatory
   (the first real run answered a *clarifying question* to a truncated prompt).
7. Boot-time **"Pixel Launcher isn't responding" ANR dialogs** block every tap — dismiss with *Wait*.

## Key secrecy (standing rule, upheld)

- The arena key was entered **only** through the app's masked field; verification was by mask
  length/charset — the key was never printed, logged, screenshotted, or compared in plaintext.
- All evidence artifacts pass `wiring/scrub_artifacts.py`; post-run paranoia scans of every
  dump, logcat, and JSON found **zero** key material (only benign emulator strings).
- The key exists in exactly one place for the test lane: the GitHub Actions secret `ARENA_KEY`.

## Reproduce

`spencerbby8-gif/aether-ui-e2e` → workflow `real-model.yml` (dispatch on `main`) with the
`ARENA_KEY` secret set. The driver (`real_model_drive.py`) refuses to send a prompt unless
the composer chip shows the exact arena model — it will never "prove" a run on another model.
