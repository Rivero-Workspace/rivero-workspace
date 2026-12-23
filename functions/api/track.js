/**
 * Cloudflare Pages Function — /api/track
 * Server-side relay for Meta Conversions API (CAPI) & TikTok Events API.
 * Uses the same event_id generated in the browser for exact deduplication.
 *
 * Configure these Secrets in Cloudflare Pages → Settings → Environment Variables:
 *   META_PIXEL_ID
 *   META_CAPI_TOKEN
 *   TIKTOK_PIXEL_ID
 *   TIKTOK_EVENTS_TOKEN
 */

export async function onRequestPost(context) {
  try {
    const body = await context.request.json();
    const eventName = String(body.event_name || 'ViewContent').slice(0, 64);
    const eventId = String(body.event_id || '').slice(0, 96);
    const eventTime = Math.floor(Date.now() / 1000);
    const env = context.env || {};
    const clientIp = context.request.headers.get('CF-Connecting-IP') || '';
    const userAgent = context.request.headers.get('User-Agent') || '';

    const results = { event_id: eventId, meta: 'skipped', tiktok: 'skipped' };

    // 1. Meta Conversions API (CAPI)
    if (env.META_PIXEL_ID && env.META_CAPI_TOKEN) {
      const metaRes = await fetch(
        `https://graph.facebook.com/v21.0/${env.META_PIXEL_ID}/events?access_token=${encodeURIComponent(env.META_CAPI_TOKEN)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            data: [{
              event_name: eventName,
              event_time: eventTime,
              event_id: eventId,
              action_source: 'website',
              event_source_url: body.page_url || '',
              user_data: {
                client_ip_address: clientIp,
                client_user_agent: userAgent
              },
              custom_data: {
                content_name: body.content_name || '',
                content_category: body.content_category || '',
                currency: 'IDR',
                value: Number(body.value || 0)
              }
            }]
          })
        }
      );
      results.meta = metaRes.ok ? 'ok' : `http_${metaRes.status}`;
    }

    // 2. TikTok Events API
    if (env.TIKTOK_PIXEL_ID && env.TIKTOK_EVENTS_TOKEN) {
      const ttRes = await fetch('https://business-api.tiktok.com/open_api/v1.3/event/track/', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Access-Token': env.TIKTOK_EVENTS_TOKEN
        },
        body: JSON.stringify({
          event_source: 'web',
          event_source_id: env.TIKTOK_PIXEL_ID,
          data: [{
            event: eventName,
            event_time: eventTime,
            event_id: eventId,
            page: { url: body.page_url || '' },
            user: { ip: clientIp, user_agent: userAgent },
            properties: {
              content_name: body.content_name || '',
              currency: 'IDR',
              value: Number(body.value || 0)
            }
          }]
        })
      });
      results.tiktok = ttRes.ok ? 'ok' : `http_${ttRes.status}`;
    }

    return new Response(JSON.stringify(results), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: 'invalid_payload' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
