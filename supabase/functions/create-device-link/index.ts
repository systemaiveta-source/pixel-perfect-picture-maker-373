import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// Official app origin: one-time device links always return here.
const APP_ORIGIN = "https://whatsshop.app";
const ALLOWED_ORIGINS = new Set([
  APP_ORIGIN,
  "https://www.whatsshop.app",
  "https://id-preview--afeb2a03-03b7-4a03-8481-6795ccd206e3.lovable.app",
]);

function corsFor(origin: string | null) {
  return {
    "Access-Control-Allow-Origin": origin && ALLOWED_ORIGINS.has(origin) ? origin : APP_ORIGIN,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  const cors = corsFor(origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Método no permitido." }), { status: 405, headers: { ...cors, "Content-Type": "application/json" } });
  }

  if (!origin || !ALLOWED_ORIGINS.has(origin)) {
    return new Response(JSON.stringify({ error: "Origen no autorizado." }), { status: 403, headers: { ...cors, "Content-Type": "application/json" } });
  }

  const authorization = req.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Debes tener una sesión abierta para autorizar otro dispositivo." }), { status: 401, headers: { ...cors, "Content-Type": "application/json" } });
  }

  const url = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  if (!url || !anonKey || !serviceKey) {
    return new Response(JSON.stringify({ error: "La autenticación del servidor no está configurada." }), { status: 500, headers: { ...cors, "Content-Type": "application/json" } });
  }

  try {
    const caller = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: { user }, error: userError } = await caller.auth.getUser();
    if (userError || !user) throw new Error("La sesión actual no es válida.");

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const syntheticEmail = `device-${user.id}@whats-shop.invalid`;
    let loginEmail = user.email || syntheticEmail;

    if (!user.email) {
      const { error: updateError } = await admin.auth.admin.updateUserById(user.id, {
        email: syntheticEmail,
        email_confirm: true,
      });
      if (updateError) throw new Error("No se pudo preparar el acceso seguro de esta cuenta.");
      loginEmail = syntheticEmail;
    }

    const { data, error: linkError } = await admin.auth.admin.generateLink({
      type: "magiclink",
      email: loginEmail,
      options: { redirectTo: `${APP_ORIGIN}/acceso-dispositivo` },
    });
    if (linkError || !data?.properties?.action_link) {
      throw new Error("No se pudo generar el enlace de un solo uso. Comprueba la configuración de enlaces de Auth en Supabase.");
    }

    return new Response(JSON.stringify({ actionLink: data.properties.action_link, expiresIn: 3600 }), {
      status: 200,
      headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: error instanceof Error ? error.message : "No se pudo autorizar el dispositivo." }), {
      status: 400,
      headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
});
