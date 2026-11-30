import { createClient } from "npm:@supabase/supabase-js@2";
const corsHeaders = {
  "Access-Control-Allow-Origin": Deno.env.get("APP_ORIGIN") ?? "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
function randomPassword(length = 20) {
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
  if (!supabaseUrl || !anonKey || !serviceRoleKey) return json({ error: "Configuración del servidor incompleta" }, 500);
  const caller = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } });
  const { data: userData, error: userError } = await caller.auth.getUser();
  if (userError || !userData.user) return json({ error: "Sesión inválida" }, 401);
  const { data: role, error: roleError } = await caller.from("user_roles").select("role")
    .eq("user_id", userData.user.id).in("role", ["admin", "super_admin"]).maybeSingle();
  if (roleError) return json({ error: "No se pudo verificar el rol del administrador" }, 500);
  if (!role) return json({ error: "Solo el administrador general puede cambiar contraseñas de promotores" }, 403);
  let payload: { agent_id?: string; new_password?: string };
  try { payload = await req.json(); } catch { return json({ error: "Solicitud JSON inválida" }, 400); }
  const agentId = (payload.agent_id ?? "").trim();
  const requestedPassword = payload.new_password ?? "";
  if (!agentId) return json({ error: "Falta el identificador del promotor" }, 400);
  if (requestedPassword && (requestedPassword.length < 10 || requestedPassword.length > 128)) return json({ error: "La contraseña debe tener entre 10 y 128 caracteres" }, 400);
  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: agent, error: agentError } = await admin.from("sales_agents").select("id,user_id,email").eq("id", agentId).maybeSingle();
  if (agentError) return json({ error: "No se pudo consultar el promotor" }, 500);
  if (!agent?.user_id) return json({ error: "Promotor no encontrado o sin cuenta vinculada" }, 404);
  const temporaryPassword = requestedPassword || randomPassword();
  const { error: updateError } = await admin.auth.admin.updateUserById(agent.user_id, { password: temporaryPassword });
  if (updateError) return json({ error: updateError.message }, 400);
  return json({ success: true, email: agent.email, temporary_password: temporaryPassword, message: "Contraseña actualizada. Por seguridad no se almacena en texto legible." });
});
