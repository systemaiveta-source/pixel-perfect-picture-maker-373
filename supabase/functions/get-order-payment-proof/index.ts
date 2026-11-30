import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Método no permitido.' }), {
      status: 405, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    const { orderId, trackingToken } = await req.json();
    if (
      typeof orderId !== 'string' || !/^ord-[a-zA-Z0-9-]{6,100}$/.test(orderId) ||
      typeof trackingToken !== 'string' || !/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(trackingToken)
    ) {
      return new Response(JSON.stringify({ error: 'Enlace de comprobante no válido.' }), {
        status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !serviceRoleKey) throw new Error('La función no está configurada.');

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // The tracking UUID is an unguessable bearer capability. Require it to match
    // this exact order before using the server-only key to access the private bucket.
    const { data: tracking, error: trackingError } = await admin
      .from('order_tracking')
      .select('order_id')
      .eq('order_id', orderId)
      .eq('tracking_code', trackingToken)
      .maybeSingle();
    if (trackingError || !tracking) {
      return new Response(JSON.stringify({ error: 'No se encontró el comprobante de este pedido.' }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: order, error: orderError } = await admin
      .from('orders')
      .select('payment_proof_path, payment_status')
      .eq('id', orderId)
      .maybeSingle();
    if (orderError || !order?.payment_proof_path || !['submitted', 'verified', 'rejected'].includes(order.payment_status)) {
      return new Response(JSON.stringify({ error: 'Este pedido todavía no tiene un comprobante disponible.' }), {
        status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const { data: signed, error: signedError } = await admin.storage
      .from('order-payment-proofs')
      .createSignedUrl(order.payment_proof_path, 300);
    if (signedError || !signed?.signedUrl) throw new Error('No se pudo generar el acceso temporal al comprobante.');

    const extension = order.payment_proof_path.split('.').pop()?.toLowerCase();
    const contentType = extension === 'pdf' ? 'application/pdf'
      : extension === 'png' ? 'image/png'
      : extension === 'webp' ? 'image/webp' : 'image/jpeg';

    return new Response(JSON.stringify({ signedUrl: signed.signedUrl, contentType }), {
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store, max-age=0',
      },
    });
  } catch (error) {
    console.error('get-order-payment-proof:', error);
    return new Response(JSON.stringify({ error: 'No se pudo abrir el comprobante. Inténtalo nuevamente.' }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
