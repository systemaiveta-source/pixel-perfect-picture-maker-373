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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Método no permitido." }, 405);
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return reply({ error: "Servicio de verificación no configurado." }, 503);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return reply({ error: "Solicitud inválida." }, 400); }
  const action = String(body.action || "");
  const purpose = String(body.purpose || "signup");
  if (!["signup", "login", "change_phone"].includes(purpose)) return reply({ error: "Propósito inválido." }, 400);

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

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  if (action === "request") {
    const n = new Uint32Array(1);
    crypto.getRandomValues(n);
    const otp = String(n[0] % 1_000_000).padStart(6, "0");
    const codeHash = await hmac(key, `${phone}:${purpose}:${otp}`);
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const ipHash = await hmac(key, ip);
    const { data, error } = await db.rpc("issue_phone_verification_code", {
      p_phone_e164: phone, p_purpose: purpose, p_code_hash: codeHash, p_request_ip_hash: ipHash,
    });
    if (error) {
      console.error("OTP issue error", error.message);
      return reply({ error: "No se pudo generar el código." }, 500);
    }
    if (data !== true) return reply({ error: "Límite alcanzado. Espera 60 segundos; máximo cinco solicitudes por hora." }, 429);
    const message = `Código único de WhatsShop: ${otp}. Vence en 5 minutos. No lo compartas.`;
    return reply({
      requested: true,
      expiresInSeconds: 300,
      delivery: "manual_whatsapp",
      whatsappUrl: `https://wa.me/${phone.slice(1)}?text=${encodeURIComponent(message)}`,
      instructions: "Abre el enlace, envía el mensaje a tu propio número y vuelve para introducir el código recibido.",
    });
  }
  if (action === "verify") {
    const otp = String(body.code || "").trim();
    if (!/^\d{6}$/.test(otp)) return reply({ error: "El código debe tener seis dígitos." }, 400);
    const codeHash = await hmac(key, `${phone}:${purpose}:${otp}`);
    const { data, error } = await db.rpc("consume_phone_verification_code", {
      p_phone_e164: phone, p_purpose: purpose, p_code_hash: codeHash,
    });
    if (error) {
      console.error("OTP verify error", error.message);
      return reply({ error: "No se pudo verificar el código." }, 500);
    }
    if (data !== true) return reply({ error: "Código incorrecto, vencido o ya utilizado." }, 400);
    return reply({ verified: true, phone });
  }
  return reply({ error: "Acción no válida." }, 400);
});
