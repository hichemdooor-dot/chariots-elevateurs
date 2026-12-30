import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const SHARE_FIELDS = "qr_id,chassis,serial_number,client,engine,engine_number,capacity,lifting_height,mast_type,fork_dimension,tire_type,color,status,stock,created_at,delivery_date,observations";
const ADMIN_EMAIL = "HICHEMDOOOR@GMAIL.COM";
const TABLE = "sbi_chariot_shares";
const DAY = 86400000;
const TECH = "chassis,serial_number,engine,engine_number,capacity,lifting_height,mast_type,fork_dimension,tire_type,color";
const ISSUE_LABELS: Record<string, string> = { repair: "À réparer", missing: "Élément manquant", check: "À vérifier" };

function observations(data: Record<string, unknown>) {
  const items = Array.isArray(data.observation_items) ? data.observation_items : [];
  const notes = items.filter(x => x && !x.resolvedAt && typeof x.text === "string" &&
    Object.hasOwn(ISSUE_LABELS, x.kind)).map(x => ISSUE_LABELS[x.kind] + " — " + x.text);
  if (data.observations) notes.push(String(data.observations));
  return notes.join("\n\n");
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
function base64url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function fromBase64url(value: string) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
async function signingKey(secret: string) {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}
async function createShareToken(id: string, secret: string) {
  const payload = base64url(new TextEncoder().encode(JSON.stringify({ share: id })));
  const signature = await crypto.subtle.sign("HMAC", await signingKey(secret), new TextEncoder().encode(payload));
  return payload + "." + base64url(new Uint8Array(signature));
}
async function readShareToken(token: string, secret: string) {
  if (token.length > 2048) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  let valid = false;
  try {
    valid = await crypto.subtle.verify(
      "HMAC",
      await signingKey(secret),
      fromBase64url(parts[1]),
      new TextEncoder().encode(parts[0]),
    );
  } catch {
    return null;
  }
  if (!valid) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(fromBase64url(parts[0])));
    if (typeof payload.share === "string") return { share: payload.share as string };
    if (typeof payload.qr_id !== "string" || !payload.qr_id || !Number.isInteger(payload.exp)) return null;
    if (payload.exp <= Math.floor(Date.now() / 1000)) return null;
    return { qr_id: payload.qr_id as string };
  } catch {
    return null;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || "");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const secret = Deno.env.get("SBI_SHARE_SIGNING_SECRET");
    if (!supabaseUrl || !anonKey || !serviceKey || !secret || secret.length < 32) {
      return json({ error: "Le service de partage n'est pas encore configuré par SBI." }, 503);
    }

    const adminClient = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const unavailable = () => json({ error: "Lien invalide, expiré ou révoqué." }, 401);
    const now = new Date().toISOString();
    let qrId = "";
    let machineId: number | undefined;
    let audience = "";
    if (action === "view") {
      const payload = await readShareToken(String(body?.token || ""), secret);
      if (!payload) return unavailable();
      if (payload.share) {
        const { data: row, error } = await adminClient.from(TABLE)
          .select("qr_id,chariot_id,audience").eq("id", payload.share)
          .is("revoked_at", null).gt("expires_at", now).maybeSingle();
        if (error) throw error;
        if (!row || row.audience === "legacy_block") return unavailable();
        qrId = row.qr_id;
        machineId = row.chariot_id;
        audience = row.audience;
      } else {
        // Old tokens have a signed QR and expiration but no individual identifier.
        qrId = payload.qr_id || "";
        const { data: block, error } = await adminClient.from(TABLE).select("id")
          .eq("qr_id", qrId).eq("audience", "legacy_block").maybeSingle();
        if (error) throw error;
        if (block) return unavailable();
        audience = "full";
      }
    } else {
      const accessToken = (req.headers.get("Authorization") || "").match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
      if (!accessToken) return json({ error: "Connexion administrateur requise." }, 401);
      const authClient = createClient(supabaseUrl, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { headers: { Authorization: "Bearer " + accessToken } },
      });
      const { data: userData, error: userError } = await authClient.auth.getUser(accessToken);
      const user = userData?.user;
      if (userError || !user) return json({ error: "Connexion requise." }, 401);
      const { data: status, error: statusError } = await authClient.rpc("get_my_sbi_status");
      if (statusError || !status || status.user_id !== user.id || status.disabled ||
          (status.role !== "admin" && String(user.email || "").toLowerCase() !== ADMIN_EMAIL.toLowerCase())) {
        return json({ error: "Action réservée aux administrateurs SBI." }, 403);
      }
      qrId = String(body?.qr_id || "").trim();
      if (!qrId || qrId.length > 100) return json({ error: "Identifiant invalide." }, 400);
      const { data: machine, error } = await adminClient.from("chariots").select("id").eq("qr_id", qrId).maybeSingle();
      if (error) throw error;
      if (!machine) return json({ error: "Chariot introuvable." }, 404);
      machineId = machine.id;
      const base = { qr_id: qrId, chariot_id: machine.id, created_by: user.id };
      const days = Number(body.days ?? 7);
      if (![1, 7, 30, 90].includes(days)) return json({ error: "Durée invalide." }, 400);
      const expires_at = new Date(Date.now() + days * DAY).toISOString();
      if (action === "list") {
        const { data: block, error: blockError } = await adminClient.from(TABLE).select("id")
          .eq("qr_id", qrId).eq("audience", "legacy_block").maybeSingle();
        if (blockError) throw blockError;
        const { data, error } = await adminClient.from(TABLE)
          .select("id,audience,created_at,expires_at").eq("qr_id", qrId).eq("chariot_id", machine.id)
          .neq("audience", "legacy_block").is("revoked_at", null).gt("expires_at", now)
          .order("created_at", { ascending: false });
        if (error) throw error;
        const links = await Promise.all((data || []).map(async (row: { id: string }) => ({
          ...row, token: await createShareToken(row.id, secret),
        })));
        return json({ links, legacyBlocked: !!block });
      }
      if (action === "revoke_legacy") {
        const { error } = await adminClient.from(TABLE).insert({
          ...base, audience: "legacy_block", expires_at: now, revoked_at: now,
        });
        if (error && error.code !== "23505") throw error;
        return json({ ok: true });
      }
      if (action === "revoke" || action === "expire") {
        if (!/^[a-f0-9-]{36}$/i.test(String(body.id))) return json({ error: "Lien invalide." }, 400);
        const { data, error } = await adminClient.from(TABLE)
          .update(action === "revoke" ? { revoked_at: now } : { expires_at })
          .eq("id", body.id).eq("qr_id", qrId).eq("chariot_id", machine.id)
          .neq("audience", "legacy_block").is("revoked_at", null).gt("expires_at", now)
          .select("id").maybeSingle();
        if (error) throw error;
        return data ? json({ ok: true }) : unavailable();
      }
      // Older SBI builds request the original full fiche without an audience.
      const oldApp = action === "create" && body.audience === undefined;
      audience = oldApp ? "full" : body.audience;
      if (!oldApp && !["client", "production"].includes(audience)) return json({ error: "Destinataire invalide." }, 400);
      if (action === "create") {
        const expiry = oldApp ? new Date(Date.now() + 90 * DAY).toISOString() : expires_at;
        const { data, error } = await adminClient.from(TABLE).insert({ ...base, audience, expires_at: expiry })
          .select("id").single();
        if (error) throw error;
        return json({ token: await createShareToken(data.id, secret), expires_at: expiry, expires_in: (oldApp ? 90 : days) * 86400 });
      }
      if (action !== "preview") return json({ error: "Action inconnue." }, 400);
    }

    // Preview and recipient use exactly the same allowlist. Never return raw issue metadata.
    if (audience === "client" || audience === "production") {
      const fields = TECH + (audience === "client" ? ",delivery_date" : ",client,status,stock,observations,observation_items");
      const { data, error } = await adminClient.from("chariots").select(fields)
        .eq("qr_id", qrId).eq("id", machineId).maybeSingle();
      if (error) throw error;
      if (!data) return unavailable();
      const record = data as unknown as Record<string, unknown>;
      const chariot = Object.fromEntries(TECH.split(",").map(key => [key, record[key]]));
      if (audience === "production") {
        Object.assign(chariot, { client: record.client, status: record.status, stock: record.stock, observations: observations(record) });
      } else {
        chariot.delivery_date = record.delivery_date;
      }
      return json({ audience, chariot });
    }

    if (audience === "full") {
      let query = adminClient.from("chariots").select(SHARE_FIELDS).eq("qr_id", qrId);
      if (machineId !== undefined) query = query.eq("id", machineId);
      const { data, error } = await query.maybeSingle();
      if (error) {
        console.error("sbi-share-chariot public read failed", error.message);
        return json({ error: "Impossible de charger cette fiche pour le moment." }, 500);
      }
      if (!data) return json({ error: "Ce chariot n'existe plus ou n'est plus disponible." }, 404);

      // Rebuild only the commercial assignment and delivery plan shown on the private fiche.
      const { data: relatedRows, error: relatedError } = await adminClient.from("maintenance")
        .select("id,date,type,travaux,created_at")
        .eq("qr_id", qrId)
        .in("type", ["Commercial responsable", "Planification livraison", "Annulation planification livraison"])
        .order("created_at", { ascending: true })
        .limit(1000);
      if (relatedError) {
        console.error("sbi-share-chariot related details failed", relatedError.message);
        return json({ error: "Impossible de charger les détails associés à cette fiche." }, 500);
      }
      let commercialName = "";
      const commercialRows = (relatedRows || []).filter((row: Record<string, unknown>) => row.type === "Commercial responsable");
      if (commercialRows.length) {
        try {
          const latest = commercialRows[commercialRows.length - 1] as Record<string, unknown>;
          commercialName = String((JSON.parse(String(latest.travaux || "{}")) || {}).commercial || "");
        } catch {
          commercialName = "";
        }
      }
      const plans = new Map<string, Record<string, unknown>>();
      for (const row of relatedRows || []) {
        if (row.type !== "Planification livraison" && row.type !== "Annulation planification livraison") continue;
        try {
          const item = JSON.parse(String(row.travaux || "{}"));
          if (!item?.qr) continue;
          const id = String(item.id || row.id);
          if (row.type === "Annulation planification livraison") plans.delete(id);
          else plans.set(id, {
            qr: String(item.qr),
            date: String(item.date || row.date || ""),
            time: String(item.time || ""),
            driver: String(item.driver || ""),
            destination: String(item.destination || ""),
          });
        } catch {
          // Ignore malformed historical planning entries, as the private fiche does.
        }
      }
      const plannedDelivery = [...plans.values()].find((item) => Boolean(item.date) && String(item.qr) === qrId) || null;
      return json({ chariot: { ...data, commercial_name: commercialName, planned_delivery: plannedDelivery } });
    }

    return json({ error: "Action non reconnue." }, 400);
  } catch (error) {
    console.error("sbi-share-chariot error", error instanceof Error ? error.message : "unknown");
    return json({ error: "Erreur serveur lors du partage." }, 500);
  }
});
