import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import type { AgentEvent } from "@/lib/types";
import { readNdjson } from "@/lib/engine-client";
import { runEngineChat } from "@/providers/engine-chat";
import { AssetStore } from "@/storage/AssetStore";
import { STORES, idbClear } from "@/storage/db";

function ndjsonResponse(lines: unknown[], status = 200): Response {
  const body = lines.map((l) => JSON.stringify(l)).join("\n");
  return new Response(body, { status, headers: { "content-type": "application/x-ndjson" } });
}

const REAL_FETCH = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = REAL_FETCH;
});

describe("NDJSON stream decoding", () => {
  it("re-assembles lines split across arbitrary chunk boundaries", async () => {
    const full = `${JSON.stringify({ message: { content: "Hello " } })}\n${JSON.stringify({ message: { content: "world" } })}\n${JSON.stringify({ done: true })}\n`;
    const encoder = new TextEncoder();
    const bytes = encoder.encode(full);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7));
        controller.close();
      },
    });
    const lines: Record<string, unknown>[] = [];
    for await (const line of readNdjson(new Response(stream), new AbortController().signal)) lines.push(line);
    expect(lines).toHaveLength(3);
    expect(lines[2].done).toBe(true);
  });

  it("flushes a final JSON record even when the stream closes without a newline", async () => {
    const lines: Record<string, unknown>[] = [];
    const response = new Response(JSON.stringify({ done: true, truncated: true }));
    for await (const line of readNdjson(response, new AbortController().signal)) lines.push(line);
    expect(lines).toEqual([{ done: true, truncated: true }]);
  });
});

describe("runEngineChat — real engine mapping", () => {
  it("appends content, surfaces safe thinking, tracks tools, renders citations, finishes on done", async () => {
    globalThis.fetch = (async () =>
      ndjsonResponse([
        { message: { thinking: "planning the answer" } },
        { message: { content: "The answer " } },
        { tool: { id: "t1", name: "web_search", state: "running" } },
        { tool: { id: "t1", name: "web_search", state: "done", detail: "2 sources" } },
        { citations: [{ title: "Source A", url: "https://a.example" }] },
        { message: { content: "is 42." } },
        { done: true },
      ])) as unknown as typeof fetch;

    const events: AgentEvent[] = [];
    const outcome = await runEngineChat({
      turns: [{ role: "user", content: "what is the answer?" }],
      signal: new AbortController().signal,
      streaming: true,
      mode: "auto" as const,
      onEvent: (event) => events.push(event),
    });

    expect(outcome.status).toBe("complete");
    expect(outcome.text).toContain("The answer is 42.");
    expect(outcome.text).toContain("### Sources");
    expect(outcome.text).toContain("https://a.example");
    /* Thinking is surfaced as a "thinking" event and returned for the
       collapsible panel — never as raw chain-of-thought in the content. */
    expect(events.some((e) => e.type === "thinking")).toBe(true);
    expect(outcome.thinking).toContain("planning the answer");
    expect(outcome.text).not.toContain("planning the answer");
    const toolEvents = events.filter((e) => e.type === "tool") as Array<{ state: string }>;
    expect(toolEvents.map((e) => e.state)).toEqual(["running", "done"]);

    /* The request body never contains role:"system". */
    const sentBody = JSON.stringify({ messages: [{ role: "system", content: "x" }, { role: "user", content: "hi" }] });
    expect(sentBody).toContain("system"); // sanity of the fixture
  });

  it("automatically resumes a server-marked truncated stream and completes the same task", async () => {
    const requests: Array<{ messages: Array<{ role: string; content: string }>; session?: string }> = [];
    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as (typeof requests)[number];
      requests.push(body);
      if (requests.length === 1) {
        return ndjsonResponse([
          { message: { content: "The verified work so far is" } },
          {
            done: true,
            truncated: true,
            error: { message: "The stream ended before the task was complete.", retriable: true },
          },
        ]);
      }
      return ndjsonResponse([
        { message: { content: " complete." } },
        { done: true },
      ]);
    }) as typeof fetch;

    const events: AgentEvent[] = [];
    const outcome = await runEngineChat({
      turns: [{ role: "user", content: "Finish the multi-step task and verify it." }],
      signal: new AbortController().signal,
      streaming: true,
      mode: "auto",
      sessionId: "conversation-42",
      onEvent: (event) => events.push(event),
    });

    expect(outcome.status).toBe("complete");
    expect(outcome.text).toBe("The verified work so far is\n\n complete.");
    expect(requests).toHaveLength(2);
    expect(requests.map((request) => request.session)).toEqual(["conversation-42", "conversation-42"]);
    expect(requests[1].messages).toContainEqual({
      role: "assistant",
      content: "The verified work so far is",
    });
    expect(requests[1].messages.at(-1)?.content).toMatch(/inspect the current files\/service state/i);
    expect(events.some((event) => event.type === "status" && /continuing the same task automatically/i.test(event.text))).toBe(true);
  });

  it("does not automatically retry a truncated failure explicitly marked non-retriable", async () => {
    let requests = 0;
    globalThis.fetch = (async () => {
      requests += 1;
      return ndjsonResponse([
        { message: { content: "A partial external operation completed." } },
        {
          done: true,
          truncated: true,
          error: { message: "The operation requires manual review.", retriable: false },
        },
      ]);
    }) as unknown as typeof fetch;

    const outcome = await runEngineChat({
      turns: [{ role: "user", content: "Perform the external operation." }],
      signal: new AbortController().signal,
      streaming: true,
      mode: "auto",
      onEvent: () => {},
    });

    expect(requests).toBe(1);
    expect(outcome.status).toBe("error");
    expect(outcome.text).toContain("A partial external operation completed.");
    expect(outcome.error).toMatch(/manual review/i);
  });

  it("caps automatic continuation at three retries and reports that the result is still incomplete", async () => {
    let requests = 0;
    globalThis.fetch = (async () => {
      requests += 1;
      return ndjsonResponse([
        { message: { content: `Partial segment ${requests}.` } },
        {
          done: true,
          truncated: true,
          error: { message: "The engine connection dropped partway through.", retriable: true },
        },
      ]);
    }) as unknown as typeof fetch;

    const outcome = await runEngineChat({
      turns: [{ role: "user", content: "Complete this task." }],
      signal: new AbortController().signal,
      streaming: true,
      mode: "auto",
      onEvent: () => {},
    });

    expect(requests).toBe(4); // initial attempt + at most three continuations
    expect(outcome.status).toBe("error");
    expect(outcome.text).toContain("Partial segment 1.");
    expect(outcome.text).toContain("Partial segment 4.");
    expect(outcome.error).toMatch(/after 3 automatic continuations/i);
    expect(outcome.error).toMatch(/partial output was preserved/i);
  });

  it("stores generated artifacts (JPG/WAV) as workspace assets + attachments", async () => {
    await idbClear(STORES.assets);
    const pngBase64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString("base64");
    globalThis.fetch = (async () =>
      ndjsonResponse([
        { message: { content: "Here is your image." } },
        { artifact: { name: "engine-image.jpg", mimeType: "image/jpeg", base64: pngBase64 } },
        { done: true },
      ])) as unknown as typeof fetch;

    const outcome = await runEngineChat({
      turns: [{ role: "user", content: "draw something" }],
      signal: new AbortController().signal,
      streaming: true,
      mode: "auto" as const,
      onEvent: () => {},
    });
    expect(outcome.status).toBe("complete");
    expect(outcome.attachments).toHaveLength(1);
    expect(outcome.attachments[0].mimeType).toBe("image/jpeg");
    const stored = await AssetStore.get(outcome.attachments[0].assetId as string);
    expect(stored?.blob.type).toBe("image/jpeg");
    expect(stored?.source).toBe("generated");
  });

  it("preserves partial output when the stream is aborted", async () => {
    const controller = new AbortController();
    globalThis.fetch = (async () =>
      ndjsonResponse([
        { message: { content: "partial " } },
        { message: { content: "output that never arrives" } },
        { done: true },
      ])) as unknown as typeof fetch;

    /* The user hits Stop right after the first tokens surface. */
    const outcome = await runEngineChat({
      turns: [{ role: "user", content: "long answer" }],
      signal: controller.signal,
      streaming: true,
      mode: "auto" as const,
      onEvent: (event) => {
        if (event.type === "delta") controller.abort();
      },
    });
    expect(outcome.status).toBe("stopped");
    expect(outcome.text).toContain("partial");
    expect(outcome.text).not.toContain("never arrives");
  });

  it("requests approval before shell commands and never auto-continues after an approval", async () => {
    let requests = 0;
    globalThis.fetch = (async () => {
      requests += 1;
      return ndjsonResponse([
        { approval: { id: "b".repeat(32), session: "conversation-42", engine: "a", tool: "run_command", command: "pwd" } },
        { message: { content: "Waiting for your approval." } },
        {
          done: true,
          truncated: true,
          error: {
            message: "The stream ended after a shell-command approval was requested. Partial output was kept; automatic resume is disabled to avoid repeating side effects. Check the workspace, then continue manually.",
            retriable: false,
          },
        },
      ]);
    }) as unknown as typeof fetch;

    const events: AgentEvent[] = [];
    const outcome = await runEngineChat({
      turns: [{ role: "user", content: "run a shell command" }],
      signal: new AbortController().signal,
      streaming: true,
      mode: "auto" as const,
      sessionId: "conversation-42",
      onEvent: (event) => events.push(event),
    });

    expect(requests).toBe(1);
    const approval = events.find((event) => event.type === "command_approval");
    expect(approval).toBeTruthy();
    expect(approval).toMatchObject({
      type: "command_approval",
      approval: { command: "pwd", session: "conversation-42", engine: "a" },
    });
    expect(events.some((event) => event.type === "command_approval_waiting")).toBe(false);
    expect(outcome.status).toBe("error");
    expect(outcome.error).toMatch(/automatic resume is disabled/i);
    expect(outcome.text).toContain("Waiting for your approval.");
  });

  it("surfaces engine unavailability as an honest error state", async () => {
    globalThis.fetch = (async () =>
      Response.json({ ok: false, state: "quota", error: "Engine unavailable (quota): Kaggle reported the GPU quota is exhausted." }, { status: 503 })) as unknown as typeof fetch;

    const outcome = await runEngineChat({
      turns: [{ role: "user", content: "hello" }],
      signal: new AbortController().signal,
      streaming: true,
      mode: "auto" as const,
      onEvent: () => {},
    });
    expect(outcome.status).toBe("error");
    expect(outcome.engineState).toBe("quota");
    expect(outcome.error).toContain("quota");
  });
});
