import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store, max-age=0' },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Método no permitido.' }, 405);

  let stage = 'input';
  try {
    const body = await req.json();
    const orderId = typeof body?.orderId === 'string' ? body.orderId.trim() : '';
    const trackingToken = typeof body?.trackingToken === 'string' ? body.trackingToken.trim() : '';

    if (!/^ord-[a-zA-Z0-9-]{6,100}$/.test(orderId) ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trackingToken)) {
      return json({ error: 'El enlace del comprobante está incompleto o no es válido.' }, 400);
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !serviceRoleKey) {
      console.error('get-order-payment-proof: missing server configuration');
      return json({ error: 'El servicio de comprobantes no está configurado.' }, 500);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Resolve the unguessable token first, then compare its order ID. This also
    // avoids relying on a compound filter across text and UUID columns.
    stage = 'tracking_lookup';
    const { data: tracking, error: trackingError } = await admin
      .from('order_tracking')
      .select('order_id')
      .eq('tracking_code', trackingToken)
      .maybeSingle();

    if (trackingError) {
      console.error('get-order-payment-proof tracking lookup failed:', trackingError.message);
      return json({ error: 'No se pudo validar el enlace del pedido.' }, 500);
    }
    if (!tracking || tracking.order_id !== orderId) {
      console.warn('get-order-payment-proof: token/order mismatch');
      return json({ error: 'El enlace no corresponde a este pedido. Solicita al comercio el enlace actualizado.' }, 404);
    }

    stage = 'order_lookup';
    const { data: order, error: orderError } = await admin
      .from('orders')
      .select('payment_proof_path, payment_status')
      .eq('id', orderId)
      .maybeSingle();

    if (orderError) {
      console.error('get-order-payment-proof order lookup failed:', orderError.message);
      return json({ error: 'No se pudo consultar el comprobante del pedido.' }, 500);
    }
    if (!order?.payment_proof_path) {
      return json({ error: 'Este pedido todavía no tiene un comprobante cargado.' }, 404);
    }
    if (!['submitted', 'verified', 'rejected'].includes(order.payment_status)) {
      return json({ error: 'El comprobante de este pedido aún no está disponible.' }, 404);
    }

    stage = 'storage_sign';
    const { data: signed, error: signedError } = await admin.storage
      .from('order-payment-proofs')
      .createSignedUrl(order.payment_proof_path, 300);

    if (signedError || !signed?.signedUrl) {
      console.error('get-order-payment-proof storage signing failed:', signedError?.message || 'missing signed URL');
      return json({ error: 'El comprobante existe, pero no se pudo generar el acceso temporal.' }, 500);
    }

    const extension = order.payment_proof_path.split('.').pop()?.toLowerCase();
    const contentType = extension === 'pdf' ? 'application/pdf'
      : extension === 'png' ? 'image/png'
      : extension === 'webp' ? 'image/webp' : 'image/jpeg';

    return json({ signedUrl: signed.signedUrl, contentType });
  } catch (error) {
    console.error('get-order-payment-proof failed at', stage, error);
    return json({ error: 'No se pudo abrir el comprobante. Inténtalo nuevamente.' }, 500);
  }
});
