import crypto from "node:crypto";

/**
 * Sign a beacon announcement the way the engine notebook does: HMAC-SHA256
 * over the message with the effective secret (BEACON_SECRET when set, else
 * ENGINE_OFF_KEY), appended as `sig=<hex>`. The server and the Android client
 * verify announcements fail-closed against the same effective secret, so test
 * fixtures that feed announcements through discovery must carry real
 * signatures.
 */
export function signBeacon(text: string, secret?: string): string {
  const key = secret ?? process.env.BEACON_SECRET ?? process.env.ENGINE_OFF_KEY ?? "";
  const sig = crypto.createHmac("sha256", key).update(text.trim()).digest("hex");
  return `${text} sig=${sig}`;
}
