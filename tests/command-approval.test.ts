import { createServer, type Server } from "node:http";
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/engine/netlify", () => ({
  ensureAliveHandler: netlifyMock.ensureAliveHandler,
  engineOffHandler: vi.fn(),
}));

const managerMock = vi.hoisted(() => ({ resolve: vi.fn() }));
const netlifyMock = vi.hoisted(() => ({ ensureAliveHandler: vi.fn() }));
vi.mock("@/server/engine/manager", async (importOriginal) => {
  const actual = (await importOriginal()) as typeof import("@/server/engine/manager");
  return {
    ...actual,
    getEngineManager: vi.fn(async () => ({
      resolve: managerMock.resolve,
      beginOperation: vi.fn(),
      endOperation: vi.fn(),
      touch: vi.fn(),
      snapshot: vi.fn(() => ({ active: "a" })),
      noteOutcome: vi.fn(),
      reportFailure: vi.fn(),
      failover: vi.fn(async () => ({ state: "off", url: null, slot: "a" })),
    })),
  };
});

import { POST as approvalPost } from "@/app/api/agent/approval/route";

const CONTROL_TOKEN = "test-control-token-0123456789abcdef";
const ENGINE_KEY = "test-engine-off-key";
const APPROVAL_ID = "c".repeat(32);

let server: Server | null = null;
let engineUrl = "";
let approvalCalls: Array<{ body: { id: string; approved: boolean }; key: string | null }> = [];

function startApprovalEngine(decision: "accept" | "expired" | "unavailable") {
  return new Promise<void>((resolve) => {
    server = createServer((req, res) => {
      if (req.method === "GET" && req.url === "/api/ps") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ models: [{ name: "fixture-model" }] }));
        return;
      }
      if (req.method === "POST" && req.url === "/api/chat") {
        res.writeHead(200, { "content-type": "application/x-ndjson" });
        res.write(
          JSON.stringify({
            approval: { id: APPROVAL_ID, session: "session-42", tool: "run_command", command: "echo safe" },
          }) + "\n",
        );
        res.write(JSON.stringify({ done: true }) + "\n");
        res.end();
        return;
      }
      if (req.method === "POST" && req.url === "/api/approval") {
        const chunks: Buffer[] = [];
        req.on("data", (chunk: Buffer) => chunks.push(chunk));
        req.on("end", () => {
          approvalCalls.push({
            body: JSON.parse(String(Buffer.concat(chunks).toString("utf8"))) as never,
            key: (req.headers["x-engine-key"] as string | undefined) ?? null,
          });
          if (decision === "expired") {
            res.writeHead(404, { "content-type": "application/json" });
            res.end(JSON.stringify({ ok: false, error: "Unknown approval" }));
            return;
          }
          if (decision === "unavailable") {
            res.writeHead(503, { "content-type": "application/json" });
            res.end(JSON.stringify({ ok: false, error: "engine busy" }));
            return;
          }
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: true, status: "approved" }));
        });
        return;
      }
      res.writeHead(404).end();
    });
    server.listen(0, "127.0.0.1", () => {
      const port = (server!.address() as import("node:net").AddressInfo).port;
      engineUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
}

async function stubAlive(): Promise<void> {
  const netlify = await import("@/server/engine/netlify");
  netlifyMock.ensureAliveHandler.mockResolvedValue({
    status: 200,
    body: { status: "alive", urlPresent: true, model: "fixture-model" },
    internal: { url: engineUrl, slot: "a" },
  });
}

/**
 * The approval route must resolve the exact engine slot server-side. These
 * tests replace the shared manager with a deterministic fixture before the
 * route's dynamic imports run, then restore the original manager afterwards.
 */
async function installManager() {
  managerMock.resolve.mockResolvedValue({ url: engineUrl, state: "alive", detail: "fixture" });
  return () => {
    managerMock.resolve.mockReset();
    server?.close();
  };
}

async function streamApprovalRequest() {
  const streamModule = await import("@/app/api/agent/stream/route");
  return streamModule.POST(
    new Request("http://localhost/api/agent/stream", {
      method: "POST",
      headers: { "content-type": "application/json", Authorization: `Bearer ${CONTROL_TOKEN}` },
      body: JSON.stringify({
        messages: [{ role: "user", content: "run a command" }],
        session: "session-42",
        approval_ui: "aether-web-v1",
      }),
    }),
  );
}

beforeEach(() => {
  process.env.AETHER_CONTROL_TOKEN = CONTROL_TOKEN;
  process.env.ENGINE_OFF_KEY = ENGINE_KEY;
  delete process.env.AETHER_ALLOW_LOCAL_ANONYMOUS;
  delete process.env.NETLIFY;
  approvalCalls = [];
});

describe("command approval decisions are strict and fail closed", () => {
  it("rejects malformed decisions without contacting the engine", async () => {
    const response = await approvalPost(
      new Request("http://localhost/api/agent/approval", {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${CONTROL_TOKEN}` },
        body: JSON.stringify({ id: "not-a-32-hex-id", session: "session-42", engine: "a", approved: true }),
      }),
    );
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.ok).toBe(false);
    expect(body.error).toMatch(/not approved/i);
  });

  it("delivers one decision to the exact engine slot", async () => {
    await startApprovalEngine("accept");
    await stubAlive();
    const restore = await installManager();
    const response = await approvalPost(
      new Request("http://localhost/api/agent/approval", {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${CONTROL_TOKEN}` },
        body: JSON.stringify({ id: APPROVAL_ID, session: "session-42", engine: "a", approved: true }),
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, status: "approved" });
    expect(approvalCalls).toHaveLength(1);
    expect(approvalCalls[0]?.body).toMatchObject({ id: APPROVAL_ID, approved: true });
    expect(approvalCalls[0]?.key).toBe(ENGINE_KEY);
    restore();
  });

  it("returns 409 when the engine says the prompt expired", async () => {
    await startApprovalEngine("expired");
    await stubAlive();
    const restore = await installManager();
    const response = await approvalPost(
      new Request("http://localhost/api/agent/approval", {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${CONTROL_TOKEN}` },
        body: JSON.stringify({ id: APPROVAL_ID, session: "session-42", engine: "a", approved: true }),
      }),
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ ok: false });
    restore();
  });

  it("returns 502 when the engine is reachable but does not confirm the decision", async () => {
    await startApprovalEngine("unavailable");
    await stubAlive();
    const restore = await installManager();
    const response = await approvalPost(
      new Request("http://localhost/api/agent/approval", {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${CONTROL_TOKEN}` },
        body: JSON.stringify({ id: APPROVAL_ID, session: "session-42", engine: "a", approved: true }),
      }),
    );
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ ok: false });
    restore();
  });

  it("denies a prompt when the stream ends without a user decision", async () => {
    await startApprovalEngine("accept");
    await stubAlive();
    const restore = await installManager();
    const response = await streamApprovalRequest();
    expect(response.status).toBe(200);
    const lines = (await response.text()).split("\n").filter(Boolean).map((l) => JSON.parse(l));
    expect(lines.some((l) => l.approval)).toBe(true);
    /* The prompt reaches the UI before the stream closes, so the browser can
       decide; the deny here is the best-effort safety net for termination. */
    expect(approvalCalls.length).toBeGreaterThanOrEqual(1);
    expect(approvalCalls.some((call) => call.body.approved === false)).toBe(true);
    restore();
  });
});
