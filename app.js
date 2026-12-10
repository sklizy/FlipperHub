/* FlipperHub — local .fap library + Flipper Zero SD browser over WebSerial. */
(() => {
  'use strict';

  const $ = (sel, root = document) => root.querySelector(sel);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const els = {
    grid: $('#grid'),
    empty: $('#empty'),
    drop: $('#drop'),
    search: $('#search'),
    fileInput: $('#fileInput'),
    toast: $('#toast'),
    statApps: $('#statApps'),
    statSize: $('#statSize'),
    statUpdates: $('#statUpdates'),
    led: $('#led'),
    ledTop: $('#ledTop'),
    connectLabel: $('#connectLabel'),
    connectTop: $('#connectTop'),
    deviceStatus: $('#deviceStatus'),
    deviceInfo: $('#deviceInfo'),
    deviceHint: $('#deviceHint'),
    crumb: $('#crumb'),
    files: $('#files'),
    refreshBtn: $('#refreshBtn'),
    spot: $('#spot'),
  };

  /* ---------------- toast ---------------- */
  let toastTimer;
  function toast(msg, bad = false) {
    els.toast.textContent = msg;
    els.toast.classList.toggle('bad', bad);
    els.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2600);
  }

  /* ---------------- storage (IndexedDB) ---------------- */
  const DB_NAME = 'flipperhub';
  const STORE = 'apps';
  let dbp = null;

  function db() {
    if (!dbp) {
      dbp = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 2);
        req.onupgradeneeded = () => {
          const d = req.result;
          if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE, { keyPath: 'id' });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return dbp;
  }

  async function store(mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const tx = d.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      tx.onerror = () => reject(tx.error);
    });
  }

  const allApps = () => store('readonly', (s) => s.getAll());
  const putApp = (app) => store('readwrite', (s) => s.put(app));
  const delApp = (id) => store('readwrite', (s) => s.delete(id));

  /* ---------------- helpers ---------------- */
  const fmtSize = (b) => {
    if (!b) return '0 KB';
    if (b < 1024) return b + ' B';
    if (b < 1024 * 1024) return Math.round(b / 1024) + ' KB';
    return (b / 1024 / 1024).toFixed(1) + ' MB';
  };

  const fmtWhen = (ts) => {
    const s = Math.max(1, Math.round((Date.now() - ts) / 1000));
    if (s < 60) return 'just now';
    const m = Math.round(s / 60);
    if (m < 60) return m + 'm ago';
    const h = Math.round(m / 60);
    if (h < 24) return h + 'h ago';
    const d = Math.round(h / 24);
    if (d < 31) return d + 'd ago';
    return new Date(ts).toLocaleDateString();
  };

  const esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function baseName(fileName) {
    return fileName
      .replace(/\.fap$/i, '')
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'Untitled app';
  }

  function bumpVersion(v) {
    const parts = String(v || '1.0').split('.');
    if (!parts.every((p) => /^\d+$/.test(p)) || !parts.length) return '1.1';
    const last = parts.length - 1;
    parts[last] = String(Number(parts[last]) + 1);
    return parts.join('.');
  }

  /* ---------------- state + render ---------------- */
  let apps = [];
  let query = '';

  async function refresh() {
    try {
      apps = (await allApps()).sort((a, b) => b.updated - a.updated);
    } catch (e) {
      apps = [];
      toast('Could not read local storage', true);
    }
    render();
  }

  function render() {
    const q = query.trim().toLowerCase();
    const list = q ? apps.filter((a) => a.name.toLowerCase().includes(q)) : apps;
    els.grid.innerHTML = list
      .map((a, i) => cardHTML(a, i))
      .join('');
    els.empty.hidden = apps.length > 0;

    const size = apps.reduce((n, a) => n + (a.size || 0), 0);
    const updates = apps.reduce((n, a) => n + (a.updates || 0), 0);
    els.statApps.textContent = apps.length;
    els.statSize.textContent = fmtSize(size);
    els.statUpdates.textContent = updates;
  }

  function cardHTML(a, i) {
    const letter = (a.name.match(/[a-z0-9]/i) || ['#'])[0];
    return `
      <article class="card" style="animation-delay:${Math.min(i * 35, 280)}ms">
        <div class="card-top">
          <div class="tile" aria-hidden="true">${esc(letter)}</div>
          <div style="min-width:0">
            <div class="card-name" title="${esc(a.name)}">${esc(a.name)}</div>
            <div class="card-meta">v${esc(a.version)} · ${fmtSize(a.size)} · ${fmtWhen(a.updated)}</div>
          </div>
          ${a.updates ? `<span class="badge">×${a.updates}</span>` : ''}
        </div>
        <div class="card-foot">
          <button class="mini" data-act="update" data-id="${esc(a.id)}">Update</button>
          <button class="mini" data-act="save" data-id="${esc(a.id)}">Save</button>
          <button class="mini danger" data-act="delete" data-id="${esc(a.id)}">Delete</button>
        </div>
      </article>`;
  }

  /* ---------------- add / update ---------------- */
  let updateTarget = null;

  function pickFiles(target = null) {
    updateTarget = target;
    els.fileInput.value = '';
    els.fileInput.click();
  }

  els.fileInput.addEventListener('change', () => {
    const files = [...els.fileInput.files];
    if (files.length) handleFiles(files, updateTarget);
    updateTarget = null;
  });

  async function handleFiles(files, targetId) {
    const faps = files.filter((f) => /\.fap$/i.test(f.name));
    if (!faps.length) {
      toast('Choose a .fap file', true);
      return;
    }

    let added = 0;
    let updated = 0;

    for (const file of faps) {
      if (targetId) {
        const app = apps.find((a) => a.id === targetId);
        if (!app) continue;
        app.blob = file;
        app.size = file.size;
        app.filename = file.name;
        app.version = bumpVersion(app.version);
        app.updated = Date.now();
        app.updates = (app.updates || 0) + 1;
        await putApp(app);
        updated++;
        continue;
      }

      const name = baseName(file.name);
      const existing = apps.find((a) => a.name.toLowerCase() === name.toLowerCase());
      if (existing) {
        existing.blob = file;
        existing.size = file.size;
        existing.filename = file.name;
        existing.version = bumpVersion(existing.version);
        existing.updated = Date.now();
        existing.updates = (existing.updates || 0) + 1;
        await putApp(existing);
        updated++;
      } else {
        await putApp({
          id: (crypto.randomUUID && crypto.randomUUID()) || String(Date.now() + Math.random()),
          name,
          filename: file.name,
          version: '1.0',
          size: file.size,
          updated: Date.now(),
          updates: 0,
          blob: file,
        });
        added++;
      }
    }

    await refresh();
    if (added && updated) toast(`Added ${added}, updated ${updated}`);
    else if (added) toast(added === 1 ? 'App added' : `${added} apps added`);
    else if (updated) toast(updated === 1 ? 'App updated' : `${updated} apps updated`);
  }

  /* ---------------- card actions ---------------- */
  els.grid.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    const id = btn.dataset.id;
    const app = apps.find((a) => a.id === id);
    if (!app) return;

    if (btn.dataset.act === 'update') {
      pickFiles(id);
    } else if (btn.dataset.act === 'save') {
      const url = URL.createObjectURL(app.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = app.filename || app.name + '.fap';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast('Saved to your downloads');
    } else if (btn.dataset.act === 'delete') {
      await delApp(id);
      await refresh();
      toast('App removed');
    }
  });

  /* ---------------- search ---------------- */
  els.search.addEventListener('input', () => {
    query = els.search.value;
    render();
  });

  /* ---------------- drag + drop ---------------- */
  ['dragenter', 'dragover'].forEach((ev) =>
    els.drop.addEventListener(ev, (e) => {
      e.preventDefault();
      els.drop.classList.add('over');
    })
  );
  ['dragleave', 'drop'].forEach((ev) =>
    els.drop.addEventListener(ev, (e) => {
      e.preventDefault();
      if (ev === 'dragleave' && els.drop.contains(e.relatedTarget)) return;
      els.drop.classList.remove('over');
    })
  );
  els.drop.addEventListener('drop', (e) => {
    const files = [...(e.dataTransfer?.files || [])];
    if (files.length) handleFiles(files, null);
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', (e) => e.preventDefault());

  $('#heroAdd').addEventListener('click', () => pickFiles());
  $('#libAdd').addEventListener('click', () => pickFiles());

  /* ---------------- reveal on scroll ---------------- */
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) {
          en.target.classList.add('in');
          io.unobserve(en.target);
        }
      });
    },
    { threshold: 0.08 }
  );
  document.querySelectorAll('.panel').forEach((p) => io.observe(p));

  /* ---------------- cursor glow ---------------- */
  let raf = 0;
  window.addEventListener('pointermove', (e) => {
    if (raf) return;
    raf = requestAnimationFrame(() => {
      els.spot.style.setProperty('--x', e.clientX + 'px');
      els.spot.style.setProperty('--y', e.clientY + 'px');
      raf = 0;
    });
  });

  /* ---------------- Flipper serial (CLI) ---------------- */
  const flipper = {
    port: null,
    writer: null,
    reader: null,
    buf: '',
    live: false,
    path: '/ext/apps',

    async connect() {
      if (!('serial' in navigator)) {
        toast('This browser cannot open USB ports. Use Chrome or Edge', true);
        return false;
      }
      try {
        this.port = await navigator.serial.requestPort();
        await this.port.open({ baudRate: 115200 });
      } catch (err) {
        const msg = err && err.name === 'NotFoundError' ? 'No device selected' : 'Could not open the port';
        toast(msg, true);
        els.deviceStatus.textContent = 'Not connected';
        if (this.port) {
          try { await this.port.close(); } catch (e) {}
          this.port = null;
        }
        return false;
      }
      this.writer = this.port.writable.getWriter();
      this.buf = '';
      this.live = true;
      this.readLoop();
      setConnected(true);
      await sleep(400);
      this.buf = '';
      await this.cmd('', 2500).catch(() => '');
      let info = '';
      try {
        const out = await this.cmd('device_info', 3000);
        info = (out.match(/firmware[^\n]*/i) || out.split('\n').find((l) => l.trim()) || '').trim();
      } catch (e) {
        info = '';
      }
      els.deviceInfo.textContent = info.slice(0, 48);
      toast('Flipper connected');
      await loadDir(this.path);
      return true;
    },

    async readLoop() {
      const dec = new TextDecoder();
      while (this.live && this.port && this.port.readable) {
        const reader = this.port.readable.getReader();
        this.reader = reader;
        try {
          for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            this.buf += dec.decode(value, { stream: true });
            if (this.buf.length > 400000) this.buf = this.buf.slice(-80000);
          }
        } catch (e) {
          /* port closed or removed */
        } finally {
          try { reader.releaseLock(); } catch (e) {}
        }
        if (!this.live || !this.port || !this.port.readable) break;
        await sleep(120);
        if (!this.port.readable) break;
        break;
      }
      if (this.live) setConnected(false);
    },

    clean(text, sent) {
      let out = text
        .replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '')
        .replace(/\r/g, '');
      const lines = out.split('\n');
      const kept = lines.filter((line) => {
        const t = line.trim();
        if (!t) return false;
        if (sent && t === sent.trim()) return false;
        if (/^>:\s*$/.test(t)) return false;
        if (/^Welcome to the Flipper Zero CLI/i.test(t)) return false;
        return true;
      });
      return kept.join('\n');
    },

    async cmd(line, timeout = 6000) {
      if (!this.writer) throw new Error('No device');
      this.buf = '';
      await this.writer.write(new TextEncoder().encode(line + '\r'));
      const start = Date.now();
      while (Date.now() - start < timeout) {
        if (/>:\s*$/.test(this.buf.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, ''))) {
          return this.clean(this.buf, line);
        }
        await sleep(60);
      }
      const out = this.clean(this.buf, line);
      if (!out) throw new Error('No answer from the device');
      return out;
    },

    async disconnect() {
      this.live = false;
      try { await this.reader?.cancel(); } catch (e) {}
      try { await this.writer?.close(); } catch (e) {}
      try { await this.port?.close(); } catch (e) {}
      this.port = null;
      this.writer = null;
      this.reader = null;
      this.buf = '';
      setConnected(false);
      els.deviceInfo.textContent = '';
    },
  };

  function setConnected(on) {
    els.led.classList.toggle('is-live', on);
    els.ledTop.classList.toggle('is-live', on);
    els.connectTop.classList.toggle('is-live', on);
    els.connectTop.classList.toggle('btn-primary', !on);
    els.connectLabel.textContent = on ? 'Disconnect' : 'Connect';
    els.deviceStatus.textContent = on ? 'Connected' : 'Not connected';
    els.refreshBtn.disabled = !on;
    $('#heroConnect').textContent = on ? 'Disconnect' : 'Connect Flipper';
    if (!on) {
      els.files.innerHTML = '<li class="blank">No device</li>';
      els.crumb.textContent = '/ext/apps';
    }
  }

  async function toggleConnect() {
    if (flipper.live) {
      await flipper.disconnect();
      toast('Device disconnected');
      return;
    }
    els.deviceStatus.textContent = 'Connecting…';
    const ok = await flipper.connect();
    if (!ok) setConnected(false);
  }

  els.connectTop.addEventListener('click', toggleConnect);
  $('#heroConnect').addEventListener('click', toggleConnect);
  els.refreshBtn.addEventListener('click', () => loadDir(flipper.path));

  function parseRows(text) {
    const rows = [];
    for (const line of text.split('\n')) {
      const m = line.trim().match(/^\[([FD])\]\s*(.+)$/);
      if (!m) continue;
      let name = m[2].trim();
      let size = null;
      const p = name.match(/^(.*?)\s+\((\d+)\s*b?\)$/i);
      if (p) {
        name = p[1].trim();
        size = Number(p[2]);
      } else {
        const n = name.match(/^(.*\S)\s+(\d+)\s*b$/i);
        if (n) {
          name = n[1].trim();
          size = Number(n[2]);
        }
      }
      if (!name) continue;
      rows.push({ dir: m[1] === 'D', name, size });
    }
    return rows;
  }

  async function loadDir(path) {
    if (!flipper.live) return;
    flipper.path = path;
    els.crumb.textContent = path;
    els.files.innerHTML = '<li class="blank">Reading…</li>';
    try {
      const out = await flipper.cmd(`storage list "${path}"`, 8000);
      const rows = parseRows(out).sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
      els.files.innerHTML = '';
      if (!rows.length) {
        els.files.innerHTML = '<li class="blank">Empty folder</li>';
        return;
      }
      const up = document.createElement('li');
      if (path !== '/ext/apps' && path.startsWith('/')) {
        up.className = 'dir';
        up.innerHTML = '<span class="ico"></span><span class="name">..</span>';
        up.querySelector('.name').addEventListener('click', () => loadDir(parentPath(path)));
        els.files.appendChild(up);
      }
      for (const row of rows) {
        const li = document.createElement('li');
        li.className = row.dir ? 'dir' : 'file';
        const full = (path === '/' ? '' : path) + '/' + row.name;
        li.innerHTML =
          '<span class="ico"></span>' +
          `<span class="name"></span>` +
          (row.size != null ? `<span class="size">${fmtSize(row.size)}</span>` : '') +
          '<button class="mini danger" type="button">Delete</button>';
        li.querySelector('.name').textContent = row.name;
        li.querySelector('.name').title = full;
        if (row.dir) {
          li.querySelector('.name').addEventListener('click', () => loadDir(full));
        } else {
          li.querySelector('.mini').addEventListener('click', async () => {
            li.querySelector('.mini').disabled = true;
            try {
              await flipper.cmd(`storage remove "${full}"`, 6000);
              toast('Deleted ' + row.name);
              await loadDir(path);
            } catch (e) {
              toast('Delete failed', true);
              li.querySelector('.mini').disabled = false;
            }
          });
        }
        els.files.appendChild(li);
      }
    } catch (e) {
      els.files.innerHTML = '<li class="blank">Could not read this folder</li>';
    }
  }

  const parentPath = (p) => {
    const parts = p.split('/').filter(Boolean);
    parts.pop();
    return '/' + parts.join('/');
  };

  if ('serial' in navigator) {
    navigator.serial.addEventListener('disconnect', () => {
      if (flipper.live) {
        flipper.disconnect();
        toast('Flipper disconnected', true);
      }
    });
  }

  /* ---------------- boot ---------------- */
  setConnected(false);
  refresh();
})();
