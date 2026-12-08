/**
 * news.js
 * Integrasi berita resmi dari WordPress REST API https://itpln.ac.id/wp-json/wp/v2/posts
 * dengan sanitasi teks aman (tanpa innerHTML) dan fallback otomatis ke berita manual
 * dari ./data/content.json apabila API diblokir CORS, offline, atau gagal merespons.
 */

import { formatDateStrIndo, isSafeMediaUrl, stripHtmlToText } from './utils.js';

const DEFAULT_FALLBACK_IMG = './assets/images/news-placeholder.svg';

/**
 * Memetakan berita manual dari content.json ke format standar aplikasi.
 */
export function normalizeManualNews(manualNewsList = []) {
  return (manualNewsList || [])
    .filter((n) => n && n.active !== false)
    .map((n) => ({
      id: n.id,
      title: n.title || 'Berita Kampus ITPLN',
      date: n.date || '',
      dateFormatted: formatDateStrIndo(n.date),
      summary: n.summary || '',
      image: isSafeMediaUrl(n.image) ? n.image : DEFAULT_FALLBACK_IMG,
      url: isSafeMediaUrl(n.url) ? n.url : 'https://itpln.ac.id/news.html/',
      category: n.category || 'Berita Kampus',
      source: 'manual',
      isDemo: Boolean(n.isDemo)
    }));
}

/**
 * Mengambil berita terbaru dari WordPress REST API ITPLN.
 * Menggunakan timeout AbortController agar tidak menggantung jika koneksi lambat.
 */
export async function fetchWordPressNews({
  endpoint = 'https://itpln.ac.id/wp-json/wp/v2/posts',
  limit = 6,
  timeoutMs = 10000,
  externalSignal = null
} = {}) {
  if (!isSafeMediaUrl(endpoint)) {
    throw new Error('Endpoint WordPress API tidak valid.');
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const safeLimit = Math.max(1, Math.min(12, Number(limit) || 6));
    const sep = endpoint.includes('?') ? '&' : '?';
    const url = `${endpoint}${sep}per_page=${safeLimit}&_embed=1`;

    const res = await fetch(url, {
      method: 'GET',
      mode: 'cors',
      cache: 'no-store',
      signal: controller.signal
    });

    if (!res.ok) {
      throw new Error(`WP REST API HTTP ${res.status}`);
    }

    const posts = await res.json();
    if (!Array.isArray(posts) || posts.length === 0) {
      throw new Error('WP REST API mengembalikan daftar kosong.');
    }

    return posts.map((post) => {
      const embeddedMedia = post?._embedded?.['wp:featuredmedia']?.[0]?.source_url || '';
      const dateIso = typeof post?.date === 'string' ? post.date.slice(0, 10) : '';
      const rawTitle = post?.title?.rendered || 'Berita ITPLN';
      const rawExcerpt = post?.excerpt?.rendered || '';

      return {
        id: `wp-${post.id}`,
        title: stripHtmlToText(rawTitle),
        date: dateIso,
        dateFormatted: formatDateStrIndo(dateIso),
        summary: stripHtmlToText(rawExcerpt),
        image: isSafeMediaUrl(embeddedMedia) ? embeddedMedia : DEFAULT_FALLBACK_IMG,
        url: isSafeMediaUrl(post?.link) ? post.link : 'https://itpln.ac.id/news.html/',
        category: 'Berita Resmi ITPLN',
        source: 'wordpress',
        isDemo: false
      };
    });
  } finally {
    window.clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
  }
}

/**
 * Manager berita untuk TV: mencoba WP API bila diaktifkan, otomatis fallback ke berita manual,
 * serta melakukan refresh berkala tanpa mengganggu tampilan.
 */
export class NewsFeedManager {
  constructor({ newsSettings = {}, manualNews = [], onUpdate = null }) {
    this.newsSettings = newsSettings;
    this.manualNews = manualNews;
    this.onUpdate = onUpdate;
    this.items = normalizeManualNews(manualNews);
    this.activeSource = 'manual';
    this.lastError = null;
    this.refreshTimer = null;
    this.abortCtrl = null;
    this.destroyed = false;
  }

  async start() {
    await this.refresh();
    const minutes = Math.max(5, Number(this.newsSettings?.refreshIntervalMinutes || 15));
    this.refreshTimer = window.setInterval(() => {
      this.refresh();
    }, minutes * 60 * 1000);
  }

  updateConfig({ newsSettings, manualNews }) {
    this.newsSettings = newsSettings || this.newsSettings;
    this.manualNews = manualNews || [];
    if (this.activeSource === 'manual' || !this.newsSettings?.enableWpApi) {
      this.items = normalizeManualNews(this.manualNews);
      if (typeof this.onUpdate === 'function') this.onUpdate(this.items, this.activeSource);
    }
  }

  async refresh() {
    if (this.destroyed) return this.items;
    const fallbackItems = normalizeManualNews(this.manualNews);

    if (!this.newsSettings?.enableWpApi) {
      this.items = fallbackItems;
      this.activeSource = 'manual';
      this.lastError = null;
      if (typeof this.onUpdate === 'function') this.onUpdate(this.items, this.activeSource);
      return this.items;
    }

    try {
      if (this.abortCtrl) this.abortCtrl.abort();
      this.abortCtrl = new AbortController();
      const wpItems = await fetchWordPressNews({
        endpoint: this.newsSettings.wpApiEndpoint || 'https://itpln.ac.id/wp-json/wp/v2/posts',
        limit: this.newsSettings.limit || 6,
        externalSignal: this.abortCtrl.signal
      });
      if (this.destroyed) return this.items;
      this.items = wpItems;
      this.activeSource = 'wordpress';
      this.lastError = null;
    } catch (err) {
      if (this.destroyed) return this.items;
      this.items = fallbackItems;
      this.activeSource = 'manual';
      this.lastError = err?.message || 'Gagal memuat WP API';
    }

    if (typeof this.onUpdate === 'function') {
      this.onUpdate(this.items, this.activeSource);
    }
    return this.items;
  }

  getItems() {
    return this.items;
  }

  destroy() {
    this.destroyed = true;
    if (this.abortCtrl) this.abortCtrl.abort();
    if (this.refreshTimer) window.clearInterval(this.refreshTimer);
    this.refreshTimer = null;
  }
}
