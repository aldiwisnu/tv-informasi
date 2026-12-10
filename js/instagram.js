/**
 * instagram.js
 * Modul Postingan Instagram (@itpln) — Reels & Feed untuk TV Informasi Kampus ITPLN 2.0:
 * Mendukung 3 mode 100% static (tanpa backend/proxy/Meta API secret):
 *   1. Reels Instagram (Video MP4 lokal/GitHub atau YouTube Shorts) -> Autoplay Muted Loop 100% pasti tampil!
 *   2. Feed Instagram (Foto Tunggal atau Carousel Multi-Foto + Caption) -> Tajam, anti-blokir Meta!
 *   3. Embed URL Instagram (instagram.com/p/... atau /reel/...) -> Opsional (catatan: Meta menonaktifkan autoplay Reels & dapat memblokir iframe dengan X-Frame-Options).
 */

import { buildYouTubeEmbedUrl, createIcon, el, formatDateStrIndo, isSafeMediaUrl } from './utils.js';

const DEFAULT_IG_HANDLE = '@itpln';
const DEFAULT_IG_AVATAR = './assets/images/logo-itpln-icon.png';
const DEFAULT_IG_IMAGE = './assets/images/bg-gedung-itpln.jpg';

/**
 * Mengekstrak URL embed resmi Instagram dari berbagai format tautan publik:
 * - https://www.instagram.com/p/<CODE>/
 * - https://www.instagram.com/reel/<CODE>/
 * - https://www.instagram.com/reels/<CODE>/
 * - https://www.instagram.com/itpln/p/<CODE>/
 * - https://www.instagram.com/itpln/reel/<CODE>/
 */
export function extractInstagramEmbedUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    const host = u.hostname.toLowerCase();
    if (host !== 'instagram.com' && host !== 'www.instagram.com' && host !== 'm.instagram.com') return null;
    // Terima format langsung (/p/CODE, /reel/CODE, /reels/CODE, /tv/CODE) maupun dengan prefix username (/itpln/reel/CODE)
    const match = u.pathname.match(/^\/(?:[A-Za-z0-9._]+\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]{5,40})\/?/i);
    if (!match) return null;
    let kind = match[1].toLowerCase();
    if (kind === 'reels') kind = 'reel';
    const code = match[2];
    return `https://www.instagram.com/${kind}/${code}/embed/`;
  } catch {
    return null;
  }
}

/**
 * Memilih postingan Instagram aktif yang dikonfigurasi admin.
 * Jika belum ada postingan khusus, membuat kartu highlight @itpln dari berita/poster kampus aktif
 * agar panel Instagram selalu tampil informatif dan tidak pernah kosong.
 */
export function selectActiveInstagramPosts(posts = [], fallbackNews = [], fallbackMedia = []) {
  const configured = (Array.isArray(posts) ? posts : [])
    .filter((p) => p && p.active !== false && (p.caption || p.title || p.image || p.videoUrl || p.postUrl))
    .sort((a, b) => {
      const oa = Number(a.order ?? 999);
      const ob = Number(b.order ?? 999);
      if (oa !== ob) return oa - ob;
      return String(b.date || '').localeCompare(String(a.date || ''));
    });

  if (configured.length > 0) {
    return { items: configured, isFallback: false };
  }

  // Fallback otomatis dari visual kampus / berita terbaru agar panel @itpln langsung hidup
  const derived = [];
  const usableNews = (Array.isArray(fallbackNews) ? fallbackNews : []).slice(0, 3);
  usableNews.forEach((n, idx) => {
    derived.push({
      id: `ig-auto-nws-${idx}`,
      handle: DEFAULT_IG_HANDLE,
      displayMode: 'card',
      title: n.title || 'Highlight Kampus ITPLN',
      caption: `${n.title || ''}${n.summary ? ' — ' + n.summary : ''} #ITPLN #KampusEnergi #InstitutTeknologiPLN`,
      image: isSafeMediaUrl(n.image) ? n.image : DEFAULT_IG_IMAGE,
      date: n.date || '',
      dateFormatted: n.dateFormatted || '',
      category: 'Highlight @itpln',
      postUrl: 'https://www.instagram.com/itpln/',
      active: true,
      _autoFallback: true
    });
  });

  if (derived.length < 2) {
    const usablePosters = (Array.isArray(fallbackMedia) ? fallbackMedia : [])
      .filter((m) => m && m.active !== false && (m.type === 'poster' || m.type === 'image' || m.type === 'achievement') && isSafeMediaUrl(m.url))
      .slice(0, 2);
    usablePosters.forEach((m, idx) => {
      derived.push({
        id: `ig-auto-med-${idx}`,
        handle: DEFAULT_IG_HANDLE,
        displayMode: 'card',
        title: m.title || 'Publikasi Resmi ITPLN',
        caption: `${m.title || 'Informasi Resmi Kampus'}${m.subtitle ? ' — ' + m.subtitle : ''} • Ikuti informasi terkini kampus di Instagram @itpln. #ITPLN #MenaraPLN`,
        image: m.url,
        date: m.startDate || '',
        category: m.category || 'Publikasi @itpln',
        postUrl: 'https://www.instagram.com/itpln/',
        active: true,
        _autoFallback: true
      });
    });
  }

  if (derived.length === 0) {
    derived.push({
      id: 'ig-default-profile',
      handle: DEFAULT_IG_HANDLE,
      displayMode: 'card',
      title: 'Official Instagram Institut Teknologi PLN',
      caption: 'Ikuti kabar terbaru kegiatan kampus, prestasi mahasiswa, seminar, dan penerimaan mahasiswa baru melalui akun resmi @itpln. #ITPLN #KampusEnergi #PLNGroup',
      image: DEFAULT_IG_IMAGE,
      date: '',
      category: 'Akun Resmi',
      postUrl: 'https://www.instagram.com/itpln/',
      active: true,
      _autoFallback: true
    });
  }

  return { items: derived, isFallback: true };
}

function renderCaptionWithHashtags(captionText) {
  const container = el('p', { className: 'tv-ig-caption-text' });
  const text = String(captionText || '').trim();
  if (!text) return container;
  const tokens = text.split(/(#[A-Za-z0-9_]+|@[A-Za-z0-9._]+)/g);
  tokens.forEach((tok) => {
    if (!tok) return;
    if (tok.startsWith('#') || tok.startsWith('@')) {
      container.appendChild(el('span', { className: 'tv-ig-tag', text: tok }));
    } else {
      container.appendChild(document.createTextNode(tok));
    }
  });
  return container;
}

function buildAvatarNode() {
  const avatar = el('img', {
    src: DEFAULT_IG_AVATAR,
    alt: 'ITPLN',
    className: 'tv-ig-avatar-img'
  });
  avatar.addEventListener('error', () => {
    if (!avatar.src.endsWith('logo-itpln.png')) avatar.src = './assets/images/logo-itpln.png';
  });
  return el('div', { className: 'tv-ig-avatar-ring' }, avatar);
}

/**
 * Mengumpulkan daftar gambar untuk Feed Foto / Carousel.
 */
function getFeedImagesList(post) {
  const urls = [];
  if (post?.image && isSafeMediaUrl(post.image)) urls.push(post.image);
  if (Array.isArray(post?.images)) {
    post.images.forEach((u) => {
      if (u && isSafeMediaUrl(u) && !urls.includes(u)) urls.push(u);
    });
  }
  return urls.length > 0 ? urls : [DEFAULT_IG_IMAGE];
}

/**
 * Membangun satu kartu postingan Instagram:
 * - Mode 'reel'  : Video MP4 lokal/URL atau YouTube Shorts (autoplay muted loop — 100% pasti jalan di TV!)
 * - Mode 'embed' : Iframe embed resmi instagram.com (opsional)
 * - Mode 'card'  : Feed Foto / Carousel Instagram (default, tajam & anti blokir)
 *
 * Mengembalikan { node, cleanup } (atau langsung DOM node jika dipanggil dengan returnCleanup = false).
 */
export function buildInstagramPostCard(post, { compact = false, returnCleanup = false } = {}) {
  const handle = (post?.handle || DEFAULT_IG_HANDLE).trim() || DEFAULT_IG_HANDLE;
  const dateLabel = post?.dateFormatted || (post?.date ? formatDateStrIndo(post.date) : 'Instagram Resmi');
  const cleanups = [];

  const finish = (node) => (returnCleanup ? { node, cleanup: () => cleanups.forEach((fn) => fn()) } : node);

  // --- MODE 1: REELS (MP4 / YOUTUBE SHORTS AUTOPLAY MUTED) ---
  if (post?.displayMode === 'reel') {
    const rawVideo = (post.videoUrl || post.postUrl || '').trim();
    const ytEmbed = buildYouTubeEmbedUrl(rawVideo, { loop: true, muted: true, enableJsApi: true });
    let mediaNode;

    if (ytEmbed) {
      mediaNode = el('iframe', {
        src: ytEmbed,
        className: 'tv-ig-reel-iframe',
        title: post.title || `Reels ${handle}`,
        allow: 'autoplay; encrypted-media; picture-in-picture',
        referrerpolicy: 'strict-origin-when-cross-origin'
      });
    } else if (rawVideo && isSafeMediaUrl(rawVideo)) {
      const video = el('video', {
        src: rawVideo,
        poster: isSafeMediaUrl(post.image) ? post.image : undefined,
        className: 'tv-ig-reel-video',
        autoplay: true,
        muted: true,
        loop: true,
        playsinline: true
      });
      video.muted = true;
      video.defaultMuted = true;
      video.play?.().catch(() => {});
      video.addEventListener('error', () => {
        // Fallback aman ke poster/foto jika file MP4 gagal dimuat
        const fallbackImg = el('img', {
          src: isSafeMediaUrl(post.image) ? post.image : DEFAULT_IG_IMAGE,
          alt: post.title || 'Reels ITPLN',
          className: 'tv-ig-photo-img'
        });
        video.replaceWith(fallbackImg);
      });
      cleanups.push(() => {
        try {
          video.pause();
          video.removeAttribute('src');
          video.load();
        } catch {
          // ignore
        }
      });
      mediaNode = video;
    } else {
      const fallbackImg = el('img', {
        src: isSafeMediaUrl(post.image) ? post.image : DEFAULT_IG_IMAGE,
        alt: post.title || 'Reels ITPLN',
        className: 'tv-ig-photo-img'
      });
      mediaNode = fallbackImg;
    }

    const reelCard = el('article', { className: `tv-ig-card tv-ig-reel-card ${compact ? 'compact' : ''}` }, [
      el('div', { className: 'tv-ig-reel-stage' }, [
        mediaNode,
        el('div', { className: 'tv-ig-reel-top-badge' }, [
          createIcon('film', 12),
          el('span', { text: 'REELS' })
        ]),
        el('div', { className: 'tv-ig-reel-overlay' }, [
          el('div', { className: 'tv-ig-reel-author' }, [
            buildAvatarNode(),
            el('div', { className: 'tv-ig-author-meta' }, [
              el('div', { className: 'tv-ig-handle-row' }, [
                el('span', { className: 'tv-ig-handle', style: { color: '#FFFFFF' }, text: handle }),
                el('span', { className: 'tv-ig-verified', style: { color: '#00B6B9' } }, createIcon('checkCircle', 13))
              ]),
              el('div', { className: 'tv-ig-date', style: { color: 'rgba(255,255,255,0.78)' }, text: `${dateLabel} • ${post.category || 'Reels @itpln'}` })
            ])
          ]),
          post.title ? el('div', { className: 'tv-ig-reel-title', text: post.title }) : null,
          post.caption ? el('p', { className: 'tv-ig-reel-caption', text: post.caption }) : null
        ])
      ])
    ]);
    return finish(reelCard);
  }

  // --- MODE 2: EMBED URL INSTAGRAM ---
  const embedUrl = post?.displayMode === 'embed' ? extractInstagramEmbedUrl(post.postUrl) : null;
  if (embedUrl) {
    const iframe = el('iframe', {
      src: embedUrl,
      className: 'tv-ig-embed-iframe',
      title: post.title || `Postingan Instagram ${handle}`,
      loading: 'eager',
      allowtransparency: 'true',
      referrerpolicy: 'strict-origin-when-cross-origin'
    });
    const shell = el('div', { className: 'tv-ig-embed-shell' }, [
      el('div', { className: 'tv-ig-embed-frame' }, iframe),
      el('div', { className: 'tv-ig-embed-caption' }, [
        el('span', { className: 'font-bold text-[#035B71]', text: handle }),
        el('span', { text: post.title ? ` • ${post.title}` : ' • Embed Instagram' })
      ])
    ]);
    return finish(shell);
  }

  // --- MODE 3: FEED FOTO / CAROUSEL INSTAGRAM (DEFAULT & REKOMENDASI TV) ---
  const images = getFeedImagesList(post);
  let imgIdx = 0;

  const img = el('img', {
    src: images[0],
    alt: post?.title || `Postingan ${handle}`,
    className: 'tv-ig-photo-img'
  });
  img.addEventListener('error', () => {
    if (!img.src.endsWith('bg-gedung-itpln.jpg')) img.src = DEFAULT_IG_IMAGE;
  });

  const carouselBadge = images.length > 1
    ? el('div', { className: 'tv-ig-carousel-badge tabular-nums', text: `1 / ${images.length}` })
    : null;

  if (images.length > 1) {
    const cTimer = window.setInterval(() => {
      imgIdx = (imgIdx + 1) % images.length;
      img.src = images[imgIdx];
      if (carouselBadge) carouselBadge.textContent = `${imgIdx + 1} / ${images.length}`;
    }, 4500);
    cleanups.push(() => window.clearInterval(cTimer));
  }

  const captionStr = post?.caption || post?.title || '';

  const feedCard = el('article', { className: `tv-ig-card ${compact ? 'compact' : ''}` }, [
    el('div', { className: 'tv-ig-card-top' }, [
      el('div', { className: 'tv-ig-author' }, [
        buildAvatarNode(),
        el('div', { className: 'tv-ig-author-meta' }, [
          el('div', { className: 'tv-ig-handle-row' }, [
            el('span', { className: 'tv-ig-handle', text: handle }),
            el('span', { className: 'tv-ig-verified', title: 'Akun Resmi' }, createIcon('checkCircle', 13))
          ]),
          el('div', { className: 'tv-ig-date', text: dateLabel })
        ])
      ]),
      el('span', { className: 'tv-ig-cat-pill', text: post?.category || (images.length > 1 ? 'Carousel Feed' : 'Feed Instagram') })
    ]),
    el('div', { className: 'tv-ig-photo-wrap' }, [img, carouselBadge]),
    el('div', { className: 'tv-ig-caption-box' }, [
      post?.title && post?.caption && !post.caption.startsWith(post.title)
        ? el('div', { className: 'tv-ig-caption-title', text: post.title })
        : null,
      renderCaptionWithHashtags(captionStr)
    ])
  ]);
  return finish(feedCard);
}

/**
 * Slide Fullscreen Instagram (untuk mode Fokus Multimedia Penuh + Slide Info Singkat).
 */
export function buildInstagramFullscreenSlideElement(post) {
  const handle = (post?.handle || DEFAULT_IG_HANDLE).trim() || DEFAULT_IG_HANDLE;
  const dateLabel = post?.dateFormatted || (post?.date ? formatDateStrIndo(post.date) : 'Instagram Resmi ITPLN');

  if (post?.displayMode === 'reel') {
    const rawVideo = (post.videoUrl || post.postUrl || '').trim();
    const ytEmbed = buildYouTubeEmbedUrl(rawVideo, { loop: true, muted: true, enableJsApi: true });
    let visualCol;
    if (ytEmbed) {
      visualCol = el('div', { className: 'tv-news-image-col' },
        el('iframe', {
          src: ytEmbed,
          className: 'tv-ig-reel-iframe',
          title: post.title || `Reels ${handle}`,
          allow: 'autoplay; encrypted-media; picture-in-picture',
          referrerpolicy: 'strict-origin-when-cross-origin'
        })
      );
    } else if (rawVideo && isSafeMediaUrl(rawVideo)) {
      const video = el('video', {
        src: rawVideo,
        poster: isSafeMediaUrl(post.image) ? post.image : undefined,
        className: 'tv-ig-reel-video',
        autoplay: true,
        muted: true,
        loop: true,
        playsinline: true
      });
      video.muted = true;
      video.play?.().catch(() => {});
      visualCol = el('div', { className: 'tv-news-image-col' }, video);
    } else {
      const img = el('img', { src: isSafeMediaUrl(post.image) ? post.image : DEFAULT_IG_IMAGE, alt: post.title || 'Reels ITPLN', style: { objectFit: 'contain' } });
      visualCol = el('div', { className: 'tv-news-image-col' }, img);
    }
    return el('div', { className: 'tv-rich-slide tv-news-slide' }, [
      visualCol,
      el('div', { className: 'tv-news-content-col' }, [
        el('div', { className: 'tv-news-kicker' }, [
          createIcon('instagram', 16),
          el('span', { text: `INSTAGRAM REELS • ${handle.toUpperCase()}` })
        ]),
        el('h2', { className: 'tv-news-headline', text: post.title || `Reels Terbaru ${handle}` }),
        el('p', { className: 'tv-news-summary', text: post.caption || 'Ikuti video Reels kegiatan kampus, inovasi energi, dan prestasi mahasiswa di @itpln.' }),
        el('div', { className: 'tv-news-meta-row', text: `${dateLabel} • instagram.com/itpln` })
      ])
    ]);
  }

  const embedUrl = post?.displayMode === 'embed' ? extractInstagramEmbedUrl(post.postUrl) : null;
  if (embedUrl) {
    return el('div', { className: 'tv-rich-slide tv-news-slide' }, [
      el('div', { className: 'tv-ig-full-embed-col' },
        el('iframe', {
          src: embedUrl,
          className: 'tv-ig-embed-iframe',
          title: post.title || `Postingan Instagram ${handle}`,
          loading: 'eager',
          referrerpolicy: 'strict-origin-when-cross-origin'
        })
      ),
      el('div', { className: 'tv-news-content-col' }, [
        el('div', { className: 'tv-news-kicker' }, [
          createIcon('instagram', 16),
          el('span', { text: `INSTAGRAM RESMI ${handle.toUpperCase()}` })
        ]),
        el('h2', { className: 'tv-news-headline', text: post.title || 'Postingan Instagram Resmi ITPLN' }),
        el('p', { className: 'tv-news-summary', text: post.caption || 'Ikuti informasi kegiatan kampus, prestasi, dan inovasi energi terbaru di akun resmi Instagram @itpln.' }),
        el('div', { className: 'tv-news-meta-row', text: `${dateLabel} • instagram.com/itpln` })
      ])
    ]);
  }

  const images = getFeedImagesList(post);
  const img = el('img', { src: images[0], alt: post?.title || 'Postingan Instagram ITPLN', style: { objectFit: 'contain', background: '#022C38' } });
  img.addEventListener('error', () => {
    if (!img.src.endsWith('bg-gedung-itpln.jpg')) img.src = DEFAULT_IG_IMAGE;
  });

  return el('div', { className: 'tv-rich-slide tv-news-slide' }, [
    el('div', { className: 'tv-news-image-col' }, img),
    el('div', { className: 'tv-news-content-col' }, [
      el('div', { className: 'tv-news-kicker' }, [
        createIcon('instagram', 16),
        el('span', { text: `POSTINGAN INSTAGRAM • ${handle.toUpperCase()}` })
      ]),
      el('h2', { className: 'tv-news-headline', text: post?.title || `Update Terbaru ${handle}` }),
      el('p', { className: 'tv-news-summary', text: post?.caption || 'Ikuti kegiatan terbaru Institut Teknologi PLN melalui akun Instagram resmi @itpln.' }),
      el('div', { className: 'tv-news-meta-row', text: `${dateLabel} • ${post?.category || 'Humas ITPLN'} • instagram.com/itpln` })
    ])
  ]);
}

/**
 * Controller Panel Sidebar Instagram untuk Split Kiri/Kanan, 3-Zona Broadcast, dan Mode Bergantian.
 */
export class InstagramSidebarController {
  constructor({ mountEl, getPosts, getFallbackNews = () => [], getFallbackMedia = () => [], settings = {}, compact = false }) {
    this.mountEl = mountEl;
    this.getPosts = getPosts || (() => []);
    this.getFallbackNews = getFallbackNews;
    this.getFallbackMedia = getFallbackMedia;
    this.settings = settings || {};
    this.compact = Boolean(compact);
    this.index = 0;
    this.timer = null;
    this.cardCleanup = null;
  }

  start() {
    this.render();
    const intervalSec = Math.max(10, Number(this.settings?.agenda?.pageIntervalSeconds || 14));
    this.timer = window.setInterval(() => {
      const { items } = this._getResolved();
      if (items.length > 1) {
        this.index = (this.index + 1) % items.length;
        this.render();
      }
    }, intervalSec * 1000);
  }

  _getResolved() {
    return selectActiveInstagramPosts(
      this.getPosts(),
      this.getFallbackNews(),
      this.getFallbackMedia()
    );
  }

  render() {
    if (!this.mountEl) return;
    if (this.cardCleanup) {
      this.cardCleanup();
      this.cardCleanup = null;
    }
    const { items, isFallback } = this._getResolved();
    if (this.index >= items.length) this.index = 0;
    const current = items[this.index];
    const isReel = current?.displayMode === 'reel';

    const header = el('div', { className: 'tv-panel-header' }, [
      el('div', { className: 'tv-panel-title-group' }, [
        el('div', { className: 'tv-panel-accent ig' }),
        el('div', { className: 'tv-panel-title', text: isReel ? 'REELS @ITPLN' : 'INSTAGRAM @ITPLN' })
      ]),
      el('div', { className: 'tv-panel-meta' }, [
        el('span', { className: 'tv-scope-badge ig', style: { display: 'inline-flex', alignItems: 'center', gap: '4px' } }, [
          createIcon('instagram', 12),
          el('span', { text: isReel ? 'Reels' : (isFallback ? 'Highlight' : 'Feed') })
        ]),
        items.length > 1
          ? el('span', { className: 'tv-page-indicator tabular-nums', text: `${this.index + 1} / ${items.length}` })
          : null
      ])
    ]);

    const built = buildInstagramPostCard(current, { compact: this.compact, returnCleanup: true });
    this.cardCleanup = built.cleanup;
    const body = el('div', { className: 'tv-ig-sidebar-body' }, built.node);

    const footer = el('div', { className: 'tv-agenda-footer' }, [
      el('div', { className: 'tv-agenda-dots' },
        items.map((_, idx) => el('span', { className: `tv-dot ${idx === this.index ? 'active' : ''}` }))
      ),
      el('div', { className: 'tv-agenda-foot-note', text: 'instagram.com/itpln' })
    ]);

    this.mountEl.textContent = '';
    this.mountEl.appendChild(header);
    this.mountEl.appendChild(body);
    this.mountEl.appendChild(footer);
  }

  destroy() {
    if (this.timer) window.clearInterval(this.timer);
    this.timer = null;
    if (this.cardCleanup) {
      this.cardCleanup();
      this.cardCleanup = null;
    }
  }
}
