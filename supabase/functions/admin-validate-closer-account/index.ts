import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "https://whatsshop.app",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Sesión requerida" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceRoleKey) return json({ error: "Configuración del servidor incompleta" }, 500);

  const caller = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await caller.auth.getUser();
  if (authError || !authData.user) return json({ error: "Sesión inválida" }, 401);

  const { data: adminRole, error: roleError } = await caller
    .from("user_roles")
    .select("role")
    .eq("user_id", authData.user.id)
    .in("role", ["admin", "super_admin"])
    .maybeSingle();
  if (roleError) return json({ error: "No se pudo verificar el rol del administrador" }, 500);
  if (!adminRole) return json({ error: "Solo el administrador general puede validar cuentas de closer" }, 403);

  let payload: { user_id?: string };
  try { payload = await req.json(); } catch { return json({ error: "Solicitud JSON inválida" }, 400); }
  const userId = (payload.user_id ?? "").trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
    return json({ error: "Selecciona una cuenta registrada válida" }, 400);
  }

  const admin = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: target, error: targetError } = await admin.auth.admin.getUserById(userId);
  if (targetError || !target.user?.email) return json({ error: "No se encontró una cuenta con correo electrónico" }, 404);

  // Admin explicitly validates the registered email; no new identity is created.
  const { error: confirmError } = await admin.auth.admin.updateUserById(userId, { email_confirm: true });
  if (confirmError) return json({ error: "No se pudo confirmar el correo: " + confirmError.message }, 400);

  // Keep the profile email in sync with the canonical Auth address so admin search finds the new email.
  const { error: profileError } = await admin.from("profiles").update({ email: target.user.email }).eq("uid", userId);
  if (profileError) return json({ error: "El correo fue confirmado, pero no se pudo sincronizar el perfil: " + profileError.message }, 400);

  const { data: promoter, error: promoterError } = await caller.rpc("admin_set_sales_agent_role", {
    p_user_id: userId,
    p_enabled: true,
  });
  if (promoterError || promoter?.enabled !== true) {
    return json({ error: promoterError?.message ?? "No se pudo activar el rol de promotor" }, 400);
  }

  const { data: closer, error: closerError } = await caller.rpc("admin_set_whatsapp_closer_for_promoter", {
    p_user_id: userId,
    p_enabled: true,
    p_categories: [],
    p_departments: [],
  });
  if (closerError || closer?.enabled !== true) {
    return json({ error: closerError?.message ?? "No se pudo activar Closer Digital" }, 400);
  }

  return json({
    success: true,
    user_id: userId,
    email: target.user.email,
    email_confirmed: true,
    promoter_enabled: true,
    closer_enabled: true,
    message: "Correo validado y accesos de promotor y closer habilitados.",
  });
});
