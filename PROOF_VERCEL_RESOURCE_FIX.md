# PROOF — Vercel MCP connector OAuth fix (RFC 8707 `resource` audience)

Status: **fixed in `apk/aether-3.1.0-debug.apk`** (same build as the run-view work). One
leg remains for full end-to-end proof: the **owner's consent click** in the real OAuth
browser flow (the fix cannot be exercised further without a real authorization code).

## Root cause (evidence-backed)

`mcp.vercel.com`'s protected-resource metadata advertises
`"resource": "https://mcp.vercel.com/"` — **canonical form with a trailing slash**. The app
sent `resource` as the raw connector URL (`https://mcp.vercel.com`, **no slash**). Vercel's
token endpoint then issues a token for the wrong audience; `mcp.vercel.com` rejects it with
`401 access token invalid or expired` — even though the token is fresh and the OAuth dance
"worked". This is an audience (`aud`) mismatch, not a token or PKCE problem.

A second, earlier theory — "the token exchange hardcodes redirect_uri" — was **refuted** by
live probes and is not the bug.

## The fix: `resourceFor()`

```
bare host  → append "/"   (https://mcp.vercel.com  → https://mcp.vercel.com/)
anything else → unchanged (paths kept verbatim)
```

Applied at all three sites that build the resource value: the authorize request
(`&resource=`), the token-exchange form body, and `refreshBlocking`. **Supabase is
deliberately untouched** — `mcp.supabase.com`'s canonical resource is
`https://mcp.supabase.com/mcp` (path, **no** trailing slash); a naive "always append /"
rule would have broken it. Bare-host-only normalization is what makes both correct.

## Verified against live Vercel endpoints

| probe | result |
|---|---|
| `vercel.com/.well-known/oauth-authorization-server` | `client_id_metadata_document_supported: true`; authorize `https://vercel.com/oauth/authorize` accepts `resource`; token `api.vercel.com/login/oauth/token`; device flow exists; PKCE S256 |
| `mcp.vercel.com/.well-known/oauth-protected-resource` | canonical `resource = "https://mcp.vercel.com/"` (trailing slash) |
| `mcp.supabase.com/.well-known/oauth-protected-resource/mcp` | canonical `resource = "https://mcp.supabase.com/mcp"` (no trailing slash) |
| Dynamic client registration | loopback redirect → 200 **PUBLIC** client (no secret, method `none`); `aether://` redirect → 400 `invalid_redirect_uri` |
| Token endpoint | empty `client_secret` passes; non-empty wrong secret → `invalid_client`; bad code → `invalid_grant`; rate limit 5 req/min → 429 |

## Remaining leg

The final proof is a real authorization code from the owner's consent click (browser
redirect must be a registered loopback http URL). Everything up to that boundary —
metadata handling, `resourceFor()` normalization, registration, PKCE, token request
shape — is implemented and probe-verified.
