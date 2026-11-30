import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": Deno.env.get("APP_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function randomToken(length = 12) {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return json({ error: "Sesión requerida" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json({ error: "Configuración del servidor incompleta" }, 500);
  }

  const caller = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await caller.auth.getUser();
  if (userError || !userData.user) return json({ error: "Sesión inválida" }, 401);

  // Read the caller's own role with the verified JWT. RLS explicitly permits
  // authenticated users to read their own user_roles row. Keep service-role
  // privileges exclusively for the privileged account/database writes below.
  const { data: role, error: roleError } = await caller
    .from("user_roles")
    .select("role")
    .eq("user_id", userData.user.id)
    .in("role", ["admin", "super_admin"])
    .maybeSingle();
  if (roleError) {
    console.error("admin-create-sales-agent role lookup failed:", roleError.message);
    return json({ error: "No se pudo verificar el rol del administrador" }, 500);
  }
  if (!role) return json({ error: "Solo el administrador general puede crear agentes" }, 403);

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let payload: { name?: string; email?: string; phone?: string; commissions?: Record<string, number> };
  try {
    payload = await req.json();
  } catch {
    return json({ error: "Solicitud JSON inválida" }, 400);
  }

  const name = (payload.name ?? "").trim().slice(0, 120);
  const email = (payload.email ?? "").trim().toLowerCase().slice(0, 200);
  const phone = (payload.phone ?? "").trim().slice(0, 30);
  if (name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !phone) {
    return json({ error: "Nombre, correo válido y teléfono son obligatorios" }, 400);
  }
  const commissions = payload.commissions ?? {};
  for (const [plan, value] of Object.entries(commissions)) {
    if (!plan.trim() || typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) {
      return json({ error: "Cada comisión debe ser un porcentaje entre 0 y 100" }, 400);
    }
  }

  const temporaryPassword = randomToken(18);
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password: temporaryPassword,
    email_confirm: true,
    user_metadata: { full_name: name, account_type: "sales_agent" },
  });
  if (createError || !created.user) return json({ error: createError?.message ?? "No se pudo crear la cuenta" }, 400);

  const referralCode = "WS" + Array.from(crypto.getRandomValues(new Uint8Array(6)))
    .map((byte) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[byte % 32]).join("");
  const { data: agent, error: agentError } = await admin
    .from("sales_agents")
    .insert({
      user_id: created.user.id,
      name,
      email,
      phone,
      referral_code: referralCode,
      created_by: userData.user.id,
    })
    .select("id,name,email,phone,referral_code,status")
    .single();

  if (agentError || !agent) {
    await admin.auth.admin.deleteUser(created.user.id);
    return json({ error: agentError?.message ?? "No se pudo registrar el agente" }, 500);
  }

  const commissionRows = Object.entries(commissions).map(([plan, commission_percent]) => ({
    agent_id: agent.id,
    plan,
    commission_percent,
  }));
  if (commissionRows.length) {
    const { error: commissionError } = await admin.from("sales_agent_plan_commissions").insert(commissionRows);
    if (commissionError) {
      await admin.from("sales_agents").delete().eq("id", agent.id);
      await admin.auth.admin.deleteUser(created.user.id);
      return json({ error: commissionError.message }, 500);
    }
  }

  return json({
    agent,
    temporary_password: temporaryPassword,
    referral_url: `${Deno.env.get("PUBLIC_APP_URL") ?? "https://whatsshop.lovable.app"}/crear?ref=${referralCode}`,
    message: "Entrega esta contraseña temporal al agente. No volverá a mostrarse.",
  }, 201);
});