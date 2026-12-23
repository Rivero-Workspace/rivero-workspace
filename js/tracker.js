/* ==========================================================================
   Rivero Workspace Surabaya — Unified Attribution & Dual Tracking Layer
   - Captures UTM params from URL search OR hash query (#/promo/slug?utm_...)
   - Persists attribution & generates short WA ref codes ([Ref: VO-IG-27])
   - Deduplicates Browser Pixel + Server-Side CAPI/Events API with event_id
   - ZERO private API tokens stored in client code (server uses Worker env vars)
   ========================================================================== */

(function () {
  const UTM_KEY = 'rivero_utm_v2';
  const LOG_KEY = 'rivero_event_log_v2';
  const LEADS_KEY = 'rivero_demo_leads_v2';
  const MAX_LOG = 30;

  let pixelConfig = {
    ga4MeasurementId: '',
    metaPixelId: '',
    tiktokPixelId: '',
    capiEndpoint: '/api/track',
    leadEndpoint: '/api/lead'
  };
  let pixelsBooted = false;

  function safeParse(raw, fallback) {
    try { return raw ? JSON.parse(raw) : fallback; } catch { return fallback; }
  }

  function makeEventId(prefix = 'rw') {
    const rand = Math.random().toString(36).slice(2, 8);
    return `${prefix}_${Date.now().toString(36)}_${rand}`;
  }

  function parseQueryString(qs) {
    const out = {};
    if (!qs) return out;
    const clean = qs.startsWith('?') ? qs.slice(1) : qs;
    const params = new URLSearchParams(clean);
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid', 'ttclid'].forEach((k) => {
      const v = params.get(k);
      if (v) out[k] = v.trim();
    });
    return out;
  }

  function captureUtm(forceObj) {
    let found = forceObj ? { ...forceObj } : {};
    if (!forceObj) {
      const searchParams = parseQueryString(window.location.search);
      const hash = window.location.hash || '';
      const qIdx = hash.indexOf('?');
      const hashParams = qIdx !== -1 ? parseQueryString(hash.slice(qIdx + 1)) : {};
      found = { ...searchParams, ...hashParams };
    }

    if (Object.keys(found).length > 0) {
      const record = {
        ...found,
        landingPath: window.location.pathname + window.location.hash,
        capturedAt: new Date().toISOString()
      };
      localStorage.setItem(UTM_KEY, JSON.stringify(record));
      window.dispatchEvent(new CustomEvent('rivero:utm-updated', { detail: record }));
      return record;
    }
    return getUtm();
  }

  function getUtm() {
    return safeParse(localStorage.getItem(UTM_KEY), null);
  }

  function clearUtm() {
    localStorage.removeItem(UTM_KEY);
    window.dispatchEvent(new CustomEvent('rivero:utm-updated', { detail: null }));
  }

  function buildRefCode(prefix = 'RW', overrideUtm) {
    const utm = overrideUtm || getUtm() || {};
    const p = (prefix || 'RW').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 5);
    const srcRaw = (utm.utm_source || 'DIR').toLowerCase();
    let src = 'DIR';
    if (srcRaw.includes('ig') || srcRaw.includes('insta')) src = 'IG';
    else if (srcRaw.includes('tt') || srcRaw.includes('tiktok')) src = 'TT';
    else if (srcRaw.includes('fb') || srcRaw.includes('meta') || srcRaw.includes('face')) src = 'META';
    else if (srcRaw.includes('gg') || srcRaw.includes('google')) src = 'GG';
    else if (srcRaw.includes('wa')) src = 'WA';
    else src = srcRaw.replace(/[^a-z0-9]/g, '').slice(0, 4).toUpperCase() || 'WEB';

    const campMatch = (utm.utm_campaign || '').match(/\d{2,4}/);
    const campSuffix = campMatch ? campMatch[0].slice(-2) : '27';
    return `${p}-${src}-${campSuffix}`;
  }

  function buildWhatsAppUrl(phone, message, refPrefix = 'RW', overrideUtm) {
    const cleanPhone = String(phone || '628212323620').replace(/[^\d]/g, '');
    const normalized = cleanPhone.startsWith('0') ? '62' + cleanPhone.slice(1) : cleanPhone;
    const ref = buildRefCode(refPrefix, overrideUtm);
    const fullText = `${message}\n\n[Ref: ${ref}]`;
    return {
      url: `https://wa.me/${normalized}?text=${encodeURIComponent(fullText)}`,
      ref,
      text: fullText
    };
  }

  function getEventLog() {
    return safeParse(localStorage.getItem(LOG_KEY), []);
  }

  function pushLog(entry) {
    const log = getEventLog();
    log.unshift(entry);
    if (log.length > MAX_LOG) log.length = MAX_LOG;
    localStorage.setItem(LOG_KEY, JSON.stringify(log));
    window.dispatchEvent(new CustomEvent('rivero:event-logged', { detail: entry }));
  }

  function bootPixels(cfg) {
    pixelConfig = { ...pixelConfig, ...(cfg || {}) };
    if (pixelsBooted) return;
    pixelsBooted = true;

    // Load GA4 if public Measurement ID is configured
    if (pixelConfig.ga4MeasurementId && /^G-[A-Z0-9]+$/i.test(pixelConfig.ga4MeasurementId)) {
      const s = document.createElement('script');
      s.async = true;
      s.src = `https://www.googletagmanager.com/gtag/js?id=${pixelConfig.ga4MeasurementId}`;
      document.head.appendChild(s);
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { window.dataLayer.push(arguments); };
      window.gtag('js', new Date());
      window.gtag('config', pixelConfig.ga4MeasurementId);
    }

    // Load Meta Pixel if public Pixel ID is configured
    if (pixelConfig.metaPixelId && /^\d+$/.test(pixelConfig.metaPixelId)) {
      /* eslint-disable */
      !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
      n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
      n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
      t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,
      document,'script','https://connect.facebook.net/en_US/fbevents.js');
      /* eslint-enable */
      window.fbq('init', pixelConfig.metaPixelId);
      window.fbq('track', 'PageView');
    }

    // Load TikTok Pixel if public Pixel ID is configured
    if (pixelConfig.tiktokPixelId && /^[A-Z0-9]+$/i.test(pixelConfig.tiktokPixelId)) {
      window.TiktokAnalyticsObject = 'ttq';
      const ttq = (window.ttq = window.ttq || []);
      ttq.methods = ['page', 'track', 'identify', 'instances', 'debug', 'on', 'off', 'once', 'ready', 'alias', 'group', 'enableCookie'];
      ttq.setAndDefer = function (t, e) { t[e] = function () { t.push([e].concat(Array.prototype.slice.call(arguments, 0))); }; };
      for (let i = 0; i < ttq.methods.length; i++) ttq.setAndDefer(ttq, ttq.methods[i]);
      const s = document.createElement('script');
      s.async = true;
      s.src = `https://analytics.tiktok.com/i18n/pixel/events.js?sdkid=${pixelConfig.tiktokPixelId}&lib=ttq`;
      document.head.appendChild(s);
      ttq.page();
    }
  }

  function track(eventName, payload = {}) {
    const eventId = payload.event_id || makeEventId(eventName.slice(0, 2).toLowerCase());
    const utm = getUtm() || {};
    const entry = {
      event_id: eventId,
      event_name: eventName,
      content_name: payload.content_name || '',
      content_category: payload.content_category || '',
      ref_code: payload.ref_code || '',
      value: payload.value || 0,
      currency: 'IDR',
      utm_source: utm.utm_source || 'direct',
      utm_campaign: utm.utm_campaign || '-',
      page_url: window.location.href,
      timestamp: new Date().toISOString()
    };

    // Browser pixels (only if configured)
    try {
      if (typeof window.gtag === 'function') {
        window.gtag('event', eventName, {
          event_id: eventId,
          content_name: entry.content_name,
          value: entry.value,
          currency: 'IDR'
        });
      }
      if (typeof window.fbq === 'function') {
        window.fbq('track', eventName, {
          content_name: entry.content_name,
          content_category: entry.content_category,
          value: entry.value,
          currency: 'IDR'
        }, { eventID: eventId });
      }
      if (window.ttq && typeof window.ttq.track === 'function') {
        window.ttq.track(eventName, {
          event_id: eventId,
          content_name: entry.content_name,
          value: entry.value,
          currency: 'IDR'
        });
      }
    } catch {
      // Ignore pixel blockers gracefully
    }

    // Server-side CAPI / TikTok Events API relay (fires only on real backend hosts like Cloudflare Pages)
    const host = window.location.hostname;
    const isBackendHost = /^https?:$/i.test(window.location.protocol)
      && !host.includes('github.io')
      && host !== 'localhost'
      && host !== '127.0.0.1';
    if (isBackendHost && pixelConfig.capiEndpoint) {
      fetch(pixelConfig.capiEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(entry),
        keepalive: true
      }).catch(() => { /* Static host / offline demo fallback */ });
    }

    pushLog(entry);
    return entry;
  }

  async function saveLead(lead) {
    const utm = getUtm() || {};
    const record = {
      ...lead,
      event_id: makeEventId('ld'),
      utm_source: utm.utm_source || 'direct',
      utm_medium: utm.utm_medium || '',
      utm_campaign: utm.utm_campaign || '',
      utm_content: utm.utm_content || '',
      landing_path: utm.landingPath || window.location.hash || '/',
      created_at: new Date().toISOString()
    };

    const existing = safeParse(localStorage.getItem(LEADS_KEY), []);
    existing.unshift(record);
    localStorage.setItem(LEADS_KEY, JSON.stringify(existing.slice(0, 100)));

    track('Lead', {
      event_id: record.event_id,
      content_name: record.campaign || record.interest || 'Website Lead',
      content_category: record.pillar || 'General',
      ref_code: record.ref_code || ''
    });

    const host = window.location.hostname;
    const isBackendHost = /^https?:$/i.test(window.location.protocol)
      && !host.includes('github.io')
      && host !== 'localhost'
      && host !== '127.0.0.1';
    if (isBackendHost && pixelConfig.leadEndpoint) {
      try {
        await fetch(pixelConfig.leadEndpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(record)
        });
      } catch {
        // Fallback saved in localStorage
      }
    }
    return record;
  }

  function getSavedLeads() {
    return safeParse(localStorage.getItem(LEADS_KEY), []);
  }

  function clearLogs() {
    localStorage.removeItem(LOG_KEY);
    window.dispatchEvent(new CustomEvent('rivero:event-logged', { detail: null }));
  }

  window.RiveroTracker = {
    bootPixels,
    captureUtm,
    getUtm,
    clearUtm,
    buildRefCode,
    buildWhatsAppUrl,
    track,
    saveLead,
    getEventLog,
    getSavedLeads,
    clearLogs
  };
})();
