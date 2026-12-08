/**
 * router.js
 * Hash-based SPA Router tanpa full page reload.
 * Mendukung query parameters pada hash (misal: #/tv?screen=lobby&preview=1),
 * route guard untuk halaman admin, serta pembersihan resource (cleanup) otomatis
 * saat berpindah halaman untuk mencegah memory leak & duplikasi timer.
 */

export class HashRouter {
  constructor({ mountEl, routes, defaultRoute = '/tv', beforeEach = null, onError = null }) {
    this.mountEl = mountEl;
    this.routes = routes;
    this.defaultRoute = defaultRoute;
    this.beforeEach = beforeEach;
    this.onError = onError;
    this.currentCleanup = null;
    this.currentRoute = null;
    this._onHashChange = this._handleHashChange.bind(this);
  }

  start() {
    window.addEventListener('hashchange', this._onHashChange);
    if (!window.location.hash || window.location.hash === '#') {
      this.navigate(this.defaultRoute, {}, true);
    } else {
      this._handleHashChange();
    }
  }

  stop() {
    window.removeEventListener('hashchange', this._onHashChange);
    this._runCleanup();
  }

  parseHash(rawHash = window.location.hash) {
    let cleaned = (rawHash || '').replace(/^#/, '');
    if (!cleaned || cleaned === '/') {
      cleaned = this.defaultRoute;
    }
    const [pathPart, queryPart = ''] = cleaned.split('?');
    const normalizedPath = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
    const params = {};
    if (queryPart) {
      const usp = new URLSearchParams(queryPart);
      for (const [k, v] of usp.entries()) {
        params[k] = v;
      }
    }
    return { path: normalizedPath, params, fullHash: `#${cleaned}` };
  }

  navigate(path, params = {}, replace = false) {
    const usp = new URLSearchParams();
    Object.entries(params || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== '') usp.set(k, String(v));
    });
    const qs = usp.toString();
    const targetHash = `#${path}${qs ? `?${qs}` : ''}`;

    if (window.location.hash === targetHash) {
      this._handleHashChange();
      return;
    }

    if (replace) {
      window.location.replace(targetHash);
    } else {
      window.location.hash = targetHash;
    }
  }

  _runCleanup() {
    if (typeof this.currentCleanup === 'function') {
      try {
        this.currentCleanup();
      } catch (err) {
        console.error('[Router] Gagal membersihkan halaman sebelumnya:', err);
      }
    }
    this.currentCleanup = null;
    // Pastikan modal tertutup saat berpindah route
    const modalRoot = document.getElementById('modal-root');
    if (modalRoot) modalRoot.textContent = '';
  }

  async _handleHashChange() {
    const parsed = this.parseHash();

    if (typeof this.beforeEach === 'function') {
      const redirect = this.beforeEach(parsed);
      if (redirect && redirect.path) {
        this.navigate(redirect.path, redirect.params || {}, true);
        return;
      }
    }

    const handler = this.routes[parsed.path] || this.routes[this.defaultRoute];
    if (!handler) return;

    this._runCleanup();
    this.currentRoute = parsed;

    // Atur class body khusus mode TV
    const isTv = parsed.path === '/tv';
    document.body.classList.toggle('tv-mode-active', isTv);

    try {
      this.mountEl.textContent = '';
      const cleanup = await handler({
        mountEl: this.mountEl,
        route: parsed,
        router: this
      });
      if (typeof cleanup === 'function') {
        this.currentCleanup = cleanup;
      }
    } catch (err) {
      console.error('[Router] Error saat merender route:', parsed.path, err);
      if (typeof this.onError === 'function') {
        this.onError(err, parsed);
      }
    }
  }
}
