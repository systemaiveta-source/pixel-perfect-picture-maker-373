import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://whatsshop.app",
  "https://www.whatsshop.app",
  "https://whatsshop.lovable.app",
]);

function corsHeaders(origin: string | null) {
  const allowed = origin && (allowedOrigins.has(origin) || /^https:\/\/[a-z0-9-]+--[a-z0-9-]+\.lovable\.app$/.test(origin));
  return {
    "Access-Control-Allow-Origin": allowed ? origin : "https://whatsshop.app",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  const headers = corsHeaders(req.headers.get("Origin"));
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "Método no permitido", stage: "method" }, 405, headers);

  let stage = "authorization";
  try {
    const authorization = req.headers.get("Authorization");
    if (!authorization?.startsWith("Bearer ")) return json({ error: "Sesión requerida", stage }, 401, headers);

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceRoleKey) return json({ error: "Configuración del servidor incompleta", stage: "configuration" }, 500, headers);

    const caller = createClient(url, anonKey, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    stage = "session";
    const { data: authData, error: authError } = await caller.auth.getUser();
    if (authError || !authData.user) return json({ error: "Sesión inválida", detail: authError?.message, stage }, 401, headers);

    stage = "admin_permission";
    // limit(1) avoids maybeSingle() failing when an administrator has both admin roles.
    const { data: adminRole, error: roleError } = await caller
      .from("user_roles")
      .select("role")
      .eq("user_id", authData.user.id)
      .in("role", ["admin", "super_admin"])
      .limit(1)
      .maybeSingle();
    if (roleError) return json({ error: "No se pudo verificar el rol del administrador", detail: roleError.message, stage }, 500, headers);
    if (!adminRole) return json({ error: "Solo el administrador general puede validar cuentas de closer", stage }, 403, headers);

    stage = "request_body";
    let payload: { user_id?: string };
    try { payload = await req.json(); } catch { return json({ error: "Solicitud JSON inválida", stage }, 400, headers); }
    const userId = (payload.user_id ?? "").trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
      return json({ error: "Selecciona una cuenta registrada válida", stage }, 400, headers);
    }

    const admin = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    stage = "find_account";
    const { data: target, error: targetError } = await admin.auth.admin.getUserById(userId);
    if (targetError || !target.user?.email) return json({ error: "No se encontró una cuenta con correo electrónico", detail: targetError?.message, stage }, 404, headers);

    stage = "confirm_email";
    const { error: confirmError } = await admin.auth.admin.updateUserById(userId, { email_confirm: true });
    if (confirmError) return json({ error: "No se pudo confirmar el correo", detail: confirmError.message, stage }, 400, headers);

    // Use the authenticated administrator JWT for both privileged RPCs. Their
    // SECURITY DEFINER bodies validate auth.uid() against platform-admin roles.
    stage = "enable_promoter";
    const { data: promoter, error: promoterError } = await caller.rpc("admin_set_sales_agent_role", {
      p_user_id: userId,
      p_enabled: true,
    });
    if (promoterError || promoter?.enabled !== true) {
      return json({ error: "El correo quedó confirmado, pero no se pudo activar el rol de promotor", detail: promoterError?.message ?? "La función no confirmó enabled=true", stage }, 400, headers);
    }

    stage = "enable_closer";
    const { data: closer, error: closerError } = await caller.rpc("admin_set_whatsapp_closer_for_promoter", {
      p_user_id: userId,
      p_enabled: true,
      p_categories: [],
      p_departments: [],
    });
    if (closerError || closer?.enabled !== true) {
      return json({ error: "El promotor quedó activo, pero no se pudo habilitar Closer Digital", detail: closerError?.message ?? "La función no confirmó enabled=true", stage }, 400, headers);
    }

    // Keep the profile email in sync, but never block the role activation on this
    // optional display/search field update.
    stage = "profile_sync";
    const { error: profileError } = await admin.from("profiles").update({ email: target.user.email }).eq("uid", userId);

    return json({
      success: true,
      user_id: userId,
      email: target.user.email,
      email_confirmed: true,
      promoter_enabled: true,
      closer_enabled: true,
      profile_email_synced: !profileError,
      profile_sync_warning: profileError?.message,
      message: "Correo validado y accesos de promotor y closer habilitados.",
    }, 200, headers);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error("admin-validate-closer-account failed", { stage, detail });
    return json({ error: "No se pudo completar la validación de closer", detail, stage }, 500, headers);
  }
});
