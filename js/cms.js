/* ==========================================================================
   Rivero Workspace Surabaya — Direct Inline Website Editor & GitHub CMS
   - Hidden owner access strictly via #/admin=A (no public edit buttons)
   - Inline text editing (contenteditable) + direct drag & drop image editing
   - Editable Brand Logo (header, footer, favicon) & Client Logos section
   - WordPress-style Media Library backed by IndexedDB + built-in assets
   - Auto-upload embedded draft images to assets/uploads/ on GitHub Publish
   ========================================================================== */

(function () {
  const GH_CFG_KEY = 'rivero_gh_cfg_v2';
  const GH_PAT_KEY = 'rivero_gh_pat_session';
  const IDB_NAME = 'rivero_cms_db_v1';
  const IDB_DRAFT_STORE = 'drafts';
  const IDB_MEDIA_STORE = 'media';

  const BUILTIN_ASSETS = [
    { id: 'asset-hero', name: 'hero-workspace.jpg', url: 'assets/hero-workspace.jpg', builtin: true },
    { id: 'asset-meeting', name: 'meeting-office.jpg', url: 'assets/meeting-office.jpg', builtin: true },
    { id: 'asset-virtual', name: 'virtual-office.jpg', url: 'assets/virtual-office.jpg', builtin: true },
    { id: 'asset-private', name: 'private-office.jpg', url: 'assets/private-office.jpg', builtin: true },
    { id: 'asset-ballroom-grand', name: 'ballroom-grand.jpg', url: 'assets/ballroom-grand.jpg', builtin: true },
    { id: 'asset-ballroom-mini', name: 'ballroom-mini.jpg', url: 'assets/ballroom-mini.jpg', builtin: true },
    { id: 'asset-law-tax', name: 'law-tax-suite.jpg', url: 'assets/law-tax-suite.jpg', builtin: true },
    { id: 'asset-studio-reel', name: 'studio-ads-reel.jpg', url: 'assets/studio-ads-reel.jpg', builtin: true },
    { id: 'asset-reel-product', name: 'reel-product.jpg', url: 'assets/reel-product.jpg', builtin: true },
    { id: 'asset-reel-ballroom', name: 'reel-ballroom.jpg', url: 'assets/reel-ballroom.jpg', builtin: true },
    { id: 'asset-reel-workspace', name: 'reel-workspace.jpg', url: 'assets/reel-workspace.jpg', builtin: true }
  ];

  let activeTab = 'promos';
  let drawerOpen = false;
  let editMode = false;
  let ctx = null; // { getData, setData, saveDraft, resetDefaults, render, toast, navigate }
  let pendingInlineTarget = null; // { path, kind }
  let mediaPickerTarget = null; // { path, kind }
  let mediaCache = [];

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
      .slice(0, 48) || `item-${Date.now().toString(36)}`;
  }

  function inferKindFromPath(path, attrType) {
    if (attrType === 'logo') return 'logo';
    if (!path) return 'card';
    if (path === 'brand.logoUrl' || path.startsWith('clientLogos.')) return 'logo';
    if (path === 'hero.image') return 'hero';
    return 'card';
  }

  /* ------------------------------------------------------------------------
     IndexedDB Media Library Storage (WordPress-style Media Store)
     ------------------------------------------------------------------------ */
  function openMediaDb() {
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

  async function saveMediaItem(item) {
    try {
      const db = await openMediaDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_MEDIA_STORE, 'readwrite');
        tx.objectStore(IDB_MEDIA_STORE).put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch { /* ignore if IDB blocked */ }
    mediaCache.unshift(item);
    return item;
  }

  async function loadMediaItems() {
    try {
      const db = await openMediaDb();
      const rows = await new Promise((resolve) => {
        const tx = db.transaction(IDB_MEDIA_STORE, 'readonly');
        const req = tx.objectStore(IDB_MEDIA_STORE).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => resolve([]);
      });
      rows.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      mediaCache = rows;
    } catch {
      mediaCache = [];
    }
    return mediaCache;
  }

  async function deleteMediaItem(id) {
    try {
      const db = await openMediaDb();
      await new Promise((resolve) => {
        const tx = db.transaction(IDB_MEDIA_STORE, 'readwrite');
        tx.objectStore(IDB_MEDIA_STORE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch { /* ignore */ }
    mediaCache = mediaCache.filter((m) => m.id !== id);
  }

  /* ------------------------------------------------------------------------
     Smart Image Processing (preserves SVG & PNG/WebP transparency for logos)
     ------------------------------------------------------------------------ */
  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onerror = () => reject(new Error('Gagal membaca file gambar'));
      r.onload = () => resolve(r.result);
      r.readAsDataURL(file);
    });
  }

  function supportsWebpEncode(canvas) {
    try {
      return canvas.toDataURL('image/webp').startsWith('data:image/webp');
    } catch {
      return false;
    }
  }

  function processImageFile(file, kind = 'card') {
    return new Promise(async (resolve, reject) => {
      if (!file || !file.type || !file.type.startsWith('image/')) {
        reject(new Error('File harus berupa gambar (PNG, JPG, WebP, SVG).'));
        return;
      }

      // Preserve SVG directly so logos stay razor-sharp & transparent
      if (file.type === 'image/svg+xml') {
        try {
          const dataUrl = await readFileAsDataUrl(file);
          resolve({
            dataUrl,
            mime: 'image/svg+xml',
            ext: 'svg',
            width: 0,
            height: 0,
            sizeKB: Math.max(1, Math.round(file.size / 1024)),
            name: file.name || 'logo.svg'
          });
        } catch (err) {
          reject(err);
        }
        return;
      }

      try {
        const rawUrl = await readFileAsDataUrl(file);
        const img = new Image();
        img.onerror = () => reject(new Error('Format gambar tidak valid.'));
        img.onload = () => {
          const isLogo = kind === 'logo';
          const maxW = isLogo ? 600 : (kind === 'hero' ? 1600 : 1000);
          const scale = img.width > maxW ? maxW / img.width : 1;
          const w = Math.max(1, Math.round(img.width * scale));
          const h = Math.max(1, Math.round(img.height * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const g = canvas.getContext('2d');
          g.clearRect(0, 0, w, h);
          g.drawImage(img, 0, 0, w, h);

          const hasWebp = supportsWebpEncode(canvas);
          const keepAlpha = isLogo || file.type === 'image/png' || file.type === 'image/webp' || file.type === 'image/gif';

          let mime = 'image/jpeg';
          let ext = 'jpg';
          let quality = 0.80;

          if (keepAlpha) {
            if (hasWebp) {
              mime = 'image/webp';
              ext = 'webp';
              quality = isLogo ? 0.92 : 0.82;
            } else {
              mime = 'image/png';
              ext = 'png';
              quality = undefined;
            }
          } else if (hasWebp) {
            mime = 'image/webp';
            ext = 'webp';
            quality = kind === 'hero' ? 0.82 : 0.78;
          }

          const dataUrl = quality != null ? canvas.toDataURL(mime, quality) : canvas.toDataURL(mime);
          const approxBytes = Math.round((dataUrl.length * 3) / 4);
          resolve({
            dataUrl,
            mime,
            ext,
            width: w,
            height: h,
            sizeKB: Math.max(1, Math.round(approxBytes / 1024)),
            name: file.name || `image.${ext}`
          });
        };
        img.src = rawUrl;
      } catch (err) {
        reject(err);
      }
    });
  }

  async function ingestFileToMedia(file, kind = 'card') {
    const processed = await processImageFile(file, kind);
    const id = `med_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const baseName = slugify((file.name || 'image').replace(/\.[^.]+$/, ''));
    const item = {
      id,
      name: file.name || `${baseName}.${processed.ext}`,
      filename: `${baseName}.${processed.ext}`,
      url: processed.dataUrl,
      mime: processed.mime,
      ext: processed.ext,
      width: processed.width,
      height: processed.height,
      sizeKB: processed.sizeKB,
      createdAt: new Date().toISOString(),
      builtin: false
    };
    await saveMediaItem(item);
    return item;
  }

  async function applyFileToPath(file, path, kind) {
    const resolvedKind = kind || inferKindFromPath(path);
    try {
      const item = await ingestFileToMedia(file, resolvedKind);
      setByPath(ctx.getData(), path, item.url);
      ctx.saveDraft();
      ctx.render();
      enableInlineEditing();
      if (drawerOpen) renderDrawer();
      updateDockStatus('Saved locally');
      ctx.toast(`Gambar diperbarui (${item.sizeKB} KB). Publish ke GitHub untuk live.`);
    } catch (err) {
      ctx.toast(err.message);
    }
  }

  async function addMultipleClientLogos(fileList) {
    const files = Array.from(fileList || []).filter((f) => f.type && f.type.startsWith('image/'));
    if (files.length === 0) {
      ctx.toast('Pilih file gambar (PNG, SVG, WebP, JPG).');
      return;
    }
    const data = ctx.getData();
    if (!Array.isArray(data.clientLogos)) data.clientLogos = [];

    let added = 0;
    for (const file of files) {
      try {
        const item = await ingestFileToMedia(file, 'logo');
        const cleanLabel = (file.name || `Client ${data.clientLogos.length + 1}`)
          .replace(/\.[^.]+$/, '')
          .replace(/[-_]+/g, ' ')
          .trim();

        // Fill first empty placeholder slot if available, otherwise append
        const emptyIdx = data.clientLogos.findIndex((c) => !(c.logo || '').trim());
        if (emptyIdx !== -1 && files.length <= 6 && data.clientLogos[emptyIdx].name.startsWith('Client Partner ')) {
          data.clientLogos[emptyIdx].logo = item.url;
          data.clientLogos[emptyIdx].name = cleanLabel || data.clientLogos[emptyIdx].name;
        } else {
          data.clientLogos.push({
            id: `client-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
            name: cleanLabel || 'Client Partner',
            logo: item.url,
            url: ''
          });
        }
        added++;
      } catch (err) {
        ctx.toast(err.message);
      }
    }

    if (added > 0) {
      ctx.saveDraft();
      ctx.render();
      enableInlineEditing();
      if (drawerOpen) renderDrawer();
      updateDockStatus('Saved locally');
      ctx.toast(`${added} logo klien ditambahkan! Push ke GitHub untuk live.`);
    }
  }

  /* ------------------------------------------------------------------------
     Inline Text & Image Editing (Direct on Page)
     ------------------------------------------------------------------------ */
  function enableInlineEditing() {
    document.querySelectorAll('[data-edit]').forEach((el) => {
      el.setAttribute('contenteditable', editMode ? 'true' : 'false');
      el.setAttribute('spellcheck', editMode ? 'true' : 'false');
    });
  }

  function onInlineClick(e) {
    if (!editMode) return;
    // Allow inline text editing without triggering parent link/button
    const editable = e.target.closest('[data-edit]');
    if (editable) {
      if (editable.closest('a') || editable.closest('button')) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }

    // Ignore delete button on client logo cards
    if (e.target.closest('[data-del-client-inline]')) return;

    // Multi-file client logo dropzone click
    if (e.target.closest('#clients-multi-dropzone')) {
      e.preventDefault();
      e.stopPropagation();
      pendingInlineTarget = { mode: 'clients-multi' };
      const input = document.getElementById('global-inline-img-input');
      if (input) {
        input.multiple = true;
        input.value = '';
        input.click();
      }
      return;
    }

    // Direct click on any [data-edit-img] slot opens file picker
    const imgSlot = e.target.closest('[data-edit-img]');
    if (imgSlot) {
      e.preventDefault();
      e.stopPropagation();
      const path = imgSlot.getAttribute('data-edit-img');
      const kind = inferKindFromPath(path, imgSlot.getAttribute('data-edit-img-type'));
      pendingInlineTarget = { mode: 'single', path, kind };
      const input = document.getElementById('global-inline-img-input');
      if (input) {
        input.multiple = false;
        input.value = '';
        input.click();
      }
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
      ctx.toast('Perubahan teks disimpan ke draft.');
    }
  }

  function clearDragHighlights() {
    document.querySelectorAll('.is-dragover').forEach((el) => el.classList.remove('is-dragover'));
  }

  function findDropTarget(target) {
    return (
      target.closest('#clients-multi-dropzone') ||
      target.closest('.cms-dropzone') ||
      target.closest('[data-edit-img]') ||
      target.closest('[data-edit-img-drop]')
    );
  }

  function onDragOver(e) {
    if (!editMode && !drawerOpen) return;
    const dt = e.dataTransfer;
    if (!dt || !Array.from(dt.types || []).includes('Files')) return;
    e.preventDefault();
    const zone = findDropTarget(e.target);
    clearDragHighlights();
    if (zone) zone.classList.add('is-dragover');
  }

  function onDragLeave(e) {
    if (!editMode && !drawerOpen) return;
    if (e.target === document || e.target === document.documentElement) {
      clearDragHighlights();
    }
  }

  async function onDrop(e) {
    if (!editMode && !drawerOpen) return;
    const dt = e.dataTransfer;
    if (!dt || !dt.files || dt.files.length === 0) return;
    e.preventDefault();
    clearDragHighlights();

    const multiClients = e.target.closest('#clients-multi-dropzone') || e.target.closest('[data-drop-multi="clients"]');
    if (multiClients) {
      await addMultipleClientLogos(dt.files);
      return;
    }

    const mediaDrop = e.target.closest('[data-drop-multi="media"]');
    if (mediaDrop) {
      const files = Array.from(dt.files).filter((f) => f.type && f.type.startsWith('image/'));
      let count = 0;
      for (const f of files) {
        try {
          await ingestFileToMedia(f, 'card');
          count++;
        } catch (err) {
          ctx.toast(err.message);
        }
      }
      if (count > 0) {
        ctx.toast(`${count} gambar ditambahkan ke Media Library.`);
        if (drawerOpen) renderDrawer();
        if (document.getElementById('media-picker-modal').classList.contains('open')) renderMediaPicker();
      }
      return;
    }

    const cmsDrop = e.target.closest('.cms-dropzone[data-drop-path]');
    if (cmsDrop) {
      const path = cmsDrop.getAttribute('data-drop-path');
      const kind = inferKindFromPath(path, cmsDrop.getAttribute('data-drop-kind'));
      await applyFileToPath(dt.files[0], path, kind);
      return;
    }

    const inlineZone = e.target.closest('[data-edit-img]') || e.target.closest('[data-edit-img-drop]');
    if (inlineZone) {
      const path = inlineZone.getAttribute('data-edit-img') || inlineZone.getAttribute('data-edit-img-drop');
      const kind = inferKindFromPath(path, inlineZone.getAttribute('data-edit-img-type'));
      await applyFileToPath(dt.files[0], path, kind);
    }
  }

  function updateDockStatus(msg) {
    const el = document.getElementById('editor-dock-status');
    if (el) el.textContent = msg;
  }

  function setEditMode(flag) {
    editMode = !!flag;
    document.body.classList.toggle('edit-mode', editMode);
    if (!editMode) closeDrawer();
    ctx.render();
    enableInlineEditing();
  }

  /* ------------------------------------------------------------------------
     Hidden Owner Access via #/admin=A
     ------------------------------------------------------------------------ */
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

  function checkAdminHash() {
    if (window.location.hash === '#/admin=A') {
      try {
        history.replaceState(null, '', window.location.pathname + window.location.search + '#/');
      } catch {
        window.location.hash = '#/';
      }
      openPinPrompt();
      return true;
    }
    return false;
  }

  function submitPin(e) {
    e.preventDefault();
    const expected = String(ctx.getData().brand.ownerPin || '2027').trim();
    const typed = document.getElementById('pin-input').value.trim();
    if (!expected || typed === expected) {
      closePinPrompt();
      setEditMode(true);
      ctx.toast('Edit Mode aktif — klik teks untuk edit, atau drag & drop gambar langsung di halaman.');
    } else {
      document.getElementById('pin-error').textContent = 'PIN salah.';
    }
  }

  /* ------------------------------------------------------------------------
     Drawer & Media Picker Modal
     ------------------------------------------------------------------------ */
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

  function openMediaPicker(path, kind) {
    mediaPickerTarget = { path, kind: kind || inferKindFromPath(path) };
    document.getElementById('media-picker-modal').classList.add('open');
    renderMediaPicker();
  }

  function closeMediaPicker() {
    mediaPickerTarget = null;
    document.getElementById('media-picker-modal').classList.remove('open');
  }

  function renderMediaPicker() {
    const body = document.getElementById('media-picker-body');
    if (!body) return;
    const allItems = [...mediaCache, ...BUILTIN_ASSETS];
    body.innerHTML = `
      <div class="cms-dropzone" data-drop-multi="media" style="margin-bottom:16px;">
        <label class="cms-dropzone-label">
          <strong>Drag &amp; drop gambar ke sini</strong> atau klik untuk upload baru (PNG, SVG, WebP, JPG)
          <input type="file" accept="image/*" multiple data-upload-media-multi="picker" class="sr-only" />
        </label>
      </div>
      <div class="media-grid">
        ${allItems.map((m) => `
          <div class="media-tile">
            <div class="media-tile-thumb ${m.mime === 'image/svg+xml' || m.mime === 'image/png' || m.mime === 'image/webp' ? 'is-checker' : ''}">
              <img src="${esc(m.url)}" alt="${esc(m.name)}" loading="lazy" />
            </div>
            <div class="media-tile-name" title="${esc(m.name)}">${esc(m.name)}</div>
            <button type="button" class="btn btn-sm btn-primary" style="width:100%;" data-pick-media-url="${esc(m.url)}">Pakai Gambar</button>
          </div>
        `).join('')}
      </div>
    `;

    const multiInput = body.querySelector('[data-upload-media-multi="picker"]');
    if (multiInput) {
      multiInput.addEventListener('change', async () => {
        const files = Array.from(multiInput.files || []);
        for (const f of files) {
          try {
            const item = await ingestFileToMedia(f, mediaPickerTarget?.kind || 'card');
            if (mediaPickerTarget && files.length === 1) {
              setByPath(ctx.getData(), mediaPickerTarget.path, item.url);
              ctx.saveDraft();
              ctx.render();
              if (drawerOpen) renderDrawer();
              closeMediaPicker();
              ctx.toast('Gambar di-upload & dipasang.');
              return;
            }
          } catch (err) {
            ctx.toast(err.message);
          }
        }
        renderMediaPicker();
      });
    }

    body.querySelectorAll('[data-pick-media-url]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (!mediaPickerTarget) return;
        const url = btn.getAttribute('data-pick-media-url');
        setByPath(ctx.getData(), mediaPickerTarget.path, url);
        ctx.saveDraft();
        ctx.render();
        if (drawerOpen) renderDrawer();
        closeMediaPicker();
        ctx.toast('Gambar dipilih dari Media Library.');
      });
    });
  }

  /* ------------------------------------------------------------------------
     Reusable WordPress-style Image Dropzone Component
     ------------------------------------------------------------------------ */
  function renderImageDropzone(path, currentSrc, opts = {}) {
    const label = opts.label || 'Gambar';
    const kind = opts.kind || inferKindFromPath(path);
    const allowClear = !!opts.allowClear;
    const isPreviewChecker = kind === 'logo';
    const hasSrc = Boolean((currentSrc || '').trim());
    const safeUrlValue = (currentSrc || '').startsWith('data:') ? '' : (currentSrc || '');
    const dataBadge = (currentSrc || '').startsWith('data:')
      ? `<span class="draft-img-badge">Draft lokal — akan di-upload ke GitHub saat Publish</span>`
      : '';

    return `
      <div class="field">
        <label>${esc(label)} ${dataBadge}</label>
        <div class="cms-dropzone" data-drop-path="${esc(path)}" data-drop-kind="${esc(kind)}">
          ${hasSrc ? `
            <div class="cms-dropzone-preview ${isPreviewChecker ? 'is-checker' : ''}">
              <img src="${esc(currentSrc)}" alt="${esc(label)}" />
            </div>
          ` : ''}
          <label class="cms-dropzone-label">
            <span><strong>Drag &amp; drop gambar di sini</strong> atau klik untuk pilih file${kind === 'logo' ? ' (PNG/SVG/WebP transparan)' : ''}</span>
            <input type="file" accept="image/*" data-upload-path="${esc(path)}" data-upload-kind="${esc(kind)}" class="sr-only" />
          </label>
          <div class="cms-dropzone-actions">
            <button type="button" class="btn btn-sm btn-light" data-open-picker="${esc(path)}" data-picker-kind="${esc(kind)}">Media Library</button>
            ${allowClear && hasSrc ? `<button type="button" class="btn btn-sm btn-danger" data-clear-img="${esc(path)}">Hapus</button>` : ''}
          </div>
        </div>
        <input data-bind="${esc(path)}" value="${esc(safeUrlValue)}" placeholder="${(currentSrc || '').startsWith('data:') ? '(tersimpan sebagai draft upload lokal — tempel URL baru untuk mengganti)' : 'Atau tempel URL / path assets/...'}" />
      </div>
    `;
  }

  /* ------------------------------------------------------------------------
     CMS Tabs Rendering
     ------------------------------------------------------------------------ */
  function renderBrandTab(data) {
    const b = data.brand;
    return `
      <div class="notice-box">
        <strong>Akses Admin Tersembunyi:</strong> Tombol edit sudah dihapus dari header &amp; footer publik. Buka editor hanya lewat URL <code>#/admin=A</code>.
      </div>

      <div class="cms-card">
        <div class="cms-card-head"><strong>Brand Logo &amp; Hero Banner</strong></div>
        ${renderImageDropzone('brand.logoUrl', b.logoUrl, { label: 'Logo Brand (Header, Footer & Favicon)', kind: 'logo', allowClear: true })}
        <div class="field">
          <label>Teks Monogram Cadangan (dipakai jika logo kosong)</label>
          <input data-bind="brand.logoText" value="${esc(b.logoText || 'R')}" maxlength="3" />
        </div>
        <div class="divider-line"></div>
        ${renderImageDropzone('hero.image', data.hero.image, { label: 'Foto Hero Utama', kind: 'hero' })}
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
        <div class="cms-card-head"><strong>Verified WhatsApp &amp; Phones (digits only)</strong></div>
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
            <label>Law &amp; Tax WA</label>
            <input data-bind="brand.phones.legal" value="${esc(b.phones.legal)}" />
          </div>
          <div class="field">
            <label>Ads Studio WA</label>
            <input data-bind="brand.phones.studio" value="${esc(b.phones.studio)}" />
          </div>
        </div>
      </div>

      <div class="cms-card">
        <div class="cms-card-head"><strong>Google Maps, Socials &amp; Owner PIN</strong></div>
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
            <span class="field-hint">Untuk produksi, lindungi route admin dengan Cloudflare Access / Supabase Auth.</span>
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

  function renderMediaTab() {
    const allItems = [...mediaCache, ...BUILTIN_ASSETS];
    return `
      <div class="notice-box">
        <strong>Media Library (model WordPress):</strong> Drag &amp; drop banyak gambar sekaligus di sini. Gambar lokal tersimpan di IndexedDB browser dan otomatis di-upload ke <code>assets/uploads/</code> saat klik <strong>Push Changes to GitHub</strong>.
      </div>

      <div class="cms-dropzone" data-drop-multi="media">
        <label class="cms-dropzone-label">
          <span><strong>Drag &amp; drop banyak foto / logo di sini</strong> atau klik untuk upload</span>
          <input type="file" accept="image/*" multiple data-upload-media-multi="tab" class="sr-only" />
        </label>
      </div>

      <div class="cms-card-head">
        <strong>Semua Media (${allItems.length})</strong>
        <span class="field-hint">${mediaCache.length} upload baru · ${BUILTIN_ASSETS.length} bawaan</span>
      </div>

      <div class="media-grid">
        ${allItems.map((m) => `
          <div class="media-tile">
            <div class="media-tile-thumb ${m.mime === 'image/svg+xml' || m.mime === 'image/png' || m.mime === 'image/webp' ? 'is-checker' : ''}">
              <img src="${esc(m.url)}" alt="${esc(m.name)}" loading="lazy" />
            </div>
            <div class="media-tile-name" title="${esc(m.name)}">${esc(m.name)}</div>
            <div class="media-tile-meta">${m.builtin ? 'assets/' : `${m.sizeKB || '?'} KB`}</div>
            <div class="media-tile-actions">
              <button type="button" class="btn btn-sm btn-light" data-set-hero-media="${esc(m.url)}" title="Set Hero">Hero</button>
              <button type="button" class="btn btn-sm btn-light" data-set-logo-media="${esc(m.url)}" title="Set Logo">Logo</button>
              ${!m.builtin ? `<button type="button" class="btn btn-sm btn-danger" data-del-media="${esc(m.id)}" title="Hapus">×</button>` : ''}
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  function renderClientsTab(data) {
    const sec = data.sections.clients || {};
    const list = Array.isArray(data.clientLogos) ? data.clientLogos : [];
    return `
      <div class="cms-card-head">
        <strong>Logo Klien &amp; Partner (${list.length})</strong>
        <button class="btn btn-sm btn-primary" id="cms-add-client">+ Tambah Slot</button>
      </div>

      <div class="cms-dropzone" data-drop-multi="clients">
        <label class="cms-dropzone-label">
          <span><strong>Drag &amp; drop banyak logo klien sekaligus</strong> (PNG / SVG / WebP transparan) atau klik pilih file</span>
          <input type="file" accept="image/*" multiple data-upload-clients-multi="1" class="sr-only" />
        </label>
      </div>

      <div class="cms-card">
        <div class="cms-card-head"><strong>Judul Section Klien</strong></div>
        <div class="field"><label>Kicker</label><input data-bind="sections.clients.kicker" value="${esc(sec.kicker || '')}" /></div>
        <div class="field"><label>Title</label><input data-bind="sections.clients.title" value="${esc(sec.title || '')}" /></div>
        <div class="field"><label>Description</label><textarea data-bind="sections.clients.desc">${esc(sec.desc || '')}</textarea></div>
      </div>

      ${list.map((c, i) => `
        <div class="cms-card">
          <div class="cms-card-head">
            <strong>Klien ${i + 1}: ${esc(c.name || 'Unnamed')}</strong>
            <button class="btn btn-sm btn-danger" data-del-client="${i}">Hapus</button>
          </div>
          <div class="field-row">
            <div class="field">
              <label>Nama Klien</label>
              <input data-bind="clientLogos.${i}.name" value="${esc(c.name || '')}" />
            </div>
            <div class="field">
              <label>Website URL (opsional)</label>
              <input data-bind="clientLogos.${i}.url" value="${esc(c.url || '')}" placeholder="https://..." />
            </div>
          </div>
          ${renderImageDropzone(`clientLogos.${i}.logo`, c.logo || '', { label: 'File Logo Klien', kind: 'logo', allowClear: true })}
        </div>
      `).join('')}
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
        ${renderImageDropzone(`workspaces.${i}.image`, item.image, { label: 'Foto Workspace', kind: 'card' })}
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
        ${renderImageDropzone(`venues.${i}.image`, v.image, { label: 'Foto Ballroom / Venue', kind: 'card' })}
      </div>
    `).join('');

    const ltCards = data.lawTaxServices.map((s, i) => `
      <div class="cms-card">
        <div class="cms-card-head">
          <strong>Law &amp; Tax: ${esc(s.title)}</strong>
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
        ${renderImageDropzone(`reels.${i}.image`, r.image, { label: 'Poster Thumbnail', kind: 'card' })}
        <div class="field"><label>MP4 / WebM Video URL (optional Cloudflare R2)</label><input data-bind="reels.${i}.videoUrl" value="${esc(r.videoUrl || '')}" placeholder="https://cdn.riveroworkspace.com/reels/sample.mp4" /></div>
      </div>
    `).join('');

    return `
      <div class="cms-card-head">
        <strong>Workspace &amp; Office Plans</strong>
        <button class="btn btn-sm btn-primary" id="cms-add-ws">+ Add Space</button>
      </div>
      ${wsCards}
      <div class="divider-line"></div>
      <strong>Ballroom &amp; Mini Ballroom</strong>
      ${venueCards}
      <div class="divider-line"></div>
      <div class="cms-card-head">
        <strong>Law &amp; Tax Services</strong>
        <button class="btn btn-sm btn-primary" id="cms-add-lt">+ Add Service</button>
      </div>
      <div class="cms-card">
        ${renderImageDropzone('sections.lawTax.image', data.sections.lawTax.image || 'assets/law-tax-suite.jpg', { label: 'Foto Ruang Konsultasi Law & Tax', kind: 'card' })}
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
                <option value="legal" ${p.phoneKey === 'legal' ? 'selected' : ''}>Law &amp; Tax</option>
                <option value="studio" ${p.phoneKey === 'studio' ? 'selected' : ''}>Ads Studio</option>
              </select>
            </div>
            <div class="field"><label>Pillar Label</label><input data-bind="promos.${i}.pillar" value="${esc(p.pillar)}" /></div>
          </div>
          ${renderImageDropzone(`promos.${i}.image`, p.image, { label: 'Foto / Poster Promo', kind: 'card' })}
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
        Drag &amp; drop foto langsung di card promo atau di sini. Saat publish ke GitHub, gambar otomatis tersimpan sebagai file di <code>assets/uploads/</code>.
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

  function countEmbeddedImages(obj) {
    let count = 0;
    const seen = new Set();
    function walk(val) {
      if (typeof val === 'string' && val.startsWith('data:image/')) {
        if (!seen.has(val)) {
          seen.add(val);
          count++;
        }
      } else if (Array.isArray(val)) {
        val.forEach(walk);
      } else if (val && typeof val === 'object') {
        Object.values(val).forEach(walk);
      }
    }
    walk(obj);
    return count;
  }

  function renderGithubTab() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(GH_CFG_KEY) || '{}'); } catch { saved = {}; }
    const pat = sessionStorage.getItem(GH_PAT_KEY) || '';
    const pendingImgs = countEmbeddedImages(ctx.getData());

    return `
      ${pendingImgs > 0 ? `
        <div class="notice-box">
          <strong>${pendingImgs} gambar draft lokal terdeteksi.</strong> Saat klik <strong>Push Changes to GitHub</strong>, semua gambar akan otomatis di-upload sebagai file asli ke folder <code>assets/uploads/</code> sehingga <code>data/site-data.json</code> tetap kecil &amp; cepat!
        </div>
      ` : ''}

      <div class="cms-card">
        <div class="cms-card-head"><strong>Option 1: Export / Import JSON</strong></div>
        <p class="field-hint">Download <code>site-data.json</code>, ganti <code>data/site-data.json</code> di GitHub, lalu push. (Untuk auto-upload gambar ke folder <code>assets/uploads/</code>, gunakan Option 2 di bawah.)</p>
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
        <div class="cms-card-head"><strong>Option 2: Publish Gambar &amp; Data Langsung ke GitHub</strong></div>
        <div class="notice-box danger">
          GitHub Fine-Grained Token disimpan <strong>hanya di sessionStorage tab ini</strong> dan otomatis terhapus saat tab ditutup. Jangan pernah paste PAT ke dalam kode.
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
          <label>Fine-Grained GitHub PAT (Contents: Read &amp; Write)</label>
          <input id="gh-pat" type="password" value="${esc(pat)}" placeholder="github_pat_..." autocomplete="off" />
        </div>
        <button class="btn btn-brass" id="cms-gh-commit">Push Changes to GitHub</button>
        <div id="gh-status" class="field-hint"></div>
      </div>

      <div class="cms-card">
        <div class="cms-card-head"><strong>Reset Local Draft</strong></div>
        <p class="field-hint">Hapus perubahan draft lokal (IndexedDB + localStorage) dan kembali ke konten baseline <code>data/site-data.json</code>.</p>
        <button class="btn btn-sm btn-danger" id="cms-reset-defaults">Reset to Default Content</button>
      </div>
    `;
  }

  /* ------------------------------------------------------------------------
     GitHub Publish (auto-uploads data:image/* to assets/uploads/*)
     ------------------------------------------------------------------------ */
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

  function extFromMime(mime) {
    if (!mime) return 'webp';
    if (mime.includes('svg')) return 'svg';
    if (mime.includes('png')) return 'png';
    if (mime.includes('webp')) return 'webp';
    if (mime.includes('gif')) return 'gif';
    return 'jpg';
  }

  async function ghPutFile(owner, repo, branch, filePath, base64Content, message, headers) {
    const apiBase = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${filePath}`;
    let sha = undefined;
    const getRes = await fetch(`${apiBase}?ref=${encodeURIComponent(branch)}`, { headers });
    if (getRes.ok) {
      const meta = await getRes.json();
      sha = meta.sha;
    }
    const putRes = await fetch(apiBase, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, content: base64Content, branch, sha })
    });
    if (!putRes.ok) {
      const err = await putRes.json().catch(() => ({}));
      throw new Error(err.message || `HTTP ${putRes.status} on ${filePath}`);
    }
    return putRes.json();
  }

  async function commitToGithub() {
    const owner = document.getElementById('gh-owner').value.trim();
    const repo = document.getElementById('gh-repo').value.trim();
    const branch = document.getElementById('gh-branch').value.trim() || 'main';
    const path = document.getElementById('gh-path').value.trim() || 'data/site-data.json';
    const pat = document.getElementById('gh-pat').value.trim();
    const status = document.getElementById('gh-status');

    if (!owner || !repo || !pat) {
      status.textContent = 'Isi Owner, Repository, dan Fine-Grained PAT terlebih dahulu.';
      return;
    }

    localStorage.setItem(GH_CFG_KEY, JSON.stringify({ owner, repo, branch, path }));
    sessionStorage.setItem(GH_PAT_KEY, pat);
    status.textContent = 'Menyiapkan publish ke GitHub…';

    const headers = {
      Authorization: `Bearer ${pat}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };

    try {
      // Deep clone so we only swap published paths cleanly after each upload succeeds
      const publishData = JSON.parse(JSON.stringify(ctx.getData()));
      const uploadMap = new Map(); // dataUrl -> relative asset path
      const tasks = [];

      function collect(obj, label) {
        if (Array.isArray(obj)) {
          obj.forEach((v, idx) => {
            if (typeof v === 'string' && v.startsWith('data:image/')) {
              tasks.push({ parent: obj, key: idx, dataUrl: v, label: `${label}-${idx}` });
            } else if (v && typeof v === 'object') {
              collect(v, `${label}-${idx}`);
            }
          });
        } else if (obj && typeof obj === 'object') {
          Object.keys(obj).forEach((k) => {
            const v = obj[k];
            if (typeof v === 'string' && v.startsWith('data:image/')) {
              tasks.push({ parent: obj, key: k, dataUrl: v, label: `${label}-${k}` });
            } else if (v && typeof v === 'object') {
              collect(v, k);
            }
          });
        }
      }
      collect(publishData, 'img');

      const uniqueCount = new Set(tasks.map((t) => t.dataUrl)).size;
      let uploadedIdx = 0;

      for (const task of tasks) {
        if (uploadMap.has(task.dataUrl)) {
          task.parent[task.key] = uploadMap.get(task.dataUrl);
          continue;
        }
        uploadedIdx++;
        status.textContent = `Mengupload gambar ${uploadedIdx} dari ${uniqueCount} ke assets/uploads/…`;

        const match = task.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
        if (!match) continue;
        const mime = match[1];
        const b64 = match[2];
        const ext = extFromMime(mime);
        const safeLabel = slugify(task.label).slice(0, 28);
        const filePath = `assets/uploads/${safeLabel}-${Date.now().toString(36)}-${uploadedIdx}.${ext}`;

        await ghPutFile(
          owner,
          repo,
          branch,
          filePath,
          b64,
          `chore(media): upload ${filePath} via Rivero CMS`,
          headers
        );

        uploadMap.set(task.dataUrl, filePath);
        task.parent[task.key] = filePath;
      }

      status.textContent = `Menyimpan ${path} ke GitHub…`;
      const content = utf8ToBase64(JSON.stringify(publishData, null, 2) + '\n');
      await ghPutFile(
        owner,
        repo,
        branch,
        path,
        content,
        `chore(content): update ${path} via Rivero live editor`,
        headers
      );

      // Sync local state with clean published paths
      ctx.setData(publishData);
      ctx.saveDraft();
      ctx.render();
      enableInlineEditing();
      renderDrawer();

      const msg = uniqueCount > 0
        ? `✓ ${uniqueCount} gambar di-upload ke assets/uploads/ & ${path} berhasil di-publish ke ${owner}/${repo}@${branch}!`
        : `✓ Committed to ${owner}/${repo}@${branch}! Deployment akan rebuild sebentar lagi.`;
      const statusEl = document.getElementById('gh-status');
      if (statusEl) statusEl.innerHTML = `<span style="color:var(--accent-success);font-weight:600;">${esc(msg)}</span>`;
      ctx.toast('Published directly to GitHub!');
    } catch (err) {
      status.innerHTML = `<span style="color:var(--accent-danger);">Publish gagal: ${esc(err.message)}</span>`;
    }
  }

  /* ------------------------------------------------------------------------
     Drawer Rendering & Event Binding
     ------------------------------------------------------------------------ */
  function renderDrawer() {
    if (!drawerOpen) return;
    document.querySelectorAll('.cms-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.getAttribute('data-cms-tab') === activeTab);
    });
    const body = document.getElementById('cms-body');
    const data = ctx.getData();

    if (activeTab === 'brand') body.innerHTML = renderBrandTab(data);
    else if (activeTab === 'media') body.innerHTML = renderMediaTab();
    else if (activeTab === 'clients') body.innerHTML = renderClientsTab(data);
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

    // Generic single-image dropzone file inputs
    body.querySelectorAll('[data-upload-path]').forEach((input) => {
      input.addEventListener('change', async () => {
        const file = input.files && input.files[0];
        if (!file) return;
        const path = input.getAttribute('data-upload-path');
        const kind = input.getAttribute('data-upload-kind') || inferKindFromPath(path);
        await applyFileToPath(file, path, kind);
      });
    });

    // Clear image button (e.g. logo reset to monogram)
    body.querySelectorAll('[data-clear-img]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const path = btn.getAttribute('data-clear-img');
        setByPath(ctx.getData(), path, '');
        ctx.saveDraft();
        ctx.render();
        enableInlineEditing();
        renderDrawer();
        ctx.toast('Gambar dikosongkan.');
      });
    });

    // Open Media Library picker for a specific field
    body.querySelectorAll('[data-open-picker]').forEach((btn) => {
      btn.addEventListener('click', () => {
        openMediaPicker(btn.getAttribute('data-open-picker'), btn.getAttribute('data-picker-kind'));
      });
    });

    // Multi-file upload into Media Library tab
    const mediaMulti = body.querySelector('[data-upload-media-multi="tab"]');
    if (mediaMulti) {
      mediaMulti.addEventListener('change', async () => {
        const files = Array.from(mediaMulti.files || []);
        let added = 0;
        for (const f of files) {
          try {
            await ingestFileToMedia(f, 'card');
            added++;
          } catch (err) {
            ctx.toast(err.message);
          }
        }
        if (added > 0) {
          ctx.toast(`${added} gambar ditambahkan ke Media Library.`);
          renderDrawer();
        }
      });
    }

    // Media tab quick actions
    body.querySelectorAll('[data-set-hero-media]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ctx.getData().hero.image = btn.getAttribute('data-set-hero-media');
        ctx.saveDraft();
        ctx.render();
        ctx.toast('Foto Hero diperbarui!');
      });
    });
    body.querySelectorAll('[data-set-logo-media]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ctx.getData().brand.logoUrl = btn.getAttribute('data-set-logo-media');
        ctx.saveDraft();
        ctx.render();
        ctx.toast('Logo brand diperbarui!');
      });
    });
    body.querySelectorAll('[data-del-media]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await deleteMediaItem(btn.getAttribute('data-del-media'));
        renderDrawer();
        ctx.toast('Item dihapus dari Media Library.');
      });
    });

    // Multi-file upload client logos
    const clientsMulti = body.querySelector('[data-upload-clients-multi="1"]');
    if (clientsMulti) {
      clientsMulti.addEventListener('change', async () => {
        await addMultipleClientLogos(clientsMulti.files);
      });
    }

    const addClient = document.getElementById('cms-add-client');
    if (addClient) addClient.addEventListener('click', () => {
      if (!Array.isArray(ctx.getData().clientLogos)) ctx.getData().clientLogos = [];
      ctx.getData().clientLogos.push({
        id: `client-${Date.now().toString(36)}`,
        name: `Client Partner ${ctx.getData().clientLogos.length + 1}`,
        logo: '',
        url: ''
      });
      ctx.saveDraft();
      ctx.render();
      enableInlineEditing();
      renderDrawer();
    });

    body.querySelectorAll('[data-del-client]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ctx.getData().clientLogos.splice(Number(btn.getAttribute('data-del-client')), 1);
        ctx.saveDraft();
        ctx.render();
        enableInlineEditing();
        renderDrawer();
        ctx.toast('Logo klien dihapus.');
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
    loadMediaItems();

    document.addEventListener('click', onInlineClick, true);
    document.addEventListener('blur', onInlineBlur, true);
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('dragleave', onDragLeave);
    document.addEventListener('drop', onDrop);

    const globalImgInput = document.getElementById('global-inline-img-input');
    if (globalImgInput) {
      globalImgInput.addEventListener('change', async () => {
        const files = globalImgInput.files;
        if (!files || files.length === 0 || !pendingInlineTarget) return;
        const target = pendingInlineTarget;
        pendingInlineTarget = null;
        if (target.mode === 'clients-multi') {
          await addMultipleClientLogos(files);
        } else {
          await applyFileToPath(files[0], target.path, target.kind);
        }
      });
    }

    document.getElementById('pin-form')?.addEventListener('submit', submitPin);
    document.getElementById('pin-cancel')?.addEventListener('click', closePinPrompt);

    document.getElementById('media-picker-close')?.addEventListener('click', closeMediaPicker);
    document.getElementById('media-picker-modal')?.addEventListener('click', (e) => {
      if (e.target.id === 'media-picker-modal') closeMediaPicker();
    });

    document.getElementById('dock-open-cms')?.addEventListener('click', () => openDrawer('promos'));
    document.getElementById('dock-open-media')?.addEventListener('click', () => openDrawer('media'));
    document.getElementById('dock-open-clients')?.addEventListener('click', () => openDrawer('clients'));
    document.getElementById('dock-open-brand')?.addEventListener('click', () => openDrawer('brand'));
    document.getElementById('dock-export')?.addEventListener('click', downloadJson);
    document.getElementById('dock-exit')?.addEventListener('click', () => {
      setEditMode(false);
      ctx.toast('Keluar dari Edit Mode. Perubahan draft tetap aman.');
    });

    document.getElementById('cms-close')?.addEventListener('click', closeDrawer);
    document.getElementById('cms-backdrop')?.addEventListener('click', closeDrawer);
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
    openPinPrompt,
    checkAdminHash,
    enableInlineEditing,
    isEditMode: () => editMode
  };
})();
