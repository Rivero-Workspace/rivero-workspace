/* ==========================================================================
   Rivero Workspace Surabaya — Main SPA Application & Router
   - Clean 5-pillar Rivero Workspace Surabaya architecture
   - Supports Home, /promo Hub, and /promo/:slug dedicated landing pages
   - Dual hash (#/promo/...) & clean path (/promo/...) routing for GH + CF Pages
   - Live inline editing & CMS integration
   ========================================================================== */

(function () {
  const DRAFT_KEY = 'rivero_site_draft_v2';
  const IDB_NAME = 'rivero_cms_db_v1';
  const IDB_DRAFT_STORE = 'drafts';
  const IDB_MEDIA_STORE = 'media';

  let siteData = null;
  let workspaceFilter = 'All';
  let promoFilter = 'all';
  let activeUtmLabPreset = {
    source: 'ig',
    medium: 'paid_social',
    campaign: 'vo_jan27',
    slug: 'virtual-office',
    refPrefix: 'VO'
  };
  let countdownTimer = null;

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function toast(msg) {
    const host = document.getElementById('toast-container');
    if (!host) return;
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateY(-6px)';
      el.style.transition = 'all 180ms ease';
      setTimeout(() => el.remove(), 220);
    }, 3200);
  }

  function openDraftDb() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_DRAFT_STORE)) {
          db.createObjectStore(IDB_DRAFT_STORE);
        }
        if (!db.objectStoreNames.contains(IDB_MEDIA_STORE)) {
          db.createObjectStore(IDB_MEDIA_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function idbSetDraft(data) {
    try {
      const db = await openDraftDb();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_DRAFT_STORE, 'readwrite');
        tx.objectStore(IDB_DRAFT_STORE).put(data, DRAFT_KEY);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      return false;
    }
  }

  async function idbGetDraft() {
    try {
      const db = await openDraftDb();
      return await new Promise((resolve) => {
        const tx = db.transaction(IDB_DRAFT_STORE, 'readonly');
        const req = tx.objectStore(IDB_DRAFT_STORE).get(DRAFT_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch {
      return null;
    }
  }

  async function idbClearDraft() {
    try {
      const db = await openDraftDb();
      await new Promise((resolve) => {
        const tx = db.transaction(IDB_DRAFT_STORE, 'readwrite');
        tx.objectStore(IDB_DRAFT_STORE).delete(DRAFT_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch { /* ignore */ }
  }

  function normalizeData(data) {
    const def = window.RIVERO_DEFAULT_DATA || {};
    if (!data || typeof data !== 'object') return clone(def);
    if (!data.brand) data.brand = clone(def.brand || {});
    if (typeof data.brand.logoUrl !== 'string') data.brand.logoUrl = '';
    if (typeof data.brand.logoText !== 'string') data.brand.logoText = def.brand?.logoText || 'R';
    if (!data.sections) data.sections = clone(def.sections || {});
    if (!data.sections.lawTax) data.sections.lawTax = clone(def.sections?.lawTax || {});
    if (!data.sections.lawTax.image) data.sections.lawTax.image = def.sections?.lawTax?.image || 'assets/law-tax-suite.jpg';
    if (!data.sections.clients) data.sections.clients = clone(def.sections?.clients || {
      kicker: 'Trusted Partners & Clients',
      title: 'Brands & businesses we collaborate with',
      desc: 'Selected corporate tenants, event hosts, and commercial partners across Surabaya.'
    });
    if (!Array.isArray(data.clientLogos)) {
      data.clientLogos = clone(def.clientLogos || []);
    }
    return data;
  }

  function saveDraft() {
    idbSetDraft(siteData);
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(siteData));
    } catch {
      // IndexedDB keeps full draft including compressed uploaded images
    }
  }

  function resetDefaults() {
    localStorage.removeItem(DRAFT_KEY);
    idbClearDraft();
    siteData = normalizeData(clone(window.RIVERO_DEFAULT_DATA));
    render();
  }

  async function loadData() {
    const idbDraft = await idbGetDraft();
    if (idbDraft && idbDraft.brand && Array.isArray(idbDraft.promos)) {
      siteData = normalizeData(idbDraft);
      return;
    }

    const draft = localStorage.getItem(DRAFT_KEY);
    if (draft) {
      try {
        const parsed = JSON.parse(draft);
        if (parsed && parsed.brand && Array.isArray(parsed.promos)) {
          siteData = normalizeData(parsed);
          return;
        }
      } catch { /* fall through */ }
    }

    if (/^https?:$/i.test(window.location.protocol)) {
      try {
        const res = await fetch('data/site-data.json', { cache: 'no-cache' });
        if (res.ok) {
          siteData = normalizeData(await res.json());
          return;
        }
      } catch { /* fallback below */ }
    }

    siteData = normalizeData(clone(window.RIVERO_DEFAULT_DATA));
  }

  function parseRoute() {
    const rawHash = window.location.hash || '';
    if (rawHash === '#/admin=A') {
      return { view: 'home', openAdmin: true };
    }
    if (rawHash.startsWith('#/promo/')) {
      const rest = rawHash.slice('#/promo/'.length).split('?')[0].replace(/\/+$/, '');
      if (rest) return { view: 'campaign', slug: decodeURIComponent(rest) };
    }
    if (rawHash.startsWith('#/promo')) {
      return { view: 'promo-hub' };
    }
    const path = window.location.pathname || '/';
    const match = path.match(/\/promo\/([^/?#]+)/);
    if (match && match[1]) return { view: 'campaign', slug: decodeURIComponent(match[1]) };
    if (/\/promo\/?$/.test(path)) return { view: 'promo-hub' };
    return { view: 'home' };
  }

  function navigate(target) {
    closeMobileNav();
    if (target.startsWith('#/')) {
      window.location.hash = target;
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (target.startsWith('#')) {
      const route = parseRoute();
      if (route.view !== 'home') {
        window.location.hash = '#/';
        render();
        setTimeout(() => {
          const el = document.querySelector(target);
          if (el) el.scrollIntoView({ behavior: 'smooth' });
        }, 80);
      } else {
        const el = document.querySelector(target);
        if (el) el.scrollIntoView({ behavior: 'smooth' });
      }
    }
  }

  function closeMobileNav() {
    const drawer = document.getElementById('mobile-nav-drawer');
    if (drawer) drawer.classList.remove('open');
  }

  function formatCountdown(iso) {
    if (!iso) return 'Limited Offer';
    const diff = new Date(iso).getTime() - Date.now();
    if (Number.isNaN(diff)) return 'Active';
    if (diff <= 0) return 'Ended';
    const d = Math.floor(diff / 86400000);
    const h = Math.floor((diff % 86400000) / 3600000);
    const m = Math.floor((diff % 3600000) / 60000);
    return `${d}d ${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m`;
  }

  function startCountdowns() {
    if (countdownTimer) clearInterval(countdownTimer);
    const tick = () => {
      document.querySelectorAll('[data-countdown]').forEach((el) => {
        el.textContent = formatCountdown(el.getAttribute('data-countdown'));
      });
    };
    tick();
    countdownTimer = setInterval(tick, 30000);
  }

  function getPhone(key) {
    const p = siteData.brand.phones || {};
    return p[key] || p.main || '628212323620';
  }

  function openTrackedWa(phoneKey, message, refPrefix, label, category) {
    const { url, ref } = window.RiveroTracker.buildWhatsAppUrl(getPhone(phoneKey), message, refPrefix);
    window.RiveroTracker.track('Lead', {
      content_name: label,
      content_category: category,
      ref_code: ref
    });
    window.open(url, '_blank', 'noopener,noreferrer');
    toast(`WhatsApp opened with tracking code [Ref: ${ref}]`);
  }

  function renderUtmBanner() {
    const host = document.getElementById('utm-banner-host');
    const utm = window.RiveroTracker.getUtm();
    if (!utm || !utm.utm_source) {
      host.innerHTML = '';
      return;
    }
    const refPreview = window.RiveroTracker.buildRefCode('RW', utm);
    host.innerHTML = `
      <div class="utm-banner">
        <div class="container utm-banner-inner">
          <span>Attribution active: <code>source=${esc(utm.utm_source)}</code> ${utm.utm_campaign ? `<code>campaign=${esc(utm.utm_campaign)}</code>` : ''} → auto-attached to WhatsApp as <code>[Ref: ${esc(refPreview)}]</code></span>
          <button id="clear-utm-btn" class="btn-ghost" style="color:var(--text-inverse-muted);font-size:11.5px;padding:2px 8px;border-radius:4px;">Clear UTM</button>
        </div>
      </div>
    `;
    document.getElementById('clear-utm-btn').addEventListener('click', () => {
      window.RiveroTracker.clearUtm();
      renderUtmBanner();
    });
  }

  function renderLogoSlot(el, brand, isFooter) {
    if (!el) return;
    const url = (brand.logoUrl || '').trim();
    const fallback = (brand.logoText || brand.name || 'R').trim().slice(0, 2).toUpperCase();
    if (url) {
      el.classList.add('has-logo');
      el.innerHTML = `<img class="brand-logo-img" src="${esc(url)}" alt="${esc(brand.fullName || brand.name)}" />`;
      if (isFooter) {
        el.style.background = 'transparent';
      }
    } else {
      el.classList.remove('has-logo');
      el.textContent = fallback || 'R';
      el.style.background = isFooter ? 'var(--accent-brass)' : '';
    }
  }

  function updateChrome() {
    const b = siteData.brand;
    document.getElementById('header-brand-name').textContent = b.name;
    document.getElementById('header-brand-sub').textContent = b.city;
    document.title = `${b.fullName} — Workspace, Ballroom, Law & Tax, Ads Studio & Promo Hub`;

    renderLogoSlot(document.getElementById('header-logo-slot'), b, false);
    renderLogoSlot(document.getElementById('footer-logo-slot'), b, true);

    if (b.logoUrl) {
      const fav = document.querySelector('link[rel="icon"]');
      if (fav) fav.setAttribute('href', b.logoUrl);
    }

    const route = parseRoute();
    document.querySelectorAll('.nav-link').forEach((link) => {
      const target = link.getAttribute('data-route') || '';
      const active =
        (route.view === 'promo-hub' && target === '#/promo') ||
        (route.view === 'campaign' && target === '#/promo');
      link.classList.toggle('active', active);
    });

    const footerBrand = document.getElementById('footer-brand-name');
    if (footerBrand) footerBrand.textContent = b.fullName;
    const footerAddr = document.getElementById('footer-address');
    if (footerAddr) footerAddr.textContent = b.address;
    const footerHours = document.getElementById('footer-hours');
    if (footerHours) footerHours.textContent = b.hours;
    const footerPhone = document.getElementById('footer-phone-main');
    if (footerPhone) footerPhone.textContent = b.phones.mainDisplay;
    const footerMaps = document.getElementById('footer-maps-link');
    if (footerMaps) {
      footerMaps.href = b.googleMapsUrl;
      footerMaps.textContent = b.googleMapsLabel || 'Open Verified Google Maps';
    }
    const footerEmail = document.getElementById('footer-email');
    if (footerEmail) {
      footerEmail.href = `mailto:${b.email}`;
      footerEmail.textContent = b.email;
    }
    const footerIg = document.getElementById('footer-ig');
    if (footerIg) footerIg.href = b.instagram;
    const footerTt = document.getElementById('footer-tt');
    if (footerTt) footerTt.href = b.tiktok;
    const footerLegal = document.getElementById('footer-disclaimer');
    if (footerLegal) footerLegal.textContent = b.legalDisclaimer;
  }

  function renderPromoCard(p) {
    const isClient = p.ownerType === 'client';
    const promoIdx = siteData.promos.indexOf(p);
    return `
      <article class="promo-card">
        <div class="promo-card-media" data-edit-img="promos.${promoIdx}.image" data-edit-img-label="Drop / klik foto promo">
          <img src="${esc(p.image)}" alt="${esc(p.title)}" loading="lazy" />
          <div class="promo-badges">
            <span class="badge ${isClient ? 'badge-client' : 'badge-own'}">${isClient ? 'Client Promo' : 'Rivero Offer'}</span>
            <span class="badge badge-timer" data-countdown="${esc(p.expiry)}">${formatCountdown(p.expiry)}</span>
          </div>
        </div>
        <div class="promo-card-body">
          <div class="promo-pillar">${esc(p.pillar)}</div>
          <h3 class="promo-title">${esc(p.title)}</h3>
          <p class="promo-desc">${esc(p.subtitle)}</p>
          <div class="promo-pricing">
            <span class="promo-price-now">${esc(p.price)}</span>
            ${p.originalPrice ? `<span class="promo-price-was">${esc(p.originalPrice)}</span>` : ''}
          </div>
          <div class="promo-card-actions">
            <button class="btn btn-sm btn-primary" data-open-campaign="${esc(p.slug)}">Open Page</button>
            <button class="btn btn-sm btn-light" data-wa-promo="${esc(p.id)}">WhatsApp</button>
          </div>
        </div>
      </article>
    `;
  }

  function renderHome() {
    const d = siteData;
    const filteredSpaces = workspaceFilter === 'All'
      ? d.workspaces
      : d.workspaces.filter((w) => w.category === workspaceFilter);
    const hubPromos = d.promos.filter((p) => p.showOnHub);
    const previewPromos = hubPromos.slice(0, 3);

    return `
      <!-- HERO -->
      <section class="hero" id="top" data-edit-img-drop="hero.image">
        <img class="hero-media" src="${esc(d.hero.image)}" alt="Rivero Workspace Surabaya architectural lounge" />
        <div class="hero-scrim"></div>
        <button type="button" class="hero-img-btn" data-edit-img="hero.image" data-edit-img-label="Ganti Foto Hero">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
          <span>Drop / Ganti Foto Hero</span>
        </button>
        <div class="container hero-content">
          <div class="hero-eyebrow" data-edit="hero.eyebrow">${esc(d.hero.eyebrow)}</div>
          <h1 class="hero-title" data-edit="hero.title">${esc(d.hero.title)}</h1>
          <p class="hero-subtitle" data-edit="hero.subtitle">${esc(d.hero.subtitle)}</p>
          <div class="hero-ctas">
            <button class="btn btn-lg btn-brass" data-nav="#/promo">
              <span data-edit="hero.primaryCta">${esc(d.hero.primaryCta)}</span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>
            </button>
            <button class="btn btn-lg btn-outline-light" data-nav="#workspace">
              <span data-edit="hero.secondaryCta">${esc(d.hero.secondaryCta)}</span>
            </button>
          </div>
          <div class="hero-pillars">
            <a class="hero-pillar-link" href="#workspace" data-nav="#workspace">
              <span class="hero-pillar-num">01</span>
              <span class="hero-pillar-label">Workspace & Offices</span>
            </a>
            <a class="hero-pillar-link" href="#ballroom" data-nav="#ballroom">
              <span class="hero-pillar-num">02</span>
              <span class="hero-pillar-label">Ballroom & Mini</span>
            </a>
            <a class="hero-pillar-link" href="#law-tax" data-nav="#law-tax">
              <span class="hero-pillar-num">03</span>
              <span class="hero-pillar-label">Law & Tax</span>
            </a>
            <a class="hero-pillar-link" href="#ads-creation" data-nav="#ads-creation">
              <span class="hero-pillar-num">04</span>
              <span class="hero-pillar-label">Ads Creation</span>
            </a>
            <a class="hero-pillar-link" href="#/promo" data-nav="#/promo">
              <span class="hero-pillar-num">05</span>
              <span class="hero-pillar-label">Promo Hub (/promo)</span>
            </a>
          </div>
        </div>
      </section>

      <!-- PILLAR 1: WORKSPACE & OFFICES -->
      <section class="section" id="workspace">
        <div class="container">
          <div class="section-header">
            <div>
              <span class="section-kicker" data-edit="sections.workspace.kicker">${esc(d.sections.workspace.kicker)}</span>
              <h2 class="section-title" data-edit="sections.workspace.title">${esc(d.sections.workspace.title)}</h2>
            </div>
            <p class="section-desc" data-edit="sections.workspace.desc">${esc(d.sections.workspace.desc)}</p>
          </div>

          <div class="filter-strip" role="tablist" aria-label="Workspace categories">
            ${['All', 'Coworking', 'Meeting Room', 'Virtual Office', 'Private Office'].map((cat) => `
              <button class="filter-tab ${workspaceFilter === cat ? 'active' : ''}" data-ws-filter="${cat}">${cat}</button>
            `).join('')}
          </div>

          <div class="workspace-grid">
            ${filteredSpaces.map((item) => {
              const idx = d.workspaces.indexOf(item);
              return `
                <article class="space-card">
                  <div class="space-card-media" data-edit-img="workspaces.${idx}.image" data-edit-img-label="Drop / klik foto">
                    <img src="${esc(item.image)}" alt="${esc(item.name)}" loading="lazy" />
                    <span class="space-tag" data-edit="workspaces.${idx}.tag">${esc(item.tag)}</span>
                  </div>
                  <div class="space-card-body">
                    <h3 class="space-card-title" data-edit="workspaces.${idx}.name">${esc(item.name)}</h3>
                    <p class="space-card-desc" data-edit="workspaces.${idx}.desc">${esc(item.desc)}</p>
                    <div class="space-specs">
                      ${(item.specs || []).map((s) => `<span class="spec-chip">${esc(s)}</span>`).join('')}
                    </div>
                    <div class="space-card-footer">
                      <div class="price-block">
                        <span class="price-label">${esc(item.priceLabel || 'Starting from')}</span>
                        <span class="price-value" data-edit="workspaces.${idx}.price">${esc(item.price)}</span>
                      </div>
                      <button class="btn btn-sm btn-primary" data-wa-ws="${idx}">${esc(item.cta || 'Inquire')}</button>
                    </div>
                  </div>
                </article>
              `;
            }).join('')}
          </div>
        </div>
      </section>

      <!-- PILLAR 2: BALLROOM & MINI BALLROOM -->
      <section class="section section-surface" id="ballroom">
        <div class="container">
          <div class="section-header">
            <div>
              <span class="section-kicker" data-edit="sections.ballroom.kicker">${esc(d.sections.ballroom.kicker)}</span>
              <h2 class="section-title" data-edit="sections.ballroom.title">${esc(d.sections.ballroom.title)}</h2>
            </div>
            <p class="section-desc" data-edit="sections.ballroom.desc">${esc(d.sections.ballroom.desc)}</p>
          </div>

          <div class="venue-stack">
            ${d.venues.map((v, i) => `
              <div class="venue-row ${i % 2 === 1 ? 'is-reversed' : ''}">
                <div class="venue-media" data-edit-img="venues.${i}.image" data-edit-img-label="Drop / klik foto venue">
                  <img src="${esc(v.image)}" alt="${esc(v.name)}" loading="lazy" />
                </div>
                <div class="venue-info">
                  <span class="venue-badge" data-edit="venues.${i}.badge">${esc(v.badge)}</span>
                  <h3 class="venue-title" data-edit="venues.${i}.name">${esc(v.name)}</h3>
                  <p class="venue-desc" data-edit="venues.${i}.desc">${esc(v.desc)}</p>
                  <div class="venue-capacity-row">
                    <div class="cap-item"><strong data-edit="venues.${i}.theater">${esc(v.theater)}</strong><span>Theater</span></div>
                    <div class="cap-item"><strong data-edit="venues.${i}.classroom">${esc(v.classroom)}</strong><span>Classroom</span></div>
                    <div class="cap-item"><strong data-edit="venues.${i}.banquet">${esc(v.banquet)}</strong><span>Banquet</span></div>
                  </div>
                  <div class="venue-actions">
                    <span class="price-value" style="margin-right:8px;" data-edit="venues.${i}.price">${esc(v.price)}</span>
                    <button class="btn btn-primary" data-wa-venue="${i}">Check Date & Quote</button>
                    <button class="btn btn-light" data-nav="#/promo/ballroom-surabaya">View Q1 Offer</button>
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      </section>

      <!-- PILLAR 3: LAW & TAX -->
      <section class="section" id="law-tax">
        <div class="container">
          <div class="section-header">
            <div>
              <span class="section-kicker" data-edit="sections.lawTax.kicker">${esc(d.sections.lawTax.kicker)}</span>
              <h2 class="section-title" data-edit="sections.lawTax.title">${esc(d.sections.lawTax.title)}</h2>
            </div>
            <p class="section-desc" data-edit="sections.lawTax.desc">${esc(d.sections.lawTax.desc)}</p>
          </div>

          <div class="law-layout">
            <div>
              <div class="law-feature-img" data-edit-img="sections.lawTax.image" data-edit-img-label="Drop / klik foto Law & Tax">
                <img src="${esc(d.sections.lawTax.image || 'assets/law-tax-suite.jpg')}" alt="Private Law and Tax consultation suite at Rivero Workspace Surabaya" loading="lazy" />
              </div>
              <div class="ethics-note">
                <strong>Compliance · Kode Etik Advokat</strong>
                <span data-edit="brand.legalDisclaimer">${esc(d.brand.legalDisclaimer)}</span>
              </div>
            </div>
            <div class="law-service-list">
              ${d.lawTaxServices.map((s, i) => `
                <div class="law-service-item">
                  <div class="law-num">${esc(s.num)}</div>
                  <div>
                    <h3 class="law-service-title" data-edit="lawTaxServices.${i}.title">${esc(s.title)}</h3>
                    <p class="law-service-desc" data-edit="lawTaxServices.${i}.desc">${esc(s.desc)}</p>
                  </div>
                  <div class="law-service-meta">
                    <span class="law-price" data-edit="lawTaxServices.${i}.price">${esc(s.price)}</span>
                    <button class="btn btn-sm btn-light" data-wa-lt="${i}">Consult</button>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      </section>

      <!-- PILLAR 4: ADS CREATION (DARK BAND) -->
      <section class="section section-dark" id="ads-creation">
        <div class="container">
          <div class="section-header">
            <div>
              <span class="section-kicker" data-edit="sections.adsCreation.kicker">${esc(d.sections.adsCreation.kicker)}</span>
              <h2 class="section-title" data-edit="sections.adsCreation.title">${esc(d.sections.adsCreation.title)}</h2>
            </div>
            <p class="section-desc" data-edit="sections.adsCreation.desc">${esc(d.sections.adsCreation.desc)}</p>
          </div>

          <div class="reel-grid">
            ${d.reels.map((r, i) => `
              <button class="reel-card" data-open-reel="${i}" data-edit-img="reels.${i}.image" data-edit-img-label="Drop / klik poster" aria-label="Preview ${esc(r.title)}">
                <img src="${esc(r.image)}" alt="${esc(r.title)}" loading="lazy" />
                <div class="reel-scrim"></div>
                <span class="reel-play" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20"><polygon points="6 4 20 12 6 20 6 4"/></svg>
                </span>
                <div class="reel-meta">
                  <div class="reel-format">${esc(r.format)}</div>
                  <div class="reel-title">${esc(r.title)}</div>
                  <div class="reel-result">${esc(r.result)}</div>
                </div>
              </button>
            `).join('')}
          </div>

          <div class="retainer-strip">
            <div>
              <h3 data-edit="retainer.title">${esc(d.retainer.title)}</h3>
              <p data-edit="retainer.desc">${esc(d.retainer.desc)}</p>
            </div>
            <div class="retainer-price">
              <span data-edit="retainer.price">${esc(d.retainer.price)}</span>
              <small data-edit="retainer.unit">${esc(d.retainer.unit)}</small>
            </div>
            <button class="btn btn-lg btn-brass" id="wa-retainer-btn" data-edit="retainer.cta">${esc(d.retainer.cta)}</button>
          </div>
        </div>
      </section>

      <!-- PILLAR 5: PROMO HUB & UTM ATTRIBUTION ENGINE -->
      <section class="section" id="promo-preview">
        <div class="container">
          <div class="section-header">
            <div>
              <span class="section-kicker" data-edit="sections.promoHub.kicker">${esc(d.sections.promoHub.kicker)}</span>
              <h2 class="section-title" data-edit="sections.promoHub.title">${esc(d.sections.promoHub.title)}</h2>
            </div>
            <div style="display:flex;gap:10px;flex-wrap:wrap;">
              <button class="btn btn-primary" data-nav="#/promo">Open Full /promo Hub (${hubPromos.length})</button>
            </div>
          </div>

          <div class="promo-grid">
            ${previewPromos.map(renderPromoCard).join('')}
          </div>

          ${renderUtmLab()}
        </div>
      </section>

      ${renderClientsSection()}
    `;
  }

  function renderClientsSection() {
    const d = siteData;
    const sec = d.sections.clients || {};
    const clients = Array.isArray(d.clientLogos) ? d.clientLogos : [];
    const isEdit = window.RiveroCMS && window.RiveroCMS.isEditMode();

    return `
      <section class="section section-surface section-clients" id="clients">
        <div class="container">
          <div class="clients-header">
            <div>
              <span class="section-kicker" data-edit="sections.clients.kicker">${esc(sec.kicker || 'Trusted Partners & Clients')}</span>
              <h2 class="clients-title" data-edit="sections.clients.title">${esc(sec.title || 'Brands & businesses we collaborate with')}</h2>
            </div>
            <p class="clients-desc" data-edit="sections.clients.desc">${esc(sec.desc || 'Selected corporate tenants, event hosts, and commercial partners across Surabaya.')}</p>
          </div>

          <div class="clients-grid">
            ${clients.map((c, i) => {
              const hasImg = Boolean((c.logo || '').trim());
              const inner = hasImg
                ? `<img src="${esc(c.logo)}" alt="${esc(c.name || 'Client logo')}" loading="lazy" />`
                : `<span class="client-wordmark" data-edit="clientLogos.${i}.name">${esc(c.name || `Client ${i + 1}`)}</span>`;
              const deleteBtn = isEdit
                ? `<button type="button" class="client-del-btn" data-del-client-inline="${i}" title="Hapus logo klien" aria-label="Hapus ${esc(c.name)}">×</button>`
                : '';
              if (c.url && !isEdit) {
                return `
                  <a class="client-logo-card" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer" title="${esc(c.name)}">
                    ${inner}
                  </a>
                `;
              }
              return `
                <div class="client-logo-card ${hasImg ? 'has-img' : 'is-placeholder'}" data-edit-img="clientLogos.${i}.logo" data-edit-img-type="logo" data-edit-img-label="Drop logo">
                  ${deleteBtn}
                  ${inner}
                  ${isEdit && hasImg ? `<span class="client-edit-name" data-edit="clientLogos.${i}.name">${esc(c.name || '')}</span>` : ''}
                </div>
              `;
            }).join('')}
          </div>

          <div class="clients-dropzone" id="clients-multi-dropzone" role="button" tabindex="0">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" width="20" height="20"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
            <span><strong>Drag &amp; drop logo klien di sini</strong> (bisa banyak file sekaligus — PNG / SVG / WebP transparan) atau klik untuk pilih file</span>
          </div>
        </div>
      </section>
    `;
  }

  function renderUtmLab() {
    const p = activeUtmLabPreset;
    const base = window.location.origin === 'null' ? `https://${siteData.brand.domain}` : `${window.location.origin}${window.location.pathname}`;
    const testUrl = `${base}#/promo/${p.slug}?utm_source=${p.source}&utm_medium=${p.medium}&utm_campaign=${p.campaign}`;
    const mockUtm = { utm_source: p.source, utm_medium: p.medium, utm_campaign: p.campaign };
    const wa = window.RiveroTracker.buildWhatsAppUrl(
      getPhone('main'),
      `Halo Rivero Workspace Surabaya, saya tertarik dengan promo /promo/${p.slug}.`,
      p.refPrefix,
      mockUtm
    );
    const logs = window.RiveroTracker.getEventLog().slice(0, 4);

    return `
      <div class="utm-lab">
        <div>
          <span class="section-kicker">Interactive Demo · Dual Tracking & Attribution</span>
          <h3 style="font-size:22px;font-weight:700;letter-spacing:-0.02em;margin-bottom:8px;">Test UTM-to-WhatsApp attribution live</h3>
          <p style="font-size:14px;color:var(--text-secondary);line-height:1.6;">Click any sample social ad link below to see how every ad creative carries its UTM source straight into the pre-filled WhatsApp message and logs a deduplicated <code>event_id</code> ready for Meta CAPI & TikTok Events API.</p>
          <div class="utm-preset-row">
            <button class="filter-tab ${p.campaign === 'vo_jan27' ? 'active' : ''}" data-utm-preset="ig_vo">IG Reel · Virtual Office</button>
            <button class="filter-tab ${p.campaign === 'bl_q127' ? 'active' : ''}" data-utm-preset="tt_bl">TikTok Spark · Ballroom</button>
            <button class="filter-tab ${p.campaign === 'ads_feb27' ? 'active' : ''}" data-utm-preset="meta_ad">Meta Ad · Photo/Video Pack</button>
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <button class="btn btn-primary" id="utm-lab-launch">Launch Simulated Ad Visit</button>
            <button class="btn btn-light" id="utm-lab-copy">Copy Ads URL</button>
          </div>
        </div>
        <div class="utm-output-box">
          <div class="utm-code-line"><strong>Campaign URL:</strong><br/>${esc(testUrl)}</div>
          <div class="utm-code-line"><strong>Auto WhatsApp Ref:</strong><br/>${esc(wa.text.replace(/\n+/g, ' '))}</div>
          <div>
            <div style="font-family:var(--font-mono);font-size:11px;color:var(--accent-brass-light);text-transform:uppercase;letter-spacing:0.08em;margin-bottom:6px;">Live Event Stream (shared event_id)</div>
            <div class="event-log-mini" id="utm-lab-events">
              ${logs.length === 0 ? '<div class="event-log-entry"><span>Click any promo or Launch button to inspect events…</span></div>' : logs.map((l) => `
                <div class="event-log-entry">
                  <span class="evt-name">${esc(l.event_name)}</span>
                  <span class="mono">${esc(l.event_id)}</span>
                  <span>${esc(l.utm_source)}</span>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function renderPromoHub() {
    const allHub = siteData.promos.filter((p) => p.showOnHub);
    const list = promoFilter === 'all'
      ? allHub
      : allHub.filter((p) => p.ownerType === promoFilter);

    return `
      <section class="promo-hub-hero">
        <div class="container">
          <div class="breadcrumb">
            <a href="#/" data-nav="#/">Home</a>
            <span>/</span>
            <span>promo</span>
          </div>
          <span class="section-kicker">Rivero Growth Engine · /promo</span>
          <h1 style="font-size:clamp(32px,4.5vw,52px);font-weight:700;letter-spacing:-0.03em;line-height:1.08;margin-bottom:14px;">Social Media Ads & Promo Hub</h1>
          <p style="max-width:58ch;color:var(--text-inverse-muted);font-size:16px;line-height:1.6;">Current offers from Rivero Workspace Surabaya plus sponsored campaigns for our studio clients, ballroom hosts, and office tenants. Every card opens a dedicated, UTM-tracked landing page.</p>
        </div>
      </section>

      <section class="section-tight">
        <div class="container">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-bottom:24px;">
            <div class="filter-strip" style="margin-bottom:0;">
              <button class="filter-tab ${promoFilter === 'all' ? 'active' : ''}" data-promo-filter="all">All Active (${allHub.length})</button>
              <button class="filter-tab ${promoFilter === 'own' ? 'active' : ''}" data-promo-filter="own">Rivero Offers</button>
              <button class="filter-tab ${promoFilter === 'client' ? 'active' : ''}" data-promo-filter="client">Client Spotlights</button>
            </div>
            ${window.RiveroCMS && window.RiveroCMS.isEditMode() ? `<button class="btn btn-sm btn-light" id="hub-add-promo-btn">+ Add / Edit Promos in CMS</button>` : ''}
          </div>

          ${list.length === 0 ? `<div class="empty-state">No promos match this filter. Toggle <em>Show on /promo</em> inside the Admin CMS Promo Builder.</div>` : `
            <div class="promo-grid">${list.map(renderPromoCard).join('')}</div>
          `}

          ${renderUtmLab()}
        </div>
      </section>
    `;
  }

  function renderCampaignPage(slug) {
    const promo = siteData.promos.find((p) => p.slug === slug);
    if (!promo) {
      return `
        <section class="section">
          <div class="container" style="text-align:center;max-width:560px;">
            <span class="section-kicker">404 · /promo/${esc(slug)}</span>
            <h1 style="font-size:32px;font-weight:700;margin-bottom:12px;">Campaign not found</h1>
            <p style="color:var(--text-secondary);margin-bottom:24px;">This promo slug may have expired or been renamed in the Admin Promo Builder.</p>
            <button class="btn btn-primary" data-nav="#/promo">Back to /promo Hub</button>
          </div>
        </section>
      `;
    }

    const utm = window.RiveroTracker.getUtm();
    const refPreview = window.RiveroTracker.buildRefCode(promo.refCode, utm);
    const shareBase = window.location.origin === 'null' ? `https://${siteData.brand.domain}` : `${window.location.origin}${window.location.pathname}`;
    const fullUrl = `${shareBase}#/promo/${promo.slug}?utm_source=ig&utm_medium=paid_social&utm_campaign=${promo.refCode.toLowerCase()}_jan27`;

    return `
      <section class="promo-hub-hero" style="padding:40px 0 36px;">
        <div class="container">
          <div class="breadcrumb">
            <a href="#/" data-nav="#/">Home</a>
            <span>/</span>
            <a href="#/promo" data-nav="#/promo">promo</a>
            <span>/</span>
            <span class="mono" style="color:var(--accent-brass-light);">${esc(promo.slug)}</span>
          </div>
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:12px;">
            <span class="badge ${promo.ownerType === 'client' ? 'badge-client' : 'badge-own'}">${promo.ownerType === 'client' ? 'Sponsored Client Campaign' : 'Rivero Official Campaign'}</span>
            <span class="mono" style="font-size:12px;color:var(--text-inverse-muted);">${esc(promo.pillar)}</span>
          </div>
          <h1 style="font-size:clamp(28px,4vw,46px);font-weight:700;letter-spacing:-0.03em;line-height:1.1;max-width:22ch;margin-bottom:12px;">${esc(promo.title)}</h1>
          <p style="font-size:16px;color:var(--text-inverse-muted);max-width:58ch;">${esc(promo.subtitle)}</p>
        </div>
      </section>

      <section class="container">
        <div class="campaign-layout">
          <div>
            <div class="campaign-media" data-edit-img="promos.${siteData.promos.indexOf(promo)}.image" data-edit-img-label="Drop / klik foto promo">
              <img src="${esc(promo.image)}" alt="${esc(promo.title)}" />
            </div>
            <h2 style="font-size:22px;font-weight:700;letter-spacing:-0.02em;margin-bottom:6px;">What's Included</h2>
            <p style="font-size:14px;color:var(--text-muted);margin-bottom:14px;">Presented by ${esc(promo.clientName || siteData.brand.fullName)}</p>
            <ul class="campaign-benefits">
              ${(promo.benefits || []).map((b) => `<li>${esc(b)}</li>`).join('')}
            </ul>

            ${promo.isLegalSensitive ? `
              <div class="ethics-note" style="margin-top:26px;">
                <strong>Kode Etik Advokat Notice</strong>
                ${esc(siteData.brand.legalDisclaimer)}
              </div>
            ` : ''}

            <div class="cms-card" style="margin-top:28px;">
              <div class="cms-card-head"><strong>Shareable Paid Ads URL</strong></div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <input readonly value="${esc(fullUrl)}" class="mono" style="flex:1;min-width:200px;padding:9px 12px;border-radius:8px;border:1px solid var(--border-hairline);background:var(--bg-canvas);font-size:12px;" />
                <button class="btn btn-sm btn-light" data-copy-campaign-url="${esc(fullUrl)}">Copy Link</button>
              </div>
            </div>
          </div>

          <aside class="campaign-lead-card">
            <div class="countdown-box">
              <span>Offer Window</span>
              <span class="mono" data-countdown="${esc(promo.expiry)}">${formatCountdown(promo.expiry)}</span>
            </div>
            <div>
              <div class="price-label">Campaign Rate</div>
              <div style="display:flex;align-items:baseline;gap:10px;margin-top:2px;">
                <span style="font-size:28px;font-weight:700;color:var(--bg-forest);letter-spacing:-0.025em;">${esc(promo.price)}</span>
                ${promo.originalPrice ? `<span style="font-size:15px;color:var(--text-muted);text-decoration:line-through;">${esc(promo.originalPrice)}</span>` : ''}
              </div>
            </div>

            <form id="campaign-lead-form" style="display:flex;flex-direction:column;gap:12px;" data-promo-id="${esc(promo.id)}">
              <div class="field">
                <label for="lead-name">Full Name / Company</label>
                <input id="lead-name" required placeholder="e.g., Budi Santoso — PT Maju Jaya" />
              </div>
              <div class="field">
                <label for="lead-phone">WhatsApp Number</label>
                <input id="lead-phone" required placeholder="0812xxxxxxxx" />
              </div>
              <div class="field">
                <label for="lead-note">Notes / Preferred Date (optional)</label>
                <textarea id="lead-note" rows="2" placeholder="Tell us your target date or brief…"></textarea>
              </div>
              <button type="submit" class="btn btn-lg btn-primary" style="width:100%;">${esc(promo.ctaLabel || 'Submit & Continue to WhatsApp')}</button>
            </form>

            <button class="btn btn-light" style="width:100%;" id="campaign-direct-wa" data-promo-id="${esc(promo.id)}">Chat WhatsApp Directly</button>

            <div class="field-hint" style="text-align:center;">
              Attribution tag attached automatically: <code class="mono">[Ref: ${esc(refPreview)}]</code>
            </div>
          </aside>
        </div>
      </section>
    `;
  }

  function openReelModal(index) {
    const reel = siteData.reels[index];
    if (!reel) return;
    const modal = document.getElementById('reel-modal');
    const body = document.getElementById('reel-modal-body');
    const mediaHtml = reel.videoUrl
      ? `<video src="${esc(reel.videoUrl)}" poster="${esc(reel.image)}" controls autoplay playsinline style="width:100%;aspect-ratio:9/16;max-height:58vh;background:#000;object-fit:cover;"></video>`
      : `<div style="position:relative;"><img src="${esc(reel.image)}" alt="${esc(reel.title)}" style="width:100%;aspect-ratio:3/4;max-height:56vh;object-fit:cover;" /><div style="position:absolute;bottom:12px;left:12px;right:12px;background:rgba(16,20,17,0.82);padding:8px 12px;border-radius:8px;font-size:12px;color:var(--accent-brass-light);">Poster preview — add your compressed Cloudflare R2 MP4 URL in Edit Site → Pillars to play live video.</div></div>`;

    body.innerHTML = `
      ${mediaHtml}
      <div style="padding:22px;">
        <div class="reel-format">${esc(reel.format)}</div>
        <h3 style="font-size:20px;font-weight:700;margin-bottom:8px;">${esc(reel.title)}</h3>
        <p style="font-size:13.5px;color:var(--text-inverse-muted);line-height:1.6;margin-bottom:18px;">${esc(reel.summary)}</p>
        <div style="display:flex;gap:10px;flex-wrap:wrap;">
          <button class="btn btn-brass" id="reel-modal-wa">Order Similar Ad Video</button>
          <button class="btn btn-outline-light" id="reel-modal-promo">See Ads Pack Promo</button>
        </div>
      </div>
    `;
    modal.classList.add('open');
    window.RiveroTracker.track('ViewContent', {
      content_name: reel.title,
      content_category: 'Ads Creation Reel'
    });
    document.getElementById('reel-modal-wa').addEventListener('click', () => {
      openTrackedWa('studio', `Halo Rivero Ads Studio, saya tertarik produksi video seperti "${reel.title}".`, 'AD', reel.title, 'Ads Creation');
    });
    document.getElementById('reel-modal-promo').addEventListener('click', () => {
      modal.classList.remove('open');
      navigate('#/promo/jasa-foto-video-iklan');
    });
  }

  function bindViewEvents() {
    const app = document.getElementById('app');

    app.querySelectorAll('[data-nav]').forEach((el) => {
      el.addEventListener('click', (e) => {
        if (window.RiveroCMS.isEditMode() && e.target.closest('[data-edit]')) return;
        e.preventDefault();
        navigate(el.getAttribute('data-nav'));
      });
    });

    app.querySelectorAll('[data-ws-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        workspaceFilter = btn.getAttribute('data-ws-filter');
        render();
      });
    });

    app.querySelectorAll('[data-promo-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        promoFilter = btn.getAttribute('data-promo-filter');
        render();
      });
    });

    app.querySelectorAll('[data-wa-ws]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const w = siteData.workspaces[Number(btn.getAttribute('data-wa-ws'))];
        openTrackedWa('main', `Halo Rivero Workspace Surabaya, saya ingin tanya ketersediaan ${w.name} (${w.price}).`, w.refPrefix, w.name, 'Workspace');
      });
    });

    app.querySelectorAll('[data-wa-venue]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const v = siteData.venues[Number(btn.getAttribute('data-wa-venue'))];
        openTrackedWa('ballroom', `Halo Rivero Ballroom Surabaya, saya ingin cek jadwal & penawaran ${v.name}.`, v.refPrefix, v.name, 'Ballroom');
      });
    });

    app.querySelectorAll('[data-wa-lt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const s = siteData.lawTaxServices[Number(btn.getAttribute('data-wa-lt'))];
        openTrackedWa('legal', `Halo tim Law & Tax Rivero Workspace Surabaya, saya ingin menjadwalkan konsultasi terkait ${s.title}.`, s.refPrefix, s.title, 'Law & Tax');
      });
    });

    const retainerBtn = document.getElementById('wa-retainer-btn');
    if (retainerBtn) retainerBtn.addEventListener('click', () => {
      openTrackedWa('studio', 'Halo Rivero Workspace Surabaya, saya tertarik paket bulanan Ads Creation + /promo Page + Paid Ads Management.', siteData.retainer.refPrefix, 'Monthly Retainer', 'Social Ads Retainer');
    });

    app.querySelectorAll('[data-open-reel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (window.RiveroCMS.isEditMode()) return;
        openReelModal(Number(btn.getAttribute('data-open-reel')));
      });
    });

    app.querySelectorAll('[data-open-campaign]').forEach((btn) => {
      btn.addEventListener('click', () => navigate(`#/promo/${btn.getAttribute('data-open-campaign')}`));
    });

    app.querySelectorAll('[data-wa-promo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = siteData.promos.find((x) => x.id === btn.getAttribute('data-wa-promo'));
        if (!p) return;
        openTrackedWa(p.phoneKey, `Halo Rivero Workspace Surabaya, saya tertarik dengan promo "${p.title}".`, p.refCode, p.title, p.pillar);
      });
    });

    app.querySelectorAll('[data-utm-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-utm-preset');
        if (key === 'ig_vo') activeUtmLabPreset = { source: 'ig', medium: 'paid_social', campaign: 'vo_jan27', slug: 'virtual-office', refPrefix: 'VO' };
        else if (key === 'tt_bl') activeUtmLabPreset = { source: 'tiktok', medium: 'spark_ad', campaign: 'bl_q127', slug: 'ballroom-surabaya', refPrefix: 'BL' };
        else activeUtmLabPreset = { source: 'fb', medium: 'carousel', campaign: 'ads_feb27', slug: 'jasa-foto-video-iklan', refPrefix: 'AD' };
        render();
      });
    });

    const labLaunch = document.getElementById('utm-lab-launch');
    if (labLaunch) labLaunch.addEventListener('click', () => {
      const p = activeUtmLabPreset;
      window.RiveroTracker.captureUtm({ utm_source: p.source, utm_medium: p.medium, utm_campaign: p.campaign });
      renderUtmBanner();
      navigate(`#/promo/${p.slug}?utm_source=${p.source}&utm_medium=${p.medium}&utm_campaign=${p.campaign}`);
      toast(`Simulated ${p.source.toUpperCase()} ad visit captured!`);
    });

    const labCopy = document.getElementById('utm-lab-copy');
    if (labCopy) labCopy.addEventListener('click', () => {
      const p = activeUtmLabPreset;
      const base = window.location.origin === 'null' ? `https://${siteData.brand.domain}` : `${window.location.origin}${window.location.pathname}`;
      const url = `${base}#/promo/${p.slug}?utm_source=${p.source}&utm_medium=${p.medium}&utm_campaign=${p.campaign}`;
      navigator.clipboard.writeText(url).then(() => toast('Ads campaign URL copied!')).catch(() => toast('Copy blocked — select URL manually.'));
    });

    app.querySelectorAll('[data-copy-campaign-url]').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigator.clipboard.writeText(btn.getAttribute('data-copy-campaign-url')).then(() => toast('Campaign link copied!'));
      });
    });

    const hubCmsBtn = document.getElementById('hub-add-promo-btn');
    if (hubCmsBtn) hubCmsBtn.addEventListener('click', () => {
      if (window.RiveroCMS.isEditMode()) window.RiveroCMS.openDrawer('promos');
    });

    app.querySelectorAll('[data-del-client-inline]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const idx = Number(btn.getAttribute('data-del-client-inline'));
        siteData.clientLogos.splice(idx, 1);
        saveDraft();
        render();
        toast('Logo klien dihapus dari daftar.');
      });
    });

    const leadForm = document.getElementById('campaign-lead-form');
    if (leadForm) leadForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const promo = siteData.promos.find((x) => x.id === leadForm.getAttribute('data-promo-id'));
      if (!promo) return;
      const name = document.getElementById('lead-name').value.trim();
      const phone = document.getElementById('lead-phone').value.trim();
      const note = document.getElementById('lead-note').value.trim();
      const ref = window.RiveroTracker.buildRefCode(promo.refCode);

      await window.RiveroTracker.saveLead({
        name,
        phone,
        note,
        campaign: promo.title,
        slug: promo.slug,
        pillar: promo.pillar,
        ref_code: ref
      });

      const msg = `Halo Rivero Workspace Surabaya,\nNama: ${name}\nWA: ${phone}\nPromo: ${promo.title}${note ? `\nCatatan: ${note}` : ''}`;
      const { url } = window.RiveroTracker.buildWhatsAppUrl(getPhone(promo.phoneKey), msg, promo.refCode);
      toast(`Lead recorded & opening WhatsApp [Ref: ${ref}]`);
      window.open(url, '_blank', 'noopener,noreferrer');
      leadForm.reset();
    });

    const directWa = document.getElementById('campaign-direct-wa');
    if (directWa) directWa.addEventListener('click', () => {
      const p = siteData.promos.find((x) => x.id === directWa.getAttribute('data-promo-id'));
      if (!p) return;
      openTrackedWa(p.phoneKey, `Halo Rivero Workspace Surabaya, saya tertarik dengan "${p.title}".`, p.refCode, p.title, p.pillar);
    });
  }

  function render() {
    updateChrome();
    const route = parseRoute();
    const app = document.getElementById('app');

    if (route.view === 'promo-hub') {
      app.innerHTML = renderPromoHub();
      window.RiveroTracker.track('ViewContent', { content_name: 'Promo Hub', content_category: 'Promo Hub' });
    } else if (route.view === 'campaign') {
      app.innerHTML = renderCampaignPage(route.slug);
      const promo = siteData.promos.find((p) => p.slug === route.slug);
      if (promo) {
        window.RiveroTracker.track('ViewContent', { content_name: promo.title, content_category: promo.pillar });
      }
    } else {
      app.innerHTML = renderHome();
    }

    bindViewEvents();
    startCountdowns();
    window.RiveroCMS.enableInlineEditing();
  }

  async function init() {
    await loadData();
    window.RiveroTracker.bootPixels(siteData.tracking);
    window.RiveroTracker.captureUtm();
    renderUtmBanner();

    window.RiveroCMS.init({
      getData: () => siteData,
      setData: (d) => { siteData = d; },
      saveDraft,
      resetDefaults,
      render,
      toast,
      navigate
    });

    document.querySelectorAll('[data-global-nav]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        navigate(el.getAttribute('data-global-nav'));
      });
    });

    document.getElementById('header-wa-btn').addEventListener('click', () => {
      openTrackedWa('main', 'Halo Rivero Workspace Surabaya, saya ingin konsultasi layanan.', 'HDR', 'Header WhatsApp', 'General');
    });

    document.getElementById('mobile-menu-btn').addEventListener('click', () => {
      document.getElementById('mobile-nav-drawer').classList.toggle('open');
    });

    document.getElementById('reel-modal-close').addEventListener('click', () => {
      document.getElementById('reel-modal').classList.remove('open');
      document.getElementById('reel-modal-body').innerHTML = '';
    });
    document.getElementById('reel-modal').addEventListener('click', (e) => {
      if (e.target.id === 'reel-modal') {
        e.currentTarget.classList.remove('open');
        document.getElementById('reel-modal-body').innerHTML = '';
      }
    });

    window.addEventListener('hashchange', () => {
      if (window.location.hash === '#/admin=A') {
        window.RiveroCMS.checkAdminHash();
        return;
      }
      window.RiveroTracker.captureUtm();
      renderUtmBanner();
      render();
    });

    window.addEventListener('rivero:event-logged', () => {
      const box = document.getElementById('utm-lab-events');
      if (!box) return;
      const logs = window.RiveroTracker.getEventLog().slice(0, 4);
      box.innerHTML = logs.map((l) => `
        <div class="event-log-entry">
          <span class="evt-name">${esc(l.event_name)}</span>
          <span class="mono">${esc(l.event_id)}</span>
          <span>${esc(l.utm_source)}</span>
        </div>
      `).join('');
    });

    render();
    window.RiveroCMS.checkAdminHash();
  }

  document.addEventListener('DOMContentLoaded', init);
})();
