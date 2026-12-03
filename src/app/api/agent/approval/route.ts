import { deliverEngineApproval, validEngineApprovalDecision } from "@/server/engine/command-approval";
import { requireControlAuth } from "@/server/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Deliver one user decision for one engine-issued run_command prompt.
 * The browser supplies only the opaque approval ID, session, and engine slot;
 * the server resolves the current trusted engine URL and never accepts one from
 * the request body. A missing/failed channel can never turn into approval.
 */
export async function POST(request: Request) {
  const authError = requireControlAuth(request);
  if (authError) return authError;

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Invalid JSON body; the command was not approved." }, { status: 400 });
  }
  if (!validEngineApprovalDecision(raw)) {
    return Response.json({ ok: false, error: "Invalid approval decision; the command was not approved." }, { status: 400 });
  }

  const result = await deliverEngineApproval(raw);
  if (!result.ok) {
    return Response.json({ ok: false, error: result.message }, { status: result.status });
  }
  return Response.json({ ok: true, id: raw.id, status: raw.approved ? "approved" : "denied" });
}
