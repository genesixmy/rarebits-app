// 4L.7.2. Only the approved loopback broker can open a staging session.
// No refresh token, shopper-supplied identity, domain routing or seller actions.
import { decodeJwt, EncryptJWT, jwtDecrypt } from "npm:jose@6.3.1";
import { handle as buyer, type Settings } from "../vault-buyer/handler.ts";

const staging = "https://wjmuqyzwccaaydpkipnb.supabase.co";
const origin = "http://localhost:4107";
const issuer = staging + "/functions/v1/vault-buyer-session";
const ttl = 900;
type Config = Settings & { sessionConfig: string };
const hash = async (s: string) =>
  [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)),
    ),
  ]
    .map((b) => b.toString(16).padStart(2, "0")).join("");

async function parse(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) return null;
  const bytes = new Uint8Array(128);
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (n + value.length > bytes.length) {
      await reader.cancel();
      return null;
    }
    bytes.set(value, n);
    n += value.length;
  }
  const data = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, n)),
  );
  return data && Object.keys(data).length === 1 ? data.action : null;
}

export async function handle(
  req: Request,
  cfg: Config,
  send: typeof fetch = fetch,
  clock = Date.now,
) {
  const h = req.headers;
  const from = h.get("origin");
  const headers = new Headers({
    "cache-control": "private, no-store",
    "content-type": "application/json",
    "x-content-type-options": "nosniff",
    "vary": "Origin",
  });
  const reply = (status: number, value?: unknown) =>
    new Response(value === undefined ? null : JSON.stringify(value), {
      status,
      headers,
    });
  if (from !== null && from !== origin) return reply(403);
  if (from === origin) {
    headers.set("access-control-allow-origin", origin);
    headers.set("access-control-allow-methods", "POST");
    headers.set(
      "access-control-allow-headers",
      "content-type, x-vault-session",
    );
  }
  if (new URL(req.url).search || h.has("cookie") || h.has("content-encoding")) {
    return reply(400);
  }
  if (req.method === "OPTIONS") {
    return reply(
      from === origin && h.get("access-control-request-method") === "POST"
        ? 204
        : 403,
    );
  }
  if (req.method !== "POST") return reply(405);
  if (h.get("content-type") !== "application/json") return reply(415);
  const action = await parse(req).catch(() => null);
  const open = action === "open";
  if (!open && action !== "orders" && action !== "logout") return reply(400);
  if (
    cfg.sellerUrl !== staging || cfg.domain ||
    !/^[a-f0-9]{64}$/.test(cfg.gateway)
  ) return reply(503);
  if (open) {
    if (
      from !== null || h.get("x-vault-gateway") !== cfg.gateway ||
      h.has("x-vault-session")
    ) return reply(403);
  } else if (from !== origin || h.has("x-vault-gateway")) return reply(403);

  try {
    const { key, buyerHash, shopHash } = JSON.parse(cfg.sessionConfig);
    if (
      ![key, buyerHash, shopHash].every((x) =>
        typeof x === "string" && /^[a-f0-9]{64}$/.test(x)
      ) ||
      shopHash !== await hash(cfg.storeId)
    ) return reply(503);
    const secret = Uint8Array.from(
      (key as string).match(/../g)!,
      (s) => parseInt(s, 16),
    );
    const now = Math.floor(clock() / 1000);
    let auth: string;
    let until: number;
    if (open) {
      auth = h.get("authorization") ?? "";
      if (!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/.test(auth)) return reply(401);
      // Prefilter only. The existing buyer handler authenticates this exact
      // bearer via PostgREST + auth.sessions before a session can be issued.
      const claims = decodeJwt(auth.slice(7));
      if (
        claims.iss !== staging + "/auth/v1" || !claims.sub ||
        await hash(claims.sub) !== buyerHash ||
        !Array.isArray(claims.amr) || claims.amr.length !== 1 ||
        claims.amr[0]?.method !== "oauth" ||
        !Number.isSafeInteger(claims.exp) || Number(claims.exp) <= now + 30
      ) return reply(401);
      until = Math.min(now + ttl, Number(claims.exp));
    } else {
      const token = h.get("x-vault-session");
      if (!token || token.length > 8192) return reply(401);
      try {
        const { payload, protectedHeader } = await jwtDecrypt(token, secret, {
          issuer,
          audience: origin,
          subject: buyerHash,
          requiredClaims: ["iat", "exp"],
          keyManagementAlgorithms: ["dir"],
          contentEncryptionAlgorithms: ["A256GCM"],
          currentDate: new Date(clock()),
          maxTokenAge: ttl,
        });
        if (
          protectedHeader.typ !== "vault-session-v1" ||
          payload.shop !== shopHash ||
          typeof payload.auth !== "string" || !payload.exp
        ) return reply(401);
        auth = payload.auth;
        until = payload.exp;
      } catch {
        return reply(401);
      }
    }
    if (action === "logout") {
      const res = await send(staging + "/auth/v1/logout?scope=local", {
        method: "POST",
        headers: {
          apikey: cfg.publicKey,
          authorization: auth,
          "content-type": "application/json",
        },
        body: "{}",
        redirect: "error",
        signal: AbortSignal.timeout(6000),
      });
      await res.body?.cancel();
      return reply(res.ok ? 204 : res.status === 401 ? 401 : 503);
    }
    // Recheck the live session, store and linked buyer on every read.
    const response = await buyer(
      new Request(staging + "/functions/v1/vault-buyer", {
        method: "POST",
        headers: {
          "x-vault-gateway": cfg.gateway,
          authorization: auth,
          "content-type": "application/json",
        },
        body: JSON.stringify({ action: "orders", store: cfg.storeId }),
      }),
      cfg,
      send,
    );
    if (!response.ok) return reply(response.status >= 500 ? 503 : 401);
    if (clock() >= until * 1000) return reply(401);
    if (open) {
      const session = await new EncryptJWT({ auth, shop: shopHash })
        .setProtectedHeader({
          alg: "dir",
          enc: "A256GCM",
          typ: "vault-session-v1",
        })
        .setIssuer(issuer).setAudience(origin).setSubject(buyerHash)
        .setIssuedAt(now).setExpirationTime(until).encrypt(secret);
      if (session.length > 8192) return reply(503);
      return reply(200, { session, expires: until * 1000 });
    }
    const { orders } = await response.json();
    const list = orders.map((o: Record<string, unknown>) => {
      if (
        o.currency !== "MYR" || typeof o.total_sen !== "number" ||
        !Number.isSafeInteger(o.total_sen) ||
        typeof o.created_at !== "string" || typeof o.state !== "string"
      ) throw Error("Invalid summary");
      return {
        date: new Date(o.created_at).toISOString(),
        sen: o.total_sen,
        cancelled: o.state === "cancelled",
      };
    });
    return reply(200, { orders: list, expires: until * 1000 });
  } catch {
    return reply(503);
  }
}
