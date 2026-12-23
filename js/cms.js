/* ==========================================================================
   Rivero Workspace Surabaya — Direct Inline Website Editor & GitHub CMS
   - Click any text on the page to edit inline (contenteditable)
   - Side-drawer Admin CMS: Brand, Pillars, Promo Builder, Tracking, GitHub
   - Auto-saves draft to localStorage
   - Export/Import data/site-data.json OR commit directly to GitHub via API
     (PAT stored strictly in sessionStorage, never written into source files)
   ========================================================================== */

(function () {
  const GH_CFG_KEY = 'rivero_gh_cfg_v2';
  const GH_PAT_KEY = 'rivero_gh_pat_session';

  let activeTab = 'promos';
  let drawerOpen = false;
  let editMode = false;
  let ctx = null; // { getData, setData, saveDraft, resetDefaults, render, toast, navigate }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function setByPath(obj, path, value) {
    const keys = path.split('.');
    let cur = obj;
    for (let i = 0; i < keys.length - 1; i++) {
      const k = keys[i];
      if (!(k in cur)) return;
      cur = cur[k];
    }
    cur[keys[keys.length - 1]] = value;
  }

  function getByPath(obj, path) {
    return path.split('.').reduce((acc, k) => (acc != null ? acc[k] : undefined), obj);
  }

  function slugify(text) {
    return String(text || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || `promo-${Date.now().toString(36)}`;
  }

  function compressImageToDataUrl(file, maxW = 900, quality = 0.78) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read image file'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid image format'));
        img.onload = () => {
          const scale = img.width > maxW ? maxW / img.width : 1;
          const w = Math.round(img.width * scale);
          const h = Math.round(img.height * scale);
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function enableInlineEditing() {
    document.querySelectorAll('[data-edit]').forEach((el) => {
      el.setAttribute('contenteditable', editMode ? 'true' : 'false');
      el.setAttribute('spellcheck', editMode ? 'true' : 'false');
    });
  }

  function onInlineClick(e) {
    if (!editMode) return;
    const editable = e.target.closest('[data-edit]');
    if (!editable) return;
    if (editable.closest('a') || editable.closest('button')) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  function onInlineBlur(e) {
    if (!editMode) return;
    const el = e.target.closest('[data-edit]');
    if (!el) return;
    const path = el.getAttribute('data-edit');
    if (!path) return;
    const data = ctx.getData();
    const newVal = el.innerText.replace(/\n+/g, ' ').trim();
    const oldVal = String(getByPath(data, path) || '');
    if (newVal !== oldVal) {
      setByPath(data, path, newVal);
      ctx.saveDraft();
      updateDockStatus('Saved locally');
      ctx.toast('Inline edit saved to draft');
    }
  }

  function updateDockStatus(msg) {
    const el = document.getElementById('editor-dock-status');
    if (el) el.textContent = msg;
  }

  function setEditMode(flag) {
    editMode = !!flag;
    document.body.classList.toggle('edit-mode', editMode);
    const btn = document.getElementById('header-edit-btn');
    if (btn) {
      btn.classList.toggle('is-active', editMode);
      btn.innerHTML = editMode
        ? `${iconEdit()} <span>Editing On</span>`
        : `${iconEdit()} <span>Edit Site</span>`;
    }
    enableInlineEditing();
    if (!editMode) closeDrawer();
  }

  function iconEdit() {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`;
  }

  function openPinPrompt() {
    if (editMode) {
      openDrawer(activeTab);
      return;
    }
    const modal = document.getElementById('pin-modal');
    const input = document.getElementById('pin-input');
    const err = document.getElementById('pin-error');
    if (err) err.textContent = '';
    if (input) input.value = '';
    modal.classList.add('open');
    setTimeout(() => input && input.focus(), 60);
  }

  function closePinPrompt() {
    document.getElementById('pin-modal').classList.remove('open');
  }

  function submitPin(e) {
    e.preventDefault();
    const expected = String(ctx.getData().brand.ownerPin || '2027').trim();
    const typed = document.getElementById('pin-input').value.trim();
    if (!expected || typed === expected) {
      closePinPrompt();
      setEditMode(true);
      ctx.toast('Edit Mode enabled — click any text on the page or open CMS Panel.');
    } else {
      document.getElementById('pin-error').textContent = 'Incorrect PIN. Default demo PIN is 2027.';
    }
  }

  function unlockDemoEditor() {
    closePinPrompt();
    setEditMode(true);
    ctx.toast('Demo Editor active — changes save locally until exported to GitHub.');
  }

  function openDrawer(tab) {
    if (tab) activeTab = tab;
    drawerOpen = true;
    document.getElementById('cms-backdrop').classList.add('open');
    document.getElementById('cms-drawer').classList.add('open');
    renderDrawer();
  }

  function closeDrawer() {
    drawerOpen = false;
    document.getElementById('cms-backdrop').classList.remove('open');
    document.getElementById('cms-drawer').classList.remove('open');
  }

  function downloadJson() {
    const blob = new Blob([JSON.stringify(ctx.getData(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'site-data.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    ctx.toast('Downloaded site-data.json — commit to data/site-data.json in GitHub!');
  }

  function copyJson() {
    const raw = JSON.stringify(ctx.getData(), null, 2);
    navigator.clipboard.writeText(raw)
      .then(() => ctx.toast('Copied site-data.json to clipboard'))
      .catch(() => ctx.toast('Copy failed — use Export JSON button instead'));
  }

  function utf8ToBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function renderBrandTab(data) {
    const b = data.brand;
    return `
      <div class="notice-box">
        <strong>Ownership Lockdown Reminder:</strong> Keep only phone numbers whose SIM cards are physically in your hand, and point Google Maps strictly to your verified <em>Rivero Workspace Surabaya</em> profile.
      </div>
      <div class="cms-card">
        <div class="cms-card-head"><strong>Brand Identity</strong></div>
        <div class="field-row">
          <div class="field">
            <label>Brand Name</label>
            <input data-bind="brand.name" value="${esc(b.name)}" />
          </div>
          <div class="field">
            <label>City</label>
            <input data-bind="brand.city" value="${esc(b.city)}" />
          </div>
        </div>
        <div class="field">
          <label>Domain</label>
          <input data-bind="brand.domain" value="${esc(b.domain)}" />
        </div>
        <div class="field">
          <label>Verified Street Address</label>
          <textarea data-bind="brand.address">${esc(b.address)}</textarea>
        </div>
        <div class="field">
          <label>Operating Hours</label>
          <input data-bind="brand.hours" value="${esc(b.hours)}" />
        </div>
      </div>

      <div class="cms-card">
        <div class="cms-card-head"><strong>Verified WhatsApp & Phones (digits only for WA link)</strong></div>
        <div class="field-row">
          <div class="field">
            <label>Main / Workspace WA</label>
            <input data-bind="brand.phones.main" value="${esc(b.phones.main)}" placeholder="628212323620" />
          </div>
          <div class="field">
            <label>Main Display Label</label>
            <input data-bind="brand.phones.mainDisplay" value="${esc(b.phones.mainDisplay)}" />
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label>Ballroom WA</label>
            <input data-bind="brand.phones.ballroom" value="${esc(b.phones.ballroom)}" />
          </div>
          <div class="field">
            <label>Ballroom Display Label</label>
            <input data-bind="brand.phones.ballroomDisplay" value="${esc(b.phones.ballroomDisplay)}" />
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label>Law & Tax WA</label>
            <input data-bind="brand.phones.legal" value="${esc(b.phones.legal)}" />
          </div>
          <div class="field">
            <label>Ads Studio WA</label>
            <input data-bind="brand.phones.studio" value="${esc(b.phones.studio)}" />
          </div>
        </div>
      </div>

      <div class="cms-card">
        <div class="cms-card-head"><strong>Clean Google Maps & Socials</strong></div>
        <div class="field">
          <label>Google Business Profile URL</label>
          <input data-bind="brand.googleMapsUrl" value="${esc(b.googleMapsUrl)}" />
        </div>
        <div class="field-row">
          <div class="field">
            <label>Email</label>
            <input data-bind="brand.email" value="${esc(b.email)}" />
          </div>
          <div class="field">
            <label>Owner Editor PIN</label>
            <input data-bind="brand.ownerPin" value="${esc(b.ownerPin)}" />
            <span class="field-hint">Lightweight gate for static prototype. Use Supabase Auth in production.</span>
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label>Instagram URL</label>
            <input data-bind="brand.instagram" value="${esc(b.instagram)}" />
          </div>
          <div class="field">
            <label>TikTok URL</label>
            <input data-bind="brand.tiktok" value="${esc(b.tiktok)}" />
          </div>
        </div>
      </div>

      <div class="cms-card">
        <div class="cms-card-head"><strong>Kode Etik Advokat / Legal Disclaimer</strong></div>
        <div class="field">
          <textarea data-bind="brand.legalDisclaimer" rows="4">${esc(b.legalDisclaimer)}</textarea>
        </div>
      </div>
    `;
  }

  function renderPillarsTab(data) {
    const wsCards = data.workspaces.map((item, i) => `
      <div class="cms-card">
        <div class="cms-card-head">
          <strong>Workspace ${i + 1}: ${esc(item.name)}</strong>
          <button class="btn btn-sm btn-danger" data-del-ws="${i}">Delete</button>
        </div>
        <div class="field-row">
          <div class="field">
            <label>Name</label>
            <input data-bind="workspaces.${i}.name" value="${esc(item.name)}" />
          </div>
          <div class="field">
            <label>Category</label>
            <select data-bind="workspaces.${i}.category">
              ${['Coworking', 'Meeting Room', 'Virtual Office', 'Private Office'].map(c =>
                `<option value="${c}" ${item.category === c ? 'selected' : ''}>${c}</option>`
              ).join('')}
            </select>
          </div>
        </div>
        <div class="field-row">
          <div class="field">
            <label>Price</label>
            <input data-bind="workspaces.${i}.price" value="${esc(item.price)}" />
          </div>
          <div class="field">
            <label>Badge Tag</label>
            <input data-bind="workspaces.${i}.tag" value="${esc(item.tag)}" />
          </div>
        </div>
        <div class="field">
          <label>Description</label>
          <textarea data-bind="workspaces.${i}.desc">${esc(item.desc)}</textarea>
        </div>
        <div class="field">
          <label>Image Path / R2 URL</label>
          <input data-bind="workspaces.${i}.image" value="${esc(item.image)}" />
        </div>
      </div>
    `).join('');

    const venueCards = data.venues.map((v, i) => `
      <div class="cms-card">
        <div class="cms-card-head"><strong>Venue: ${esc(v.name)}</strong></div>
        <div class="field-row">
          <div class="field"><label>Name</label><input data-bind="venues.${i}.name" value="${esc(v.name)}" /></div>
          <div class="field"><label>Starting Price</label><input data-bind="venues.${i}.price" value="${esc(v.price)}" /></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Theater</label><input data-bind="venues.${i}.theater" value="${esc(v.theater)}" /></div>
          <div class="field"><label>Banquet</label><input data-bind="venues.${i}.banquet" value="${esc(v.banquet)}" /></div>
        </div>
        <div class="field"><label>Description</label><textarea data-bind="venues.${i}.desc">${esc(v.desc)}</textarea></div>
      </div>
    `).join('');

    const ltCards = data.lawTaxServices.map((s, i) => `
      <div class="cms-card">
        <div class="cms-card-head">
          <strong>Law & Tax: ${esc(s.title)}</strong>
          <button class="btn btn-sm btn-danger" data-del-lt="${i}">Delete</button>
        </div>
        <div class="field-row">
          <div class="field"><label>Service Title</label><input data-bind="lawTaxServices.${i}.title" value="${esc(s.title)}" /></div>
          <div class="field"><label>Price / Mode</label><input data-bind="lawTaxServices.${i}.price" value="${esc(s.price)}" /></div>
        </div>
        <div class="field"><label>Description</label><textarea data-bind="lawTaxServices.${i}.desc">${esc(s.desc)}</textarea></div>
      </div>
    `).join('');

    const reelCards = data.reels.map((r, i) => `
      <div class="cms-card">
        <div class="cms-card-head"><strong>Reel ${i + 1}: ${esc(r.title)}</strong></div>
        <div class="field-row">
          <div class="field"><label>Title</label><input data-bind="reels.${i}.title" value="${esc(r.title)}" /></div>
          <div class="field"><label>Format</label><input data-bind="reels.${i}.format" value="${esc(r.format)}" /></div>
        </div>
        <div class="field"><label>Poster Image / R2 URL</label><input data-bind="reels.${i}.image" value="${esc(r.image)}" /></div>
        <div class="field"><label>MP4 / WebM Video URL (optional Cloudflare R2)</label><input data-bind="reels.${i}.videoUrl" value="${esc(r.videoUrl || '')}" placeholder="https://cdn.riveroworkspace.com/reels/sample.mp4" /></div>
      </div>
    `).join('');

    return `
      <div class="cms-card-head">
        <strong>Workspace & Office Plans</strong>
        <button class="btn btn-sm btn-primary" id="cms-add-ws">+ Add Space</button>
      </div>
      ${wsCards}
      <div class="divider-line"></div>
      <strong>Ballroom & Mini Ballroom</strong>
      ${venueCards}
      <div class="divider-line"></div>
      <div class="cms-card-head">
        <strong>Law & Tax Services</strong>
        <button class="btn btn-sm btn-primary" id="cms-add-lt">+ Add Service</button>
      </div>
      ${ltCards}
      <div class="divider-line"></div>
      <strong>Ads Creation Portfolio Reels (#4)</strong>
      ${reelCards}
    `;
  }

  function renderPromosTab(data) {
    const origin = window.location.origin === 'null' ? `https://${data.brand.domain}` : window.location.origin + window.location.pathname;
    const cards = data.promos.map((p, i) => {
      const shareUrl = `${origin}#/promo/${p.slug}?utm_source=ig&utm_medium=paid_social&utm_campaign=${slugify(p.refCode)}_jan27`;
      return `
        <div class="cms-card">
          <div class="cms-card-head">
            <strong>${p.ownerType === 'client' ? 'Client Promo' : 'Own Promo'}: ${esc(p.slug)}</strong>
            <div style="display:flex;gap:6px;">
              <button class="btn btn-sm btn-light" data-preview-promo="${esc(p.slug)}">Open</button>
              <button class="btn btn-sm btn-danger" data-del-promo="${i}">Delete</button>
            </div>
          </div>
          <label class="cms-toggle">
            <input type="checkbox" data-bind-bool="promos.${i}.showOnHub" ${p.showOnHub ? 'checked' : ''} />
            Show on public <code>/promo</code> Hub
          </label>
          <div class="field">
            <label>Headline</label>
            <input data-bind="promos.${i}.title" value="${esc(p.title)}" />
          </div>
          <div class="field">
            <label>Subtitle / Offer Summary</label>
            <textarea data-bind="promos.${i}.subtitle">${esc(p.subtitle)}</textarea>
          </div>
          <div class="field-row">
            <div class="field">
              <label>URL Slug (<code>/promo/&lt;slug&gt;</code>)</label>
              <input data-bind="promos.${i}.slug" value="${esc(p.slug)}" />
            </div>
            <div class="field">
              <label>Type</label>
              <select data-bind="promos.${i}.ownerType">
                <option value="own" ${p.ownerType === 'own' ? 'selected' : ''}>Rivero Own Promo</option>
                <option value="client" ${p.ownerType === 'client' ? 'selected' : ''}>Sponsored Client Promo</option>
              </select>
            </div>
          </div>
          <div class="field-row">
            <div class="field"><label>Offer Price</label><input data-bind="promos.${i}.price" value="${esc(p.price)}" /></div>
            <div class="field"><label>Original Price (optional)</label><input data-bind="promos.${i}.originalPrice" value="${esc(p.originalPrice)}" /></div>
          </div>
          <div class="field-row">
            <div class="field"><label>WA Ref Prefix</label><input data-bind="promos.${i}.refCode" value="${esc(p.refCode)}" placeholder="VO" /></div>
            <div class="field"><label>Expiry Date (ISO)</label><input data-bind="promos.${i}.expiry" value="${esc(p.expiry)}" placeholder="2027-02-28T23:59:59+07:00" /></div>
          </div>
          <div class="field-row">
            <div class="field">
              <label>WhatsApp Line</label>
              <select data-bind="promos.${i}.phoneKey">
                <option value="main" ${p.phoneKey === 'main' ? 'selected' : ''}>Main / Workspace</option>
                <option value="ballroom" ${p.phoneKey === 'ballroom' ? 'selected' : ''}>Ballroom</option>
                <option value="legal" ${p.phoneKey === 'legal' ? 'selected' : ''}>Law & Tax</option>
                <option value="studio" ${p.phoneKey === 'studio' ? 'selected' : ''}>Ads Studio</option>
              </select>
            </div>
            <div class="field"><label>Pillar Label</label><input data-bind="promos.${i}.pillar" value="${esc(p.pillar)}" /></div>
          </div>
          <div class="field">
            <label>Photo / Poster URL (Cloudflare R2 or local upload preview)</label>
            <input data-bind="promos.${i}.image" value="${esc(p.image)}" />
            <input type="file" accept="image/*" data-upload-promo="${i}" style="font-size:12px;border:none;padding:4px 0;" />
            <img class="preview-thumb" src="${esc(p.image)}" alt="Promo preview" />
          </div>
          <div class="field">
            <label>Ready-to-Run Meta/TikTok Ads URL</label>
            <div style="display:flex;gap:6px;">
              <input readonly value="${esc(shareUrl)}" class="mono" style="font-size:11.5px;background:var(--bg-canvas);" />
              <button class="btn btn-sm btn-light" data-copy-url="${esc(shareUrl)}">Copy</button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    return `
      <div class="cms-card-head">
        <strong>Promo Builder (<code>/promo</code> Hub)</strong>
        <button class="btn btn-sm btn-primary" id="cms-add-promo">+ New Campaign</button>
      </div>
      <div class="notice-box">
        Create promos for your own 5 pillars or for paying Studio/Tenant clients. Upload a compressed preview here, or paste your Cloudflare R2 public URL for production speed.
      </div>
      ${cards}
    `;
  }

  function renderTrackingTab(data) {
    const t = data.tracking;
    const logs = window.RiveroTracker.getEventLog();
    const leads = window.RiveroTracker.getSavedLeads();
    return `
      <div class="notice-box">
        <strong>Security Rule:</strong> Enter ONLY public Pixel/Measurement IDs here. Keep <code>META_CAPI_TOKEN</code>, <code>TIKTOK_EVENTS_TOKEN</code>, and <code>SUPABASE_SERVICE_ROLE_KEY</code> strictly in Cloudflare Workers environment variables.
      </div>
      <div class="cms-card">
        <div class="cms-card-head"><strong>Public Tracking IDs</strong></div>
        <div class="field"><label>Google Analytics 4 Measurement ID</label><input data-bind="tracking.ga4MeasurementId" value="${esc(t.ga4MeasurementId)}" placeholder="G-XXXXXXXXXX" /></div>
        <div class="field"><label>Meta Pixel ID (Browser)</label><input data-bind="tracking.metaPixelId" value="${esc(t.metaPixelId)}" placeholder="123456789012345" /></div>
        <div class="field"><label>TikTok Pixel ID (Browser)</label><input data-bind="tracking.tiktokPixelId" value="${esc(t.tiktokPixelId)}" placeholder="CXXXXXXXXXXXX" /></div>
        <div class="field-row">
          <div class="field"><label>Server CAPI Relay</label><input data-bind="tracking.capiEndpoint" value="${esc(t.capiEndpoint)}" /></div>
          <div class="field"><label>Supabase Lead API</label><input data-bind="tracking.leadEndpoint" value="${esc(t.leadEndpoint)}" /></div>
        </div>
      </div>

      <div class="cms-card">
        <div class="cms-card-head">
          <strong>Captured Events (${logs.length})</strong>
          <button class="btn btn-sm btn-ghost" id="cms-clear-logs">Clear</button>
        </div>
        ${logs.length === 0 ? '<div class="field-hint">No events fired yet. Click any promo or WhatsApp button to test.</div>' : logs.slice(0, 10).map(l => `
          <div style="font-family:var(--font-mono);font-size:11px;padding:8px;background:var(--bg-canvas);border-radius:6px;border:1px solid var(--border-hairline);">
            <strong>${esc(l.event_name)}</strong> · ${esc(l.event_id)}<br/>
            src=${esc(l.utm_source)} · camp=${esc(l.utm_campaign)} · ref=${esc(l.ref_code || '-')}
          </div>
        `).join('')}
      </div>

      <div class="cms-card">
        <div class="cms-card-head"><strong>Local Demo Leads (${leads.length})</strong></div>
        ${leads.length === 0 ? '<div class="field-hint">Submit a campaign form to inspect the Supabase-ready lead payload here.</div>' : leads.slice(0, 8).map(ld => `
          <div style="font-size:12px;padding:8px;background:var(--bg-canvas);border-radius:6px;border:1px solid var(--border-hairline);">
            <strong>${esc(ld.name)}</strong> (${esc(ld.phone)}) — ${esc(ld.campaign || ld.interest || '')}<br/>
            <span class="mono" style="font-size:11px;color:var(--text-muted);">Ref: ${esc(ld.ref_code)} · src: ${esc(ld.utm_source)}</span>
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderGithubTab() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(GH_CFG_KEY) || '{}'); } catch { saved = {}; }
    const pat = sessionStorage.getItem(GH_PAT_KEY) || '';
    return `
      <div class="cms-card">
        <div class="cms-card-head"><strong>Option 1: Export / Import JSON (Zero Token)</strong></div>
        <p class="field-hint">Download <code>site-data.json</code>, replace <code>data/site-data.json</code> in your GitHub repository, and push. Cloudflare Pages / GitHub Pages automatically deploys the updated site for every visitor.</p>
        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          <button class="btn btn-sm btn-primary" id="cms-export-json">Download site-data.json</button>
          <button class="btn btn-sm btn-light" id="cms-copy-json">Copy JSON</button>
          <label class="btn btn-sm btn-light" style="cursor:pointer;">
            Import JSON
            <input type="file" accept="application/json" id="cms-import-json" class="sr-only" />
          </label>
        </div>
      </div>

      <div class="cms-card">
        <div class="cms-card-head"><strong>Option 2: Commit Directly to GitHub from Website</strong></div>
        <div class="notice-box danger">
          Your GitHub Fine-Grained Token is kept <strong>only in this browser tab's sessionStorage</strong> and cleared when the tab closes. Never paste a PAT inside source code or share screenshots of it.
        </div>
        <div class="field-row">
          <div class="field"><label>Owner / Username</label><input id="gh-owner" value="${esc(saved.owner || '')}" placeholder="your-github-user" /></div>
          <div class="field"><label>Repository</label><input id="gh-repo" value="${esc(saved.repo || 'rivero-workspace-surabaya')}" /></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Branch</label><input id="gh-branch" value="${esc(saved.branch || 'main')}" /></div>
          <div class="field"><label>File Path</label><input id="gh-path" value="${esc(saved.path || 'data/site-data.json')}" /></div>
        </div>
        <div class="field">
          <label>Fine-Grained GitHub PAT (Contents: Read & Write)</label>
          <input id="gh-pat" type="password" value="${esc(pat)}" placeholder="github_pat_..." autocomplete="off" />
        </div>
        <button class="btn btn-brass" id="cms-gh-commit">Push Changes to GitHub</button>
        <div id="gh-status" class="field-hint"></div>
      </div>

      <div class="cms-card">
        <div class="cms-card-head"><strong>Reset Local Draft</strong></div>
        <p class="field-hint">Clears browser draft changes and reloads the baseline <code>data/site-data.json</code> content.</p>
        <button class="btn btn-sm btn-danger" id="cms-reset-defaults">Reset to Default Content</button>
      </div>
    `;
  }

  async function commitToGithub() {
    const owner = document.getElementById('gh-owner').value.trim();
    const repo = document.getElementById('gh-repo').value.trim();
    const branch = document.getElementById('gh-branch').value.trim() || 'main';
    const path = document.getElementById('gh-path').value.trim() || 'data/site-data.json';
    const pat = document.getElementById('gh-pat').value.trim();
    const status = document.getElementById('gh-status');

    if (!owner || !repo || !pat) {
      status.textContent = 'Please fill Owner, Repository, and Fine-Grained PAT.';
      return;
    }

    localStorage.setItem(GH_CFG_KEY, JSON.stringify({ owner, repo, branch, path }));
    sessionStorage.setItem(GH_PAT_KEY, pat);
    status.textContent = 'Connecting to GitHub API…';

    try {
      const apiBase = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path}`;
      const headers = {
        Authorization: `Bearer ${pat}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28'
      };

      let sha = undefined;
      const getRes = await fetch(`${apiBase}?ref=${encodeURIComponent(branch)}`, { headers });
      if (getRes.ok) {
        const meta = await getRes.json();
        sha = meta.sha;
      }

      const content = utf8ToBase64(JSON.stringify(ctx.getData(), null, 2) + '\n');
      const putRes = await fetch(apiBase, {
        method: 'PUT',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: `chore(content): update ${path} via Rivero live editor`,
          content,
          branch,
          sha
        })
      });

      if (!putRes.ok) {
        const err = await putRes.json().catch(() => ({}));
        throw new Error(err.message || `HTTP ${putRes.status}`);
      }
      status.innerHTML = `<span style="color:var(--accent-success);font-weight:600;">✓ Committed to ${esc(owner)}/${esc(repo)}@${esc(branch)}! Deployment will rebuild shortly.</span>`;
      ctx.toast('Published directly to GitHub!');
    } catch (err) {
      status.innerHTML = `<span style="color:var(--accent-danger);">Commit failed: ${esc(err.message)}</span>`;
    }
  }

  function renderDrawer() {
    if (!drawerOpen) return;
    document.querySelectorAll('.cms-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-cms-tab') === activeTab);
    });
    const body = document.getElementById('cms-body');
    const data = ctx.getData();

    if (activeTab === 'brand') body.innerHTML = renderBrandTab(data);
    else if (activeTab === 'pillars') body.innerHTML = renderPillarsTab(data);
    else if (activeTab === 'promos') body.innerHTML = renderPromosTab(data);
    else if (activeTab === 'tracking') body.innerHTML = renderTrackingTab(data);
    else if (activeTab === 'github') body.innerHTML = renderGithubTab();

    bindDrawerEvents();
  }

  function bindDrawerEvents() {
    const body = document.getElementById('cms-body');

    body.querySelectorAll('[data-bind]').forEach((input) => {
      input.addEventListener('input', () => {
        const path = input.getAttribute('data-bind');
        setByPath(ctx.getData(), path, input.value);
        ctx.saveDraft();
        ctx.render();
        enableInlineEditing();
        updateDockStatus('Saved locally');
      });
    });

    body.querySelectorAll('[data-bind-bool]').forEach((chk) => {
      chk.addEventListener('change', () => {
        setByPath(ctx.getData(), chk.getAttribute('data-bind-bool'), chk.checked);
        ctx.saveDraft();
        ctx.render();
        enableInlineEditing();
        updateDockStatus('Saved locally');
      });
    });

    body.querySelectorAll('[data-upload-promo]').forEach((input) => {
      input.addEventListener('change', async () => {
        const file = input.files && input.files[0];
        if (!file) return;
        const idx = Number(input.getAttribute('data-upload-promo'));
        try {
          const dataUrl = await compressImageToDataUrl(file);
          ctx.getData().promos[idx].image = dataUrl;
          ctx.saveDraft();
          ctx.render();
          renderDrawer();
          ctx.toast('Image compressed & attached to promo (upload to R2 for production)');
        } catch (err) {
          ctx.toast(err.message);
        }
      });
    });

    body.querySelectorAll('[data-del-promo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ctx.getData().promos.splice(Number(btn.getAttribute('data-del-promo')), 1);
        ctx.saveDraft();
        ctx.render();
        renderDrawer();
        ctx.toast('Promo deleted');
      });
    });

    body.querySelectorAll('[data-preview-promo]').forEach((btn) => {
      btn.addEventListener('click', () => {
        closeDrawer();
        ctx.navigate(`#/promo/${btn.getAttribute('data-preview-promo')}`);
      });
    });

    body.querySelectorAll('[data-copy-url]').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigator.clipboard.writeText(btn.getAttribute('data-copy-url'))
          .then(() => ctx.toast('Campaign Ads URL copied!'))
          .catch(() => ctx.toast('Unable to copy automatically'));
      });
    });

    body.querySelectorAll('[data-del-ws]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ctx.getData().workspaces.splice(Number(btn.getAttribute('data-del-ws')), 1);
        ctx.saveDraft();
        ctx.render();
        renderDrawer();
      });
    });

    body.querySelectorAll('[data-del-lt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ctx.getData().lawTaxServices.splice(Number(btn.getAttribute('data-del-lt')), 1);
        ctx.saveDraft();
        ctx.render();
        renderDrawer();
      });
    });

    const addWs = document.getElementById('cms-add-ws');
    if (addWs) addWs.addEventListener('click', () => {
      ctx.getData().workspaces.push({
        id: `ws-${Date.now()}`,
        category: 'Private Office',
        name: 'New Workspace Plan',
        tag: 'New',
        desc: 'Describe capacity, amenities, and inclusions here.',
        specs: ['High-Speed Wi-Fi', 'Flexible Terms'],
        priceLabel: 'Starting from',
        price: 'Rp 0 / mo',
        image: 'assets/meeting-office.jpg',
        refPrefix: 'WS',
        cta: 'Inquire Now'
      });
      ctx.saveDraft();
      ctx.render();
      renderDrawer();
    });

    const addLt = document.getElementById('cms-add-lt');
    if (addLt) addLt.addEventListener('click', () => {
      const list = ctx.getData().lawTaxServices;
      list.push({
        id: `lt-${Date.now()}`,
        num: String(list.length + 1).padStart(2, '0'),
        title: 'New Advisory Service',
        desc: 'Describe scope of business legal or tax assistance.',
        price: 'Consultation',
        refPrefix: 'LT'
      });
      ctx.saveDraft();
      ctx.render();
      renderDrawer();
    });

    const addPromo = document.getElementById('cms-add-promo');
    if (addPromo) addPromo.addEventListener('click', () => {
      const id = Date.now().toString(36);
      ctx.getData().promos.unshift({
        id: `promo-${id}`,
        slug: `new-campaign-${id}`,
        ownerType: 'client',
        pillar: 'Client Spotlight',
        title: 'New Promo Campaign Title',
        subtitle: 'Write the main offer hook ready for Instagram & TikTok ads.',
        price: 'Special Offer',
        originalPrice: '',
        expiry: new Date(Date.now() + 14 * 86400000).toISOString(),
        image: 'assets/studio-ads-reel.jpg',
        phoneKey: 'studio',
        refCode: 'NP',
        showOnHub: true,
        ctaLabel: 'Chat WhatsApp',
        benefits: [
          'Tracked landing URL on riveroworkspace.com/promo',
          'Automatic UTM-to-WhatsApp reference code',
          'Editable directly in the Promo Builder'
        ],
        clientName: 'Client / Campaign Name',
        isLegalSensitive: false
      });
      ctx.saveDraft();
      ctx.render();
      renderDrawer();
      ctx.toast('New campaign added to /promo Hub!');
    });

    const clearLogs = document.getElementById('cms-clear-logs');
    if (clearLogs) clearLogs.addEventListener('click', () => {
      window.RiveroTracker.clearLogs();
      renderDrawer();
    });

    const exportBtn = document.getElementById('cms-export-json');
    if (exportBtn) exportBtn.addEventListener('click', downloadJson);

    const copyBtn = document.getElementById('cms-copy-json');
    if (copyBtn) copyBtn.addEventListener('click', copyJson);

    const importInput = document.getElementById('cms-import-json');
    if (importInput) importInput.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const parsed = JSON.parse(r.result);
          if (!parsed.brand || !parsed.promos) throw new Error('Invalid site-data.json structure');
          ctx.setData(parsed);
          ctx.saveDraft();
          ctx.render();
          enableInlineEditing();
          renderDrawer();
          ctx.toast('Imported site-data.json successfully!');
        } catch (err) {
          ctx.toast(`Import error: ${err.message}`);
        }
      };
      r.readAsText(file);
    });

    const ghBtn = document.getElementById('cms-gh-commit');
    if (ghBtn) ghBtn.addEventListener('click', commitToGithub);

    const resetBtn = document.getElementById('cms-reset-defaults');
    if (resetBtn) resetBtn.addEventListener('click', () => {
      ctx.resetDefaults();
      renderDrawer();
      enableInlineEditing();
      ctx.toast('Reset content to default baseline.');
    });
  }

  function init(context) {
    ctx = context;

    document.addEventListener('click', onInlineClick, true);
    document.addEventListener('blur', onInlineBlur, true);

    document.getElementById('header-edit-btn').addEventListener('click', openPinPrompt);
    document.getElementById('footer-edit-link').addEventListener('click', (e) => {
      e.preventDefault();
      openPinPrompt();
    });

    document.getElementById('pin-form').addEventListener('submit', submitPin);
    document.getElementById('pin-cancel').addEventListener('click', closePinPrompt);
    document.getElementById('pin-demo-btn').addEventListener('click', unlockDemoEditor);

    document.getElementById('dock-open-cms').addEventListener('click', () => openDrawer('promos'));
    document.getElementById('dock-open-brand').addEventListener('click', () => openDrawer('brand'));
    document.getElementById('dock-export').addEventListener('click', downloadJson);
    document.getElementById('dock-exit').addEventListener('click', () => {
      setEditMode(false);
      ctx.toast('Exited Edit Mode. Local draft kept safe.');
    });

    document.getElementById('cms-close').addEventListener('click', closeDrawer);
    document.getElementById('cms-backdrop').addEventListener('click', closeDrawer);
    document.querySelectorAll('.cms-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.getAttribute('data-cms-tab');
        renderDrawer();
      });
    });

    window.addEventListener('rivero:event-logged', () => {
      if (drawerOpen && activeTab === 'tracking') renderDrawer();
    });
  }

  window.RiveroCMS = {
    init,
    openDrawer,
    enableInlineEditing,
    isEditMode: () => editMode
  };
})();
