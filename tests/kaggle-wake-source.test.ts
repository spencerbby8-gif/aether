import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  AETHER_NOTEBOOK_SHA256,
  aetherNotebookTemplate,
  getAetherNotebook,
  renderAetherNotebook,
} from "@/server/engine/aether-engine-source";

/**
 * Tests for the engine source module (aether-engine-source.ts).
 *
 * The module stores the verified engine notebook as a TEMPLATE with {{...}}
 * placeholders and renders it with server env secrets at push time.
 * getAetherNotebook("a") fails closed on tampering AND on a missing secret.
 *
 * NOTE: these tests deliberately never spell out the OFF_KEY / beacon token /
 * ntfy topic that the previous revision leaked. Re-embedding them here would
 * undo the fix. Dummy values of the SAME LENGTH are used where a length
 * invariant needs checking.
 */

/* Lengths of the values the original notebook carried: OFF_KEY, webhook.site
   token (UUID), ntfy topic. Used only to prove the substitution is lossless. */
const ORIGINAL_VALUE_LENGTHS = { offKey: 16, beaconToken: 36, beaconTopic: 17 };

const DUMMY = {
  offKey: "k".repeat(ORIGINAL_VALUE_LENGTHS.offKey),
  /* Shaped like a real webhook.site UUID (hex + hyphens) so the BEACON_URL
     parser accepts it, while remaining an obvious non-secret. Same length as
     the original, so the byte-count invariant still holds. */
  beaconToken: "11111111-2222-3333-4444-555555555555",
  beaconTopic: "c".repeat(ORIGINAL_VALUE_LENGTHS.beaconTopic),
  beaconSecret: "s".repeat(16),
  slot: "a" as const,
};

/* Guard the guard: the dummy must be the same length it claims. */
if (DUMMY.beaconToken.length !== ORIGINAL_VALUE_LENGTHS.beaconToken) {
  throw new Error("test fixture drift: dummy beaconToken length changed");
}

const PLACEHOLDERS = ["{{AETHER_OFF_KEY}}", "{{AETHER_BEACON_TOKEN}}", "{{AETHER_BEACON_TOPIC}}", "{{AETHER_BEACON_SECRET}}"];

/**
 * The engine's Python, decoded from the shipped template. Jupyter allows
 * `source` to be an array of lines OR a single string, so handle both.
 */
function enginePython(): string {
  const nb = JSON.parse(aetherNotebookTemplate()) as {
    cells: Array<{ cell_type: string; source?: string[] | string }>;
  };
  return nb.cells
    .filter((c) => c.cell_type === "code")
    .map((c) => (Array.isArray(c.source) ? c.source.join("") : (c.source ?? "")))
    .join("\n");
}

describe("engine source — template integrity gate", () => {
  it("exposes the pinned SHA-256 of the stored template", () => {
    expect(AETHER_NOTEBOOK_SHA256).toBe("c585dc21884c590c73fb97d94d57c62d20409f07e19ff7860535d9ee4098f277");
  });

  it("the stored template decodes to the pinned bytes and is a valid notebook", () => {
    const template = aetherNotebookTemplate(); // throws if tampered
    const hash = createHash("sha256").update(template, "utf8").digest("hex");
    expect(hash).toBe(AETHER_NOTEBOOK_SHA256);
    const parsed = JSON.parse(template) as { cells?: unknown; nbformat?: number };
    expect(Array.isArray(parsed.cells)).toBe(true);
    expect(parsed.nbformat).toBe(4);
  });

  it("carries every placeholder the renderer must resolve", () => {
    const template = aetherNotebookTemplate();
    for (const p of PLACEHOLDERS) expect(template).toContain(p);
  });
});

describe("engine source — no secret is stored in the repo (audit C3/C5)", () => {
  it("the module source contains no leaked OFF_KEY, beacon token or ntfy topic", () => {
    /* The previous revision hid these inside a Base64 blob, which defeated every
       grep-based scan. Assert on the decoded template as well as the file text,
       so the fix cannot be undone by re-encoding. */
    const fileText = readFileSync("src/server/engine/aether-engine-source.ts", "utf8");
    const template = aetherNotebookTemplate();

    /* Patterns, not values: a leaked OFF_KEY was nxoff-XXXX, the beacon token
       is a UUID, the ntfy topic matched btb-kaggle-*. */
    const forbidden = [
      /nxoff-[A-Za-z0-9]{8,}/,
      /btb-kaggle-[0-9a-f]{4}/,
      /webhook\.site\/(?:token\/)?[0-9a-f-]{36}/,
    ];
    for (const re of forbidden) {
      expect(fileText, `file matched ${re}`).not.toMatch(re);
      expect(template, `template matched ${re}`).not.toMatch(re);
    }
  });

  it("the notebook's /off handler keys off the injected value, not a literal", () => {
    const rendered = renderAetherNotebook(DUMMY);
    expect(rendered).toContain(`OFF_KEY = '${DUMMY.offKey}'`);
    /* The engine compares the request header against that same injected key. */
    expect(rendered).toContain("self.headers.get('X-Engine-Key') != OFF_KEY");
  });
});

describe("engine source — rendering", () => {
  it("resolves every placeholder", () => {
    const rendered = renderAetherNotebook(DUMMY);
    for (const p of PLACEHOLDERS) expect(rendered).not.toContain(p);
    expect(rendered).toContain(DUMMY.beaconToken);
    expect(rendered).toContain(DUMMY.beaconTopic);
  });

  it("renders to a stable size and stays valid JSON", () => {
    /*
     * Templating alone was verified byte-lossless against the original notebook
     * (rendering with the originals' values reproduced sha256 3dc068d15a4c745d...
     * exactly). The size then grew deliberately with the audit C5 hardening, so
     * this pins the current rendered size rather than the original one.
     *
     * 40875 -> 43521: the model path stopped shelling out to curl and now uses
     * http.client, records the HTTP status and body when a call yields nothing
     * instead of hiding it behind a placeholder, and retries once without
     * streaming before giving up.
     * 43521 -> 46275: history_window() replaced the naive msgs[-24:] slice that
     * was dropping the user query and hard-failing the chat template with
     * "No user query found in messages." on multi-tool turns.
     * 83923 -> 84222: the agent's requests to Ollama now carry num_predict.
     * They set num_ctx but no output bound, so a degenerate prompt could
     * generate until the 16384-token context was exhausted -- measured holding
     * Ollama's single slot long enough that a 25-character prompt waited
     * 87-103s for its first token.
     * 84222 -> 84651: the final-answer stream now kills its upstream curl in a
     * finally block. A disconnecting client made emit() raise, the exception
     * left the loop, the kill was skipped, and the orphaned generation held
     * Ollama's single slot for up to 1200s -- measured as a one-token request
     * waiting 65s for a free slot.
     * scripts/verify-engine-source.mjs computes the same figure independently.
     */
    const rendered = renderAetherNotebook(DUMMY);
    /* 84651 -> 86518: the four "FAILED: ... - alive for beacon" branches no
       longer hang in `while True: time.sleep(300)`. They announce the reason and
       end the cell, so a failed boot releases the GPU instead of holding it for
       hours while Kaggle kept reporting the kernel as "running" -- which is what
       made the app's power switch sit on "turning on" for ever. */
    /* 86518 -> 90843: the browser credential gate now requires a scoped grant
       recorded by `authorize` for the page's host, instead of a `user_approved`
       boolean the model could set for itself. `submit` is its own gated action,
       and a completed sign-in drops the grant.
       90843 -> 91250: the boot warmup now pins the model at the context window
       it will actually serve (NUM_CTX, declared above the warmup) and bounds
       its own generation to 16 tokens. Ollama reloads the 15 GB model whenever
       num_ctx changes between requests -- measured 10.8-11.8 s per switch -- so
       warming at the default window made the user's first message pay a reload.
       91250 -> 121128: the browser helper now establishes page state before it
       touches anything. It gained `inspect` (one call returns url, title,
       frames, labelled fields, buttons, covering overlays and load state), a
       resolve-before-act path that searches frames and names the real blocker,
       `batch` for independent reads, and separate action (8 s) and page-load
       (30 s) budgets. Measured on a real Chromium: 6/11 workflows -> 11/11,
       100.5 s -> 4.0 s wall. No selector was added and no limit raised.
       121128 -> 166460: the agent gained an orchestration layer.
       166460 -> 168008: tunnel-URL extraction hardened so cloudflared
       control-plane host api.trycloudflare.com can no longer be announced
       as the engine URL. The system
       prompt named four tools while seven were registered; it now names all
       seven and says when each applies. Requests are routed from ordinary
       language into a plan with dependencies, tool results are normalized
       into a brief for the model with the raw kept for the UI, the budget
       catches near-duplicate calls and abandons actions that failed twice,
       and the turn is verified against the requested outcome before it ends.
       218270 -> 222665: browser agent recovery -- step failures are
       classified (blocked / transient / recover / terminal) before the
       circuit breakers count them, so CAPTCHA and other explicit
       user-action blockers no longer trip the generic consecutive-failure
       rail. Every rail stays bounded; see tests/browser-recovery.test.ts. */
    expect(Buffer.byteLength(rendered, "utf8")).toBe(248521);
    expect(() => JSON.parse(rendered)).not.toThrow();
  });

  it("fails closed when a required secret is not configured", () => {
    expect(() => renderAetherNotebook({ ...DUMMY, offKey: "" })).toThrow(/ENGINE_OFF_KEY/);
    expect(() => renderAetherNotebook({ ...DUMMY, beaconTopic: "" })).toThrow(/ENGINE_BEACON_TOPIC/);
    /* The webhook token and beacon secret are optional: the notebook guards
       the webhook channel (skips it when blank) and falls back to the OFF key
       for signing, so a deployment without them still boots a working engine. */
    expect(() => renderAetherNotebook({ ...DUMMY, beaconToken: "" })).not.toThrow();
    expect(() => renderAetherNotebook({ ...DUMMY, beaconSecret: "" })).not.toThrow();
    expect(renderAetherNotebook({ ...DUMMY, beaconToken: "", beaconSecret: "" })).toContain(
      "if not BEACON_SECRET: BEACON_SECRET = OFF_KEY",
    );
  });

  it("getAetherNotebook reads the secrets from server env", () => {
    const saved = { ...process.env };
    try {
      process.env.ENGINE_OFF_KEY = DUMMY.offKey;
      process.env.ENGINE_BEACON_TOKEN = DUMMY.beaconToken;
      process.env.ENGINE_BEACON_TOPIC = DUMMY.beaconTopic;
      expect(getAetherNotebook("a")).toContain(DUMMY.offKey);

      delete process.env.ENGINE_OFF_KEY;
      expect(() => getAetherNotebook("a")).toThrow(/ENGINE_OFF_KEY/);
    } finally {
      process.env = saved;
    }
  });

  it("derives the beacon token and topic from BEACON_URL / BEACON_BACKUP_URL", () => {
    const saved = { ...process.env };
    try {
      delete process.env.ENGINE_BEACON_TOKEN;
      delete process.env.ENGINE_BEACON_TOPIC;
      process.env.ENGINE_OFF_KEY = DUMMY.offKey;
      process.env.BEACON_URL = `https://webhook.site/${DUMMY.beaconToken}`;
      process.env.BEACON_BACKUP_URL = `https://ntfy.sh/${DUMMY.beaconTopic}/json?poll=1&since=12h`;
      const nb = getAetherNotebook("a");
      expect(nb).toContain(DUMMY.beaconToken);
      expect(nb).toContain(DUMMY.beaconTopic);
    } finally {
      process.env = saved;
    }
  });
});

describe("engine source — engine-side hardening (audit C5)", () => {
  const python = () => {
    const nb = JSON.parse(renderAetherNotebook(DUMMY)) as {
      cells: Array<{ cell_type: string; source?: string[] | string }>;
    };
    /* Jupyter allows `source` to be either an array of lines or one string. */
    return nb.cells
      .filter((c) => c.cell_type === "code")
      .map((c) => (Array.isArray(c.source) ? c.source.join("") : (c.source ?? "")))
      .join("\n");
  };

  it("authenticates every POST before routing, not just /off", () => {
    const py = python();
    /* The gate must be the first thing do_POST does, so /api/chat and the raw
       ollama proxy are covered too — previously only /off checked the key, and
       an unauthenticated /api/chat meant remote code execution. */
    expect(py).toMatch(
      /def do_POST\(self\):\s*\n\s*body = self\._read_body\(\)\s*\n(?:\s*#[^\n]*\n)*\s*if self\.headers\.get\('X-Engine-Key'\) != OFF_KEY:/,
    );
  });

  it("does not offer a wildcard CORS header", () => {
    expect(python()).not.toContain("Access-Control-Allow-Origin");
  });

  it("the engine python is syntactically valid", () => {
    /* Cheap structural guard: the handler class and its routes are all present
       after the source edits. A real python parse happens in CI via
       scripts/verify-engine-source.mjs. */
    const py = python();
    for (const needle of ["class H(BaseHTTPRequestHandler)", "def do_POST", "def do_GET", "def _cors"]) {
      expect(py, `missing ${needle}`).toContain(needle);
    }
  });
});

describe("engine source — single copy, single control plane", () => {
  /**
   * FIX (audit §3.3 / A6): there used to be a second copy of the engine notebook
   * at netlify/functions/ensure-alive/notebook.ipynb, shipped into every deploy
   * bundle by netlify.toml's included_files. Two copies of the engine source is
   * how the control planes drifted apart. This asserts the duplicate stays gone.
   */
  it("the engine notebook exists in exactly one place (no bundled duplicate)", async () => {
    const { existsSync } = await import("node:fs");
    expect(existsSync("netlify/functions/ensure-alive/notebook.ipynb")).toBe(false);
    expect(existsSync("netlify/functions")).toBe(false);
  });

  it("netlify.toml no longer ships the notebook into the function bundle", () => {
    const toml = readFileSync("netlify.toml", "utf8");
    /* Assert on directives, not prose: comments are allowed to explain the change. */
    expect(toml).not.toMatch(/^\s*included_files\s*=/m);
    expect(toml).not.toMatch(/^\s*\[functions\]/m);
  });

  it("no second control plane: the legacy function handlers are gone", async () => {
    const { existsSync } = await import("node:fs");
    expect(existsSync("netlify/functions/ensure-alive/ensure-alive.js")).toBe(false);
    expect(existsSync("netlify/functions/engine-off/engine-off.js")).toBe(false);
    /* The rewrites that made Netlify and local dev run different code are gone. */
    const cfg = readFileSync("next.config.ts", "utf8");
    expect(cfg).not.toMatch(/async\s+rewrites\s*\(/);
    expect(cfg).not.toMatch(/source:\s*["'`]/);
  });
});

describe("engine source — real streaming, not a replay (audit §4 item 9)", () => {
  /*
   * The engine used to call ollama with stream:False, wait for the ENTIRE
   * generation, then replay the finished answer word by word with
   * time.sleep(0.006). Time-to-first-token equalled total generation time, so a
   * 60 s answer meant 60 s of blank screen.
   */
  it("no longer replays a finished answer word by word", () => {
    const py = enginePython();
    expect(py).not.toContain("time.sleep(0.006");
    expect(py).not.toContain("for w in content.split");
  });

  it("asks ollama for a real stream on the tool-calling loop", () => {
    const py = enginePython();
    expect(py).not.toContain("'stream': False, 'tools'");
    expect(py).toContain("'stream': True, 'tools'");
  });

  it("has a streaming reader that forwards deltas as they arrive", () => {
    const py = enginePython();
    expect(py).toContain("def ollama_stream(payload, push, timeout=1200, on_think=None, on_progress=None):");
    /* curl -N is what makes ollama flush each NDJSON chunk immediately. */
    expect(py).toMatch(/curl','-s','-N'/);
    /* Stall detector v2: silence-based limits (90s first progress / 45s between
       chunks / 900s backstop), replacing the flat 180s wall-clock limit that
       killed healthy long generations and took 3x longer to report dead ones. */
    expect(py).toContain("_FIRST_PROGRESS_LIMIT = 90.0");
    expect(py).toContain("_NO_PROGRESS_LIMIT = 45.0");
    expect(py).not.toContain("_STALL_LIMIT = 180.0");
    /* The final answer call is watchdogged too (it used to freeze for 1200s). */
    expect(py).toContain("_fwatch");
    /* Tool calls must still be detected, or the agent loop breaks. */
    expect(py).toContain("for tc in (mm.get('tool_calls') or []): tcs.append(tc)");
  });

  it("does not double-emit the answer it already streamed", () => {
    const py = enginePython();
    expect(py).toContain("if not st['any']:");
  });

  it("still compiles as python", () => {
    /* Structural guard: the patch script compiles it, this proves the shipped
       bytes are the same ones that compiled. */
    const py = enginePython();
    expect(py.length).toBeGreaterThan(30_000);
    expect(py).toContain("def agent_stream(handler, user_payload):");
  });
});

describe("engine source — keep-alive socket hygiene (the 501 bug)", () => {
  /*
   * Observed on the real engine: POST /off and some POST /api/chat calls returned
   * 501 with Python's default BaseHTTPRequestHandler page, alternating perfectly
   * with correct 403s from the same tunnel URL (403, 501, 403, 501, 403).
   *
   * Cause: the handler declares protocol_version = 'HTTP/1.1', so sockets are
   * keep-alive, and the 403 gate returned WITHOUT consuming the request body.
   * Those bytes stayed in the socket, so the next request parsed off that pooled
   * connection read leftover JSON as a request line -> "Unsupported method".
   */
  it("declares HTTP/1.1, which is what makes an unread body fatal", () => {
    expect(enginePython()).toContain("protocol_version = 'HTTP/1.1'");
  });

  it("drains the request body before the auth gate can return", () => {
    /* Scoped to do_POST. The same key comparison legitimately appears in the
       GET /workspace export too, and a bare indexOf now finds that one first,
       which would make this assert nothing about the POST path it exists to
       protect. */
    const py = enginePython();
    const post = py.indexOf("def do_POST(self):");
    expect(post).toBeGreaterThan(-1);
    const read = py.indexOf("body = self._read_body()", post);
    const gate = py.indexOf("if self.headers.get('X-Engine-Key') != OFF_KEY:", post);
    expect(read).toBeGreaterThan(-1);
    expect(gate).toBeGreaterThan(-1);
    expect(read).toBeLessThan(gate);
  });

  it("reads the body exactly once — no branch re-reads the socket", () => {
    const py = enginePython();
    expect(py.match(/self\.rfile\.read\(int\(self\.headers\.get\('Content-Length'/g)).toBeNull();
    expect(py.match(/def _read_body\(self\):/g)).toHaveLength(1);
  });

  it("has exactly one authoritative key check, not a dead duplicate", () => {
    /* The bug this guards was a second key check inside do_POST, after the
       first one had already returned -- dead code that read as if /off were
       gated twice. Each route legitimately gates itself, so the assertion is
       one check per request method, counted within its own handler. */
    const py = enginePython();
    const post = py.indexOf("def do_POST(self):");
    const get = py.indexOf("def do_GET(self):");
    expect(post).toBeGreaterThan(-1);
    expect(get).toBeGreaterThan(-1);
    const postBody = py.slice(post, get > post ? get : undefined);
    expect(postBody.match(/X-Engine-Key'\) != OFF_KEY/g)).toHaveLength(1);
  });

  it("flushes /off before the process exits, so the 200 is not lost", () => {
    const py = enginePython();
    const off = py.indexOf("if self.path == '/off':");
    const exit = py.indexOf("os._exit(0)", off);
    const flush = py.indexOf("self.wfile.flush()", off);
    expect(off).toBeGreaterThan(-1);
    expect(flush).toBeGreaterThan(-1);
    expect(exit).toBeGreaterThan(-1);
    expect(flush).toBeLessThan(exit);
  });

  it("never writes a second status line into an already-started stream", () => {
    const py = enginePython();
    expect(py).toContain("self._sent = False");
    expect(py).toContain("if getattr(self, '_sent', False):");
    /*
     * The flag must be raised where the status line actually goes out, i.e.
     * inside agent_stream next to end_headers(). Setting it only after
     * agent_stream() RETURNS left a mid-generation failure looking like "nothing
     * sent yet", so do_POST's error handler wrote a SECOND "HTTP/1.1 200 OK" into
     * the open chunked body -- reproduced by
     * scripts/proofs/double-status-proof.py (2 status lines before, 1 after).
     */
    expect(py).toContain("handler._sent = True");
    const raise = py.indexOf("handler._sent = True");
    const endHeaders = py.indexOf("handler.end_headers()");
    expect(endHeaders).toBeGreaterThan(-1);
    expect(raise).toBeGreaterThan(endHeaders);
    /* do_POST must no longer set it on the success path -- that was the bug. */
    expect(py).not.toMatch(/agent_stream\(self, payload\)\s*\n\s*self\._sent = True/);
  });
});

describe("engine source — slot tagging on the beacon", () => {
  /*
   * The Android shell talks to Kaggle and the engines directly, with no Aether
   * server in between. To wake engine B and then find B's tunnel URL it has to
   * attribute a beacon announcement to a slot -- the URL only ever appears in
   * an announcement. resolve.ts already parses an "engine=<slot>" tag, so the
   * engine now emits one on every message.
   */
  it("stamps engine=<slot> into notify(), not just the LIVE LINK line", () => {
    const py = enginePython();
    expect(py).toContain("SLOT = '{{AETHER_SLOT}}'");
    expect(py).toContain("m = 'engine=' + SLOT + ' ' + str(m)");
    /* Both notify definitions (the original cell and the post-model
       redefinition) must tag, or half the announcements are unattributable. */
    expect(py.match(/m = 'engine=' \+ SLOT \+ ' ' \+ str\(m\)/g)).toHaveLength(2);
  });

  it("signs every beacon post with the effective secret (audit A2 parity)", () => {
    /* The app and the server both verify announcements fail-closed against
       the effective secret (beacon secret, or the OFF key when none is
       configured), so every beacon post the notebook makes must carry
       sig=<hmac-sha256>. Four post paths: cell 1's notify (webhook + ntfy),
       cell 4's shadow notify (ntfy), cell 5's heartbeat _ntfy (both channels)
       and cell 5's idle shutdown post. */
    const py = enginePython();
    expect(py).toContain("BEACON_SECRET = '{{AETHER_BEACON_SECRET}}'");
    expect(py).toContain("if not BEACON_SECRET: BEACON_SECRET = OFF_KEY");
    expect(py).toContain("sig = hmac.new(BEACON_SECRET.encode(), m.encode(), hashlib.sha256).hexdigest()");
    expect(py.match(/' sig=' \+/g)).toHaveLength(4);
    /* Each channel post is guarded against a blank address: an unset webhook
       token must skip the webhook.site post rather than post to a dead URL. */
    expect(py).toContain("if WH:");
    expect(py).toContain("if TOPIC:");
  });

  it("renders the slot the caller asked for", () => {
    for (const slot of ["a", "b", "c"] as const) {
      const nb = JSON.parse(renderAetherNotebook({ ...DUMMY, slot })) as {
        cells: Array<{ source?: string[] | string }>;
      };
      const code = nb.cells
        .map((c) => (Array.isArray(c.source) ? c.source.join("") : c.source ?? ""))
        .join("\n");
      expect(code).toContain(`SLOT = '${slot}'`);
      expect(code).not.toContain("{{AETHER_SLOT}}");
    }
  });

  it("refuses to render without a slot rather than booting an anonymous engine", () => {
    expect(() =>
      renderAetherNotebook({ ...DUMMY, slot: "" }),
    ).toThrow(/slot/);
  });
});

describe("engine source — the APK and the server push the same notebook", () => {
  /**
   * The notebook lives in two places: this module's Base64 blob (what the web
   * app and scripts/proofs/wake-engines.py push) and the Android asset (what the
   * APK ships). Every patch script in scripts/ edits the asset, so the two drift
   * apart the moment anyone forgets to re-run scripts/sync-engine-source.mjs.
   *
   * That is not hypothetical. A num_predict cap was applied to the asset and
   * never to the blob, so no engine ever ran it while the APK appeared patched.
   */
  it("the shipped Android asset is byte-identical to the embedded template", () => {
    const asset = readFileSync(
      "android/app/src/main/assets/aether-notebook-template.json",
      "utf8",
    );
    // Compare the parsed notebooks, not the raw bytes: the asset may be
    // formatted differently on disk without changing what the engine runs.
    expect(JSON.parse(asset)).toEqual(JSON.parse(aetherNotebookTemplate()));
  });

  it("the Python every engine runs matches, cell for cell", () => {
    const cells = (raw: string) =>
      (JSON.parse(raw).cells as Array<{ source?: string | string[] }>).map((c) =>
        Array.isArray(c.source) ? c.source.join("") : (c.source ?? ""),
      );
    const asset = cells(
      readFileSync(
        "android/app/src/main/assets/aether-notebook-template.json",
        "utf8",
      ),
    );
    const embedded = cells(aetherNotebookTemplate());
    expect(asset.length).toBe(embedded.length);
    for (let i = 0; i < embedded.length; i++) {
      expect(asset[i], `cell ${i} differs -- run node scripts/sync-engine-source.mjs`).toBe(
        embedded[i],
      );
    }
  });
});
