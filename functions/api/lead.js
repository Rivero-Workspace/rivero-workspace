/**
 * Cloudflare Pages Function — /api/lead
 * Inserts UTM-attributed promo leads straight into Supabase.
 *
 * Configure these Secrets in Cloudflare Pages → Settings → Environment Variables:
 *   SUPABASE_URL
 *   SUPABASE_SERVICE_ROLE_KEY
 */

export async function onRequestPost(context) {
  try {
    const body = await context.request.json();
    const env = context.env || {};

    if (!body.name || !body.phone) {
      return new Response(JSON.stringify({ error: 'name_and_phone_required' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const row = {
      name: String(body.name).slice(0, 140),
      phone: String(body.phone).slice(0, 40),
      note: String(body.note || '').slice(0, 800),
      campaign: String(body.campaign || '').slice(0, 160),
      slug: String(body.slug || '').slice(0, 80),
      pillar: String(body.pillar || '').slice(0, 80),
      ref_code: String(body.ref_code || '').slice(0, 32),
      event_id: String(body.event_id || '').slice(0, 96),
      utm_source: String(body.utm_source || 'direct').slice(0, 80),
      utm_medium: String(body.utm_medium || '').slice(0, 80),
      utm_campaign: String(body.utm_campaign || '').slice(0, 120),
      utm_content: String(body.utm_content || '').slice(0, 120),
      landing_path: String(body.landing_path || '').slice(0, 240)
    };

    if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
      return new Response(JSON.stringify({ saved: false, reason: 'supabase_env_not_configured', preview: row }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const res = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/leads`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        Prefer: 'return=representation'
      },
      body: JSON.stringify(row)
    });

    if (!res.ok) {
      return new Response(JSON.stringify({ saved: false, status: res.status }), {
        status: 502,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const inserted = await res.json();
    return new Response(JSON.stringify({ saved: true, id: inserted[0]?.id || null }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' }
    });
  } catch {
    return new Response(JSON.stringify({ error: 'invalid_payload' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
