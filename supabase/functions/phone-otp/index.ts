import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function reply(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });
}
function hex(b: Uint8Array) { return Array.from(b, x => x.toString(16).padStart(2, "0")).join(""); }
async function hmac(secret: string, value: string) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value))));
}
function randomPassword() {
  const bytes = new Uint8Array(48);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
async function findUserByPhone(admin: ReturnType<typeof createClient>, phone: string) {
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const found = data.users.find((candidate) => candidate.phone === phone || candidate.app_metadata?.phone_e164 === phone);
    if (found) return found;
    if (data.users.length < 1000) return null;
  }
  throw new Error("No se pudo localizar la cuenta telefónica.");
}

async function findUserForPhone(admin: ReturnType<typeof createClient>, phone: string) {
  const byAuthPhone = await findUserByPhone(admin, phone);
  if (byAuthPhone) return byAuthPhone;

  const { data: profiles, error } = await admin.from("profiles")
    .select("uid").eq("whatsapp_number", phone).limit(2);
  if (error) throw error;
  if (profiles && profiles.length > 1) throw new Error("El número está vinculado a más de una cuenta.");
  if (!profiles?.length) return null;

  const { data, error: userError } = await admin.auth.admin.getUserById(profiles[0].uid);
  if (userError) throw userError;
  return data.user;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Método no permitido." }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const publicKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !serviceKey || !publicKey) return reply({ error: "Servicio de verificación no configurado." }, 503);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply({ error: "Solicitud inválida." }, 400); }
  const action = String(body.action || "");
  const purpose = String(body.purpose || "signup");
  if (!["signup", "login"].includes(purpose)) return reply({ error: "Propósito inválido." }, 400);

  let phone = String(body.phone || "").trim();
  if (body.countryCode) {
    const cc = String(body.countryCode).replace(/\D/g, "");
    const local = phone.replace(/\D/g, "");
    phone = cc && local ? `+${cc}${local}` : "";
  } else {
    phone = phone.replace(/[\s()-]/g, "");
    if (/^\d+$/.test(phone)) phone = `+${phone}`;
  }
  if (!/^\+[1-9][0-9]{6,14}$/.test(phone)) return reply({ error: "Número internacional inválido." }, 400);

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  if (action === "request") {
    const n = new Uint32Array(1);
    crypto.getRandomValues(n);
    const otp = String(n[0] % 1_000_000).padStart(6, "0");
    const codeHash = await hmac(serviceKey, `${phone}:${purpose}:${otp}`);
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const ipHash = await hmac(serviceKey, ip);
    const { data, error } = await admin.rpc("issue_phone_verification_code", {
      p_phone_e164: phone, p_purpose: purpose, p_code_hash: codeHash, p_request_ip_hash: ipHash,
    });
    if (error) { console.error("OTP issue error", error.message); return reply({ error: "No se pudo generar el código." }, 500); }
    if (data !== true) return reply({ error: "Límite alcanzado. Espera 60 segundos; máximo cinco solicitudes por hora." }, 429);
    const message = `Código único de WhatsShop: ${otp}. Vence en 5 minutos. No lo compartas.`;
    return reply({
      requested: true, expiresInSeconds: 300, delivery: "manual_whatsapp",
      whatsappUrl: `https://wa.me/${phone.slice(1)}?text=${encodeURIComponent(message)}`,
      instructions: "Abre WhatsApp, envía el mensaje preparado a tu propio número y vuelve para introducir el código.",
    });
  }

  if (action === "verify") {
    const otp = String(body.code || "").trim();
    if (!/^\d{6}$/.test(otp)) return reply({ error: "El código debe tener seis dígitos." }, 400);
    const codeHash = await hmac(serviceKey, `${phone}:${purpose}:${otp}`);
    const { data, error } = await admin.rpc("consume_phone_verification_code", {
      p_phone_e164: phone, p_purpose: purpose, p_code_hash: codeHash,
    });
    if (error) { console.error("OTP verify error", error.message); return reply({ error: "No se pudo verificar el código." }, 500); }
    if (data !== true) return reply({ error: "Código incorrecto, vencido o ya utilizado." }, 400);

    const syntheticEmail = `wa-${phone.replace(/\D/g, "")}@whats-shop.invalid`;
    const password = randomPassword();
    let authUser = await findUserForPhone(admin, phone);
    if (purpose === "signup" && authUser) return reply({ error: "Este número ya tiene una cuenta. Selecciona Iniciar sesión." }, 409);
    if (purpose === "login" && !authUser) return reply({ error: "No encontramos una cuenta con ese número. Selecciona Crear cuenta." }, 404);

    if (!authUser) {
      const { data: created, error: createError } = await admin.auth.admin.createUser({
        email: syntheticEmail, email_confirm: true, password,
        app_metadata: { auth_method: "whatsapp_otp", phone_e164: phone, phone_verified: true },
      });
      if (createError || !created.user) {
        console.error("Phone account creation failed", createError?.message || "unknown");
        authUser = await findUserForPhone(admin, phone);
        if (!authUser) return reply({ error: "No se pudo crear la cuenta. Intenta nuevamente." }, 500);
      } else authUser = created.user;
    } else {
      const { error: updateError } = await admin.auth.admin.updateUserById(authUser.id, {
        email: authUser.email || syntheticEmail, email_confirm: true, password,
        app_metadata: { ...(authUser.app_metadata || {}), auth_method: "whatsapp_otp", phone_e164: phone, phone_verified: true },
      });
      if (updateError) { console.error("Phone account update failed", updateError.message); return reply({ error: "No se pudo preparar la sesión. Intenta nuevamente." }, 500); }
    }

    const loginEmail = authUser.email || syntheticEmail;
    const { error: profileUpdateError } = await admin.from("profiles")
      .update({ whatsapp_verified: true, updated_at: new Date().toISOString() })
      .eq("uid", authUser.id);
    if (profileUpdateError) {
      console.error("Verified profile update failed", profileUpdateError.message);
      return reply({ error: "No se pudo actualizar la verificación de la cuenta." }, 500);
    }

    const client = createClient(url, publicKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: signedIn, error: signInError } = await client.auth.signInWithPassword({ email: loginEmail, password });
    if (signInError || !signedIn.session) {
      console.error("Phone session creation failed", signInError?.message || "missing session");
      return reply({ error: "El código se verificó, pero no se pudo iniciar la sesión. Solicita otro código." }, 500);
    }
    return reply({
      verified: true, phone, access_token: signedIn.session.access_token,
      refresh_token: signedIn.session.refresh_token, expires_in: signedIn.session.expires_in,
      token_type: signedIn.session.token_type,
    });
  }
  return reply({ error: "Acción no válida." }, 400);
});
