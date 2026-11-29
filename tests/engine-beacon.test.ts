import crypto from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { interpretBeacon, parseNtfyLines, parseWebhookRequests } from "@/server/engine/beacon";

/**
 * The engine notebook now signs every beacon announcement with the effective
 * secret (beacon secret, or the OFF key when none is configured), and both the
 * server and the Android client verify announcements fail-closed. These parsing
 * fixtures therefore carry real signatures, computed exactly as the notebook
 * does, so the tests exercise the same wire format production uses.
 */
const SECRET = "test-off-key-for-beacon-fixtures";

function sign(text: string): string {
  const sig = crypto.createHmac("sha256", SECRET).update(text.trim()).digest("hex");
  return `${text} sig=${sig}`;
}

describe("beacon parsing (real wire formats)", () => {
  it("parses webhook.site heartbeats carried as ?m= query params", () => {
    const events = parseWebhookRequests({
      data: [
        { url: "https://webhook.site/00000000-0000-4000-8000-000000000000?m=" + encodeURIComponent(sign("stage: starting gpus=1")), created_at: "2026-08-31T21:10:00Z" },
        {
          url: "https://webhook.site/00000000-0000-4000-8000-000000000000?m=" + encodeURIComponent(sign("AGENT LIVE LINK: https://add-awarded-tablet-uncle.trycloudflare.com (tools: web_search)")),
          created_at: "2026-08-31T21:12:00Z",
        },
        { url: "https://webhook.site/00000000-0000-4000-8000-000000000000?m=" + encodeURIComponent(sign("alive: https://add-awarded-tablet-uncle.trycloudflare.com (idle 0 min)")), created_at: "2026-08-31T21:13:00Z" },
      ],
    });
    expect(events).toHaveLength(3);
    const signal = interpretBeacon(events);
    expect(signal.liveUrl).toBe("https://add-awarded-tablet-uncle.trycloudflare.com");
    expect(signal.off).toBe(false);
    expect(signal.rejectedUnsigned).toBe(0);
  });

  it("parses ntfy JSON lines and detects shutdown events", () => {
    const events = parseNtfyLines(
      [
        JSON.stringify({ time: 1000, message: sign("AGENT LIVE LINK: https://one.trycloudflare.com") }),
        JSON.stringify({ time: 1100, message: sign("alive: https://one.trycloudflare.com (idle 5 min)") }),
        JSON.stringify({ time: 1200, message: sign("ENGINE OFF via UI - quota saved") }),
        "not json",
      ].join("\n"),
    );
    const signal = interpretBeacon(events);
    expect(signal.off).toBe(true);
    expect(signal.liveUrl).toBe("https://one.trycloudflare.com");
  });

  it("treats the newest lifecycle event as authoritative (rotating URLs)", () => {
    const signal = interpretBeacon([
      { at: 1, text: sign("alive: https://old.trycloudflare.com (idle 0 min)") },
      { at: 2, text: sign("ENGINE OFF via UI - quota saved") },
      { at: 3, text: sign("AGENT LIVE LINK: https://new.trycloudflare.com (tools: web_search fetch_page crawl_site run_command)") },
    ]);
    expect(signal.off).toBe(false);
    expect(signal.liveUrl).toBe("https://new.trycloudflare.com");
  });

  it("rejects unsigned announcements fail-closed (audit A2)", () => {
    const signal = interpretBeacon([
      { at: 1, text: "AGENT LIVE LINK: https://evil.trycloudflare.com (tools: web_search)" },
    ]);
    expect(signal.liveUrl).toBe(null);
    expect(signal.rejectedUnsigned).toBe(1);
  });

  it("rejects a bad signature, not just a missing one", () => {
    const signal = interpretBeacon([
      { at: 1, text: "AGENT LIVE LINK: https://evil.trycloudflare.com (tools: web_search) sig=" + "f".repeat(64) },
    ]);
    expect(signal.liveUrl).toBe(null);
    expect(signal.rejectedUnsigned).toBe(1);
  });

  it("accepts a signature made with the OFF key when no beacon secret is set", () => {
    /* The notebook falls back to the OFF key when no beacon secret is
       configured; the server must verify against the same effective secret. */
    const sig = crypto.createHmac("sha256", SECRET).update("AGENT LIVE LINK: https://ok.trycloudflare.com".trim()).digest("hex");
    const signal = interpretBeacon([
      { at: 1, text: `AGENT LIVE LINK: https://ok.trycloudflare.com sig=${sig}` },
    ]);
    expect(signal.liveUrl).toBe("https://ok.trycloudflare.com");
    expect(signal.rejectedUnsigned).toBe(0);
  });
});

/* The fixture secret must match the env the tests run under so the effective
   secret resolution (beaconSecret() ?? engineOffKey()) picks it up. */
beforeAll(() => {
  process.env.ENGINE_OFF_KEY = SECRET;
  delete process.env.BEACON_SECRET;
});
afterAll(() => {
  delete process.env.ENGINE_OFF_KEY;
});
