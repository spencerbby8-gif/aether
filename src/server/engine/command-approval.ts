import { ENGINE_OFF_HEADER, engineOffKey, type EngineId } from "./contract";
import { getEngineManager } from "./manager";

export interface EngineApprovalDecision {
  id: string;
  session: string;
  engine: EngineId;
  approved: boolean;
}

export interface EngineApprovalDelivery {
  ok: boolean;
  status: number;
  message: string;
}

const APPROVAL_ID = /^[a-f0-9]{32}$/i;
const SESSION_ID = /^[A-Za-z0-9._:@-]{1,128}$/;

/** Validate the exact engine-issued identity; callers never supply a URL. */
export function validEngineApprovalDecision(value: unknown): value is EngineApprovalDecision {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<EngineApprovalDecision>;
  return (
    typeof candidate.id === "string" &&
    APPROVAL_ID.test(candidate.id) &&
    typeof candidate.session === "string" &&
    SESSION_ID.test(candidate.session) &&
    (candidate.engine === "a" || candidate.engine === "b" || candidate.engine === "c" || candidate.engine === "d") &&
    typeof candidate.approved === "boolean"
  );
}

/**
 * Resolve an engine-side approval without accepting any URL from the browser.
 * Routing is strict to the slot that raised the prompt: approval must never
 * migrate to a different kernel after failover or tunnel rotation.
 */
export async function deliverEngineApproval(decision: EngineApprovalDecision): Promise<EngineApprovalDelivery> {
  const key = engineOffKey();
  if (!key) {
    return {
      ok: false,
      status: 503,
      message: "The engine approval channel is not configured; the command was not approved.",
    };
  }

  try {
    const manager = await getEngineManager();
    const resolved = await manager.resolve({ engine: decision.engine, strict: true });
    if (resolved.state !== "alive" || !resolved.url) {
      return {
        ok: false,
        status: 409,
        message: "The engine is no longer available; the command was not approved.",
      };
    }

    const endpoint = new URL("/api/approval", resolved.url);
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [ENGINE_OFF_HEADER]: key,
      },
      body: JSON.stringify({ id: decision.id, session: decision.session, approved: decision.approved }),
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });

    if (response.ok) {
      return {
        ok: true,
        status: 200,
        message: decision.approved ? "Command approval delivered." : "Command denial delivered.",
      };
    }
    if (response.status === 404 || response.status === 410) {
      return {
        ok: false,
        status: 409,
        message: "This approval expired or was already closed; no new command was approved.",
      };
    }
    return {
      ok: false,
      status: 502,
      message: "The engine did not confirm the decision; the command remains unapproved.",
    };
  } catch {
    return {
      ok: false,
      status: 502,
      message: "The approval channel could not reach the engine; the command remains unapproved.",
    };
  }
}
