/**
 * media.js
 * Multimedia Player untuk TV Signage ITPLN:
 * - Mendukung YouTube Embed (iframe native tanpa library eksternal), MP4 HTML5 video,
 *   Poster/Image (JPG, PNG, WEBP, SVG), Prestasi Mahasiswa, Berita Kampus, & Countdown Event.
 * - Poster portrait tampil utuh tanpa terpotong (object-fit: contain).
 * - Preload gambar berikutnya, timeout 12 detik untuk media lambat, skip otomatis media gagal,
 *   dan fallback default poster apabila semua media gagal/kosong.
 */

import {
  buildYouTubeEmbedUrl,
  createIcon,
  el,
  formatDateStrIndo,
  getNowWIB,
  isSafeMediaUrl,
  isWithinDateRange
} from './utils.js';

const DEFAULT_POSTER_PATH = './assets/images/default-poster.svg';
const DEFAULT_NEWS_IMG = './assets/images/news-placeholder.svg';

/**
 * Memfilter dan mengurutkan playlist aktif berdasarkan tanggal tayang & filter layar.
 */
export function selectActivePlaylist(mediaList = [], screenConfig = {}, todayStr = getNowWIB().dateStr) {
  let list = (mediaList || []).filter((m) =>
    m &&
    m.active !== false &&
    isWithinDateRange(todayStr, m.startDate, m.endDate)
  );

  if (Array.isArray(screenConfig?.mediaIds) && screenConfig.mediaIds.length > 0) {
    const allowed = new Set(screenConfig.mediaIds);
    const filtered = list.filter((m) => allowed.has(m.id));
    if (filtered.length > 0) list = filtered;
  }

  list.sort((a, b) => Number(a.order ?? 999) - Number(b.order ?? 999));
  return list;
}

/**
 * Builder slide berita yang dapat dipakai di kolom multimedia maupun mode fullscreen.
 */
export function buildNewsSlideElement(newsItem, sourceLabel = 'Berita Kampus') {
  const img = el('img', {
    src: isSafeMediaUrl(newsItem.image) ? newsItem.image : DEFAULT_NEWS_IMG,
    alt: newsItem.title || 'Berita ITPLN'
  });
  img.addEventListener('error', () => {
    if (!img.src.endsWith('news-placeholder.svg')) {
      img.src = DEFAULT_NEWS_IMG;
    }
  });

  const badgeText = newsItem.source === 'wordpress' ? 'BERITA RESMI ITPLN.AC.ID' : (newsItem.category || sourceLabel);

  return el('div', { className: 'tv-rich-slide' }, [
    el('div', { className: 'tv-news-layout' }, [
      el('div', { className: 'tv-news-media' }, img),
      el('div', { className: 'tv-news-content' }, [
        el('div', { className: 'tv-rich-kicker' }, [
          createIcon('newspaper', 16),
          el('span', { text: badgeText })
        ]),
        el('h2', { className: 'tv-rich-heading', text: newsItem.title || 'Berita Kampus ITPLN' }),
        el('p', { className: 'tv-rich-body', text: newsItem.summary || 'Informasi resmi kegiatan dan publikasi Institut Teknologi PLN.' }),
        el('div', {
          className: 'tv-rich-meta',
          text: `${newsItem.dateFormatted || formatDateStrIndo(newsItem.date)}  •  itpln.ac.id/news.html/`
        })
      ])
    ])
  ]);
}

/**
 * Builder slide prestasi mahasiswa.
 */
export function buildAchievementSlideElement(item, defaultPoster = DEFAULT_POSTER_PATH) {
  const img = el('img', {
    src: isSafeMediaUrl(item.url) ? item.url : defaultPoster,
    alt: item.title || 'Prestasi Mahasiswa'
  });
  img.addEventListener('error', () => {
    if (!img.src.endsWith('default-poster.svg')) img.src = defaultPoster;
  });

  return el('div', { className: 'tv-rich-slide' }, [
    el('div', { className: 'tv-news-layout' }, [
      el('div', { className: 'tv-news-media' }, img),
      el('div', { className: 'tv-news-content' }, [
        el('div', { className: 'tv-rich-kicker' }, [
          createIcon('award', 16),
          el('span', { text: item.category || 'PRESTASI MAHASISWA' })
        ]),
        el('h2', { className: 'tv-rich-heading', text: item.title || 'Prestasi Mahasiswa ITPLN' }),
        el('p', { className: 'tv-rich-body', text: item.description || item.subtitle || 'Apresiasi bagi mahasiswa berprestasi Institut Teknologi PLN.' }),
        el('div', { className: 'tv-rich-meta', text: item.subtitle || 'Institut Teknologi PLN' })
      ])
    ])
  ]);
}

/**
 * Builder slide Countdown Event yang memperbarui angka Hari/Jam/Menit/Detik tiap detik.
 */
export function buildCountdownSlideElement(eventItem, registerTimer) {
  const daysEl = el('div', { className: 'tv-cd-num tabular-nums', text: '00' });
  const hoursEl = el('div', { className: 'tv-cd-num tabular-nums', text: '00' });
  const minsEl = el('div', { className: 'tv-cd-num tabular-nums', text: '00' });
  const secsEl = el('div', { className: 'tv-cd-num tabular-nums', text: '00' });
  const statusNote = el('div', { className: 'tv-rich-meta', style: { color: '#00B6B9' }, text: eventItem.location || 'Institut Teknologi PLN' });

  const updateTick = () => {
    const targetMs = new Date(eventItem.targetDate).getTime();
    const diffMs = Math.max(0, targetMs - Date.now());
    if (Number.isNaN(targetMs) || diffMs <= 0) {
      daysEl.textContent = '00';
      hoursEl.textContent = '00';
      minsEl.textContent = '00';
      secsEl.textContent = '00';
      statusNote.textContent = `${eventItem.location || 'Kampus ITPLN'} • Sedang / Telah Berlangsung`;
      return;
    }
    const totalSec = Math.floor(diffMs / 1000);
    const d = Math.floor(totalSec / 86400);
    const h = Math.floor((totalSec % 86400) / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    daysEl.textContent = String(d).padStart(2, '0');
    hoursEl.textContent = String(h).padStart(2, '0');
    minsEl.textContent = String(m).padStart(2, '0');
    secsEl.textContent = String(s).padStart(2, '0');
  };

  updateTick();
  const id = window.setInterval(updateTick, 1000);
  if (typeof registerTimer === 'function') registerTimer(id);

  const mkBox = (numNode, unit) => el('div', { className: 'tv-cd-box' }, [
    numNode,
    el('div', { className: 'tv-cd-unit', text: unit })
  ]);

  return el('div', { className: 'tv-countdown-slide' }, [
    el('div', { className: 'tv-media-badge', text: 'COUNTDOWN EVENT KAMPUS' }),
    el('h2', {
      style: { fontSize: 'clamp(1.35rem, 2.3vw, 4.2rem)', fontWeight: '800', lineHeight: '1.18', maxWidth: '88%' },
      text: eventItem.title || 'Agenda Besar Kampus ITPLN'
    }),
    el('p', {
      style: { fontSize: 'clamp(0.88rem, 1.15vw, 2.1rem)', color: 'rgba(255,255,255,0.84)', maxWidth: '80%' },
      text: eventItem.subtitle || 'Institut Teknologi PLN'
    }),
    el('div', { className: 'tv-countdown-grid' }, [
      mkBox(daysEl, 'Hari'),
      mkBox(hoursEl, 'Jam'),
      mkBox(minsEl, 'Menit'),
      mkBox(secsEl, 'Detik')
    ]),
    statusNote
  ]);
}

/**
 * Controller Multimedia Player di sisi kanan Dashboard TV.
 */
export class MediaPlayerController {
  constructor({ mountEl, headerMetaEl = null, media, events, getNewsItems, settings, screenConfig, onCycleComplete = null, muted = true }) {
    this.mountEl = mountEl;
    this.headerMetaEl = headerMetaEl;
    this.media = media || [];
    this.events = events || [];
    this.getNewsItems = getNewsItems || (() => []);
    this.settings = settings || {};
    this.screenConfig = screenConfig || {};
    this.onCycleComplete = onCycleComplete;
    this.muted = Boolean(muted);

    this.playlist = [];
    this.currentIndex = 0;
    this.newsCursor = 0;
    this.consecutiveFailures = 0;

    this.slideTimer = null;
    this.loadTimeout = null;
    this.progressTimer = null;
    this.extraIntervals = [];
    this.activeVideoEl = null;
    this.activeIframeEl = null;
    this.ytMessageHandler = null;
    this.destroyed = false;
  }

  /**
   * Mengubah status suara (mute / unmute) secara langsung tanpa mengulang video.
   */
  setMuted(isMuted) {
    this.muted = Boolean(isMuted);
    if (this.activeVideoEl) {
      this.activeVideoEl.muted = this.muted;
      if (!this.muted) {
        this.activeVideoEl.volume = 1;
        this.activeVideoEl.play().catch(() => {
          this.activeVideoEl.muted = true;
        });
      }
    }
    if (this.activeIframeEl && this.activeIframeEl.contentWindow) {
      try {
        if (this.muted) {
          this.activeIframeEl.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'mute', args: [] }), '*');
        } else {
          this.activeIframeEl.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'unMute', args: [] }), '*');
          this.activeIframeEl.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [100] }), '*');
          this.activeIframeEl.contentWindow.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*');
        }
      } catch {
        // Abaikan jika iframe belum siap
      }
    }
  }

  _resolveItemDuration(item, fallbackSec = 15) {
    const screenOverride = Number(this.screenConfig?.mediaDurations?.[item.id]);
    if (Number.isFinite(screenOverride) && screenOverride >= 5) {
      return screenOverride;
    }
    const base = Number(item.duration);
    return Number.isFinite(base) && base >= 5 ? base : fallbackSec;
  }

  _shouldPlayUntilEnd(item) {
    const screenOverride = Number(this.screenConfig?.mediaDurations?.[item.id]);
    if (Number.isFinite(screenOverride) && screenOverride >= 5) {
      return false;
    }
    const type = (item.type || '').toLowerCase();
    if (type === 'video') return item.playUntilEnd !== false;
    if (type === 'youtube') return Boolean(item.playUntilEnd);
    return false;
  }

  start() {
    this.playlist = selectActivePlaylist(this.media, this.screenConfig);
    this.currentIndex = 0;
    this.consecutiveFailures = 0;
    this._playCurrent();
  }

  updateData({ media, events, settings, screenConfig }) {
    this.media = media || [];
    this.events = events || [];
    this.settings = settings || {};
    this.screenConfig = screenConfig || {};
    this.playlist = selectActivePlaylist(this.media, this.screenConfig);
    if (this.currentIndex >= this.playlist.length) {
      this.currentIndex = 0;
    }
    this.consecutiveFailures = 0;
    this._playCurrent();
  }

  _clearTimersAndMedia() {
    if (this.slideTimer) window.clearTimeout(this.slideTimer);
    if (this.loadTimeout) window.clearTimeout(this.loadTimeout);
    if (this.progressTimer) window.clearInterval(this.progressTimer);
    for (const id of this.extraIntervals) window.clearInterval(id);
    this.slideTimer = null;
    this.loadTimeout = null;
    this.progressTimer = null;
    this.extraIntervals = [];

    if (this.ytMessageHandler) {
      window.removeEventListener('message', this.ytMessageHandler);
      this.ytMessageHandler = null;
    }
    this.activeIframeEl = null;

    if (this.activeVideoEl) {
      try {
        this.activeVideoEl.pause();
        this.activeVideoEl.removeAttribute('src');
        this.activeVideoEl.load();
      } catch {
        // Abaikan error cleanup video
      }
      this.activeVideoEl = null;
    }
  }

  destroy() {
    this.destroyed = true;
    this._clearTimersAndMedia();
    if (this.mountEl) this.mountEl.textContent = '';
  }

  _next(wasFailure = false) {
    if (this.destroyed) return;
    if (wasFailure) {
      this.consecutiveFailures += 1;
    } else {
      this.consecutiveFailures = 0;
    }

    if (this.playlist.length === 0 || this.consecutiveFailures >= this.playlist.length) {
      this._renderDefaultPoster('Menampilkan poster standar karena belum ada media aktif yang siap diputar.');
      // Coba ulang siklus setelah 20 detik
      this.slideTimer = window.setTimeout(() => {
        this.consecutiveFailures = 0;
        this.playlist = selectActivePlaylist(this.media, this.screenConfig);
        this._playCurrent();
      }, 20000);
      return;
    }

    const wrappedAround = this.playlist.length > 0 && (this.currentIndex + 1 >= this.playlist.length);
    this.currentIndex = (this.currentIndex + 1) % this.playlist.length;

    if (wrappedAround && typeof this.onCycleComplete === 'function') {
      const handled = this.onCycleComplete();
      if (handled === true) return;
    }

    this._playCurrent();
  }

  _preloadNextImage() {
    if (this.playlist.length < 2) return;
    const nextItem = this.playlist[(this.currentIndex + 1) % this.playlist.length];
    if (!nextItem) return;
    if ((nextItem.type === 'poster' || nextItem.type === 'image' || nextItem.type === 'achievement') && isSafeMediaUrl(nextItem.url)) {
      const preloader = new Image();
      preloader.src = nextItem.url;
    }
  }

  _updateHeaderMeta(item) {
    if (!this.headerMetaEl) return;
    if (!item) {
      this.headerMetaEl.textContent = 'Default Signage';
      return;
    }
    this.headerMetaEl.textContent = `${item.category || 'Multimedia'} • ${this.currentIndex + 1} / ${this.playlist.length}`;
  }

  _startProgressAndTimer(durationSec) {
    const safeSec = Math.max(5, Number(durationSec) || 15);
    const totalMs = safeSec * 1000;
    const startMs = Date.now();

    const fill = el('div', { className: 'tv-media-progress-fill' });
    const track = el('div', { className: 'tv-media-progress-track' }, fill);
    this.mountEl.appendChild(track);

    this.progressTimer = window.setInterval(() => {
      const pct = Math.min(100, ((Date.now() - startMs) / totalMs) * 100);
      fill.style.width = `${pct}%`;
    }, 250);

    this.slideTimer = window.setTimeout(() => {
      this._next(false);
    }, totalMs);
  }

  _playCurrent() {
    if (this.destroyed || !this.mountEl) return;
    this._clearTimersAndMedia();

    if (!this.playlist.length) {
      this._renderDefaultPoster('Belum ada konten multimedia aktif.');
      return;
    }

    const item = this.playlist[this.currentIndex];
    this._updateHeaderMeta(item);
    this._preloadNextImage();

    const type = (item.type || 'poster').toLowerCase();

    if (type === 'youtube') {
      this._renderYouTube(item);
    } else if (type === 'video') {
      this._renderHtml5Video(item);
    } else if (type === 'news') {
      this._renderNewsSlide(item);
    } else if (type === 'countdown') {
      this._renderCountdownSlide(item);
    } else if (type === 'achievement') {
      this._renderAchievementSlide(item);
    } else {
      this._renderImageSlide(item);
    }
  }

  _renderYouTube(item) {
    const playUntilEnd = this._shouldPlayUntilEnd(item);
    const embedUrl = buildYouTubeEmbedUrl(item.url, {
      loop: !playUntilEnd,
      enableJsApi: true,
      muted: this.muted
    });
    if (!embedUrl) {
      this._next(true);
      return;
    }

    const iframe = el('iframe', {
      className: 'tv-media-iframe',
      src: embedUrl,
      title: item.title || 'YouTube Video ITPLN',
      allow: 'autoplay; encrypted-media; picture-in-picture',
      referrerpolicy: 'strict-origin-when-cross-origin',
      allowfullscreen: true
    });
    this.activeIframeEl = iframe;

    const caption = this._buildCaption(item, 'YouTube');
    const slide = el('div', { className: 'tv-media-slide' }, [
      el('div', { className: 'tv-media-frame-16x9' },
        el('div', { className: 'tv-video-aspect-16x9' }, iframe)
      ),
      caption
    ]);

    this.mountEl.textContent = '';
    this.mountEl.appendChild(slide);

    const configuredSec = this._resolveItemDuration(item, 30);

    const applyAudioState = () => {
      try {
        iframe.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*');
        if (!this.muted) {
          iframe.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'unMute', args: [] }), '*');
          iframe.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [100] }), '*');
        }
        if (playUntilEnd) {
          iframe.contentWindow?.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onStateChange'] }), '*');
        }
      } catch {
        // fallback aman
      }
    };

    iframe.addEventListener('load', () => {
      applyAudioState();
      const retryId = window.setTimeout(applyAudioState, 1000);
      this.extraIntervals.push(retryId);
    });

    if (!playUntilEnd) {
      this._startProgressAndTimer(configuredSec);
      return;
    }

    // Mode "Putar hingga video selesai" via postMessage native YouTube (tanpa library eksternal)
    const fill = el('div', { className: 'tv-media-progress-fill' });
    this.mountEl.appendChild(el('div', { className: 'tv-media-progress-track' }, fill));

    let reportedDuration = 0;
    let fallbackSec = Math.max(configuredSec, 180);

    const resetSafetyTimer = (sec) => {
      if (this.slideTimer) window.clearTimeout(this.slideTimer);
      this.slideTimer = window.setTimeout(() => {
        this._next(false);
      }, Math.max(15, sec) * 1000);
    };
    resetSafetyTimer(fallbackSec);

    this.ytMessageHandler = (event) => {
      if (this.destroyed) return;
      if (!event.origin || !/^https:\/\/(www\.)?youtube(-nocookie)?\.com$/i.test(event.origin)) return;
      if (event.source !== iframe.contentWindow) return;
      let msg = event.data;
      if (typeof msg === 'string') {
        try { msg = JSON.parse(msg); } catch { return; }
      }
      if (!msg || typeof msg !== 'object') return;

      // YouTube playerState === 0 menandakan video selesai diputar
      const state = msg.event === 'onStateChange' ? msg.info : msg.info?.playerState;
      if (state === 0) {
        this._next(false);
        return;
      }

      const dur = Number(msg.info?.duration);
      const cur = Number(msg.info?.currentTime);
      if (Number.isFinite(dur) && dur > 0) {
        if (dur !== reportedDuration) {
          reportedDuration = dur;
          resetSafetyTimer(Math.ceil(dur) + 8);
        }
        if (Number.isFinite(cur) && cur >= 0) {
          fill.style.width = `${Math.min(100, (cur / dur) * 100)}%`;
        }
      }
    };
    window.addEventListener('message', this.ytMessageHandler);
  }

  _renderHtml5Video(item) {
    if (!isSafeMediaUrl(item.url)) {
      this._next(true);
      return;
    }

    const playUntilEnd = this._shouldPlayUntilEnd(item);
    const configuredSec = this._resolveItemDuration(item, 60);

    const video = el('video', {
      className: 'tv-media-video',
      src: item.url,
      autoplay: true,
      muted: this.muted,
      playsinline: true,
      preload: 'auto'
    });
    video.muted = this.muted;
    this.activeVideoEl = video;

    const fill = el('div', { className: 'tv-media-progress-fill' });
    let ready = false;

    // Timeout 12 detik jika video gagal merespons / file tidak ada
    this.loadTimeout = window.setTimeout(() => {
      if (!ready && !this.destroyed) {
        this._next(true);
      }
    }, 12000);

    const resetSafetyTimer = (sec) => {
      if (this.slideTimer) window.clearTimeout(this.slideTimer);
      this.slideTimer = window.setTimeout(() => {
        this._next(false);
      }, Math.max(10, sec) * 1000);
    };

    video.addEventListener('loadedmetadata', () => {
      if (playUntilEnd && Number.isFinite(video.duration) && video.duration > 0) {
        resetSafetyTimer(Math.ceil(video.duration) + 10);
      }
    });

    video.addEventListener('loadeddata', () => {
      ready = true;
      if (this.loadTimeout) {
        window.clearTimeout(this.loadTimeout);
        this.loadTimeout = null;
      }
      video.play().catch(() => {
        // Jika browser memblokir autoplay bersuara, fallback otomatis ke muted agar video tetap berjalan
        if (!video.muted) {
          video.muted = true;
          video.play().catch(() => {
            if (!this.slideTimer) resetSafetyTimer(configuredSec);
          });
        } else if (!this.slideTimer) {
          resetSafetyTimer(configuredSec);
        }
      });
    });

    video.addEventListener('ended', () => {
      if (playUntilEnd) {
        this._next(false);
      } else {
        // Jika durasi kustom lebih panjang dari durasi klip, ulangi sampai waktu kustom selesai
        video.currentTime = 0;
        video.play().catch(() => {});
      }
    });

    video.addEventListener('error', () => {
      this._next(true);
    });

    const slide = el('div', { className: 'tv-media-slide' }, [
      el('div', { className: 'tv-media-frame-16x9' },
        el('div', { className: 'tv-video-aspect-16x9' }, video)
      ),
      this._buildCaption(item, 'Video')
    ]);

    this.mountEl.textContent = '';
    this.mountEl.appendChild(slide);

    if (playUntilEnd) {
      this.mountEl.appendChild(el('div', { className: 'tv-media-progress-track' }, fill));
      resetSafetyTimer(Math.max(configuredSec + 30, 300));
      this.progressTimer = window.setInterval(() => {
        if (video.duration > 0) {
          fill.style.width = `${Math.min(100, (video.currentTime / video.duration) * 100)}%`;
        }
      }, 250);
    } else {
      this._startProgressAndTimer(configuredSec);
    }
  }

  _renderImageSlide(item) {
    if (!isSafeMediaUrl(item.url)) {
      this._next(true);
      return;
    }

    const isExplicitPortrait = item.orientation === 'portrait';
    const wrapper = el('div', {
      className: isExplicitPortrait ? 'tv-media-img-portrait-wrap' : 'tv-media-frame-16x9'
    });

    const img = el('img', {
      src: item.url,
      alt: item.title || 'Poster ITPLN',
      className: isExplicitPortrait ? 'tv-media-img-portrait' : 'tv-media-img-landscape'
    });

    let loaded = false;
    this.loadTimeout = window.setTimeout(() => {
      if (!loaded && !this.destroyed) {
        this._next(true);
      }
    }, 12000);

    img.addEventListener('load', () => {
      loaded = true;
      if (this.loadTimeout) {
        window.clearTimeout(this.loadTimeout);
        this.loadTimeout = null;
      }
      // Deteksi otomatis poster portrait agar tidak terpotong
      if (item.orientation !== 'landscape' && img.naturalHeight > img.naturalWidth) {
        wrapper.className = 'tv-media-img-portrait-wrap';
        img.className = 'tv-media-img-portrait';
      }
    });

    img.addEventListener('error', () => {
      this._next(true);
    });

    wrapper.appendChild(img);
    const slide = el('div', { className: 'tv-media-slide' }, [
      wrapper,
      this._buildCaption(item, item.category || 'POSTER')
    ]);

    this.mountEl.textContent = '';
    this.mountEl.appendChild(slide);
    this._startProgressAndTimer(this._resolveItemDuration(item, 12));
  }

  _renderNewsSlide(item) {
    const newsList = this.getNewsItems();
    if (!newsList || newsList.length === 0) {
      this._next(true);
      return;
    }
    const picked = newsList[this.newsCursor % newsList.length];
    this.newsCursor = (this.newsCursor + 1) % newsList.length;

    const slide = el('div', { className: 'tv-media-slide' }, buildNewsSlideElement(picked));
    this.mountEl.textContent = '';
    this.mountEl.appendChild(slide);
    this._startProgressAndTimer(this._resolveItemDuration(item, 15));
  }

  _renderAchievementSlide(item) {
    const defaultPoster = this.settings?.defaultPosterUrl || DEFAULT_POSTER_PATH;
    const slide = el('div', { className: 'tv-media-slide' }, buildAchievementSlideElement(item, defaultPoster));
    this.mountEl.textContent = '';
    this.mountEl.appendChild(slide);
    this._startProgressAndTimer(this._resolveItemDuration(item, 14));
  }

  _renderCountdownSlide(item) {
    const events = (this.events || []).filter((e) => e && e.active !== false);
    const targetEvent = events.find((e) => e.id === item.eventId) || events[0];
    if (!targetEvent) {
      this._next(true);
      return;
    }

    const slide = el('div', { className: 'tv-media-slide' },
      buildCountdownSlideElement(targetEvent, (id) => this.extraIntervals.push(id))
    );
    this.mountEl.textContent = '';
    this.mountEl.appendChild(slide);
    this._startProgressAndTimer(this._resolveItemDuration(item, 12));
  }

  _renderDefaultPoster(subMessage = '') {
    this._updateHeaderMeta(null);
    const posterUrl = isSafeMediaUrl(this.settings?.defaultPosterUrl)
      ? this.settings.defaultPosterUrl
      : DEFAULT_POSTER_PATH;

    const img = el('img', {
      src: posterUrl,
      alt: 'ITPLN Default Poster',
      className: 'tv-media-img-landscape'
    });

    const slide = el('div', { className: 'tv-media-slide' }, [
      el('div', { className: 'tv-media-frame-16x9' }, img),
      this._buildCaption({
        title: this.settings?.institutionName || 'Institut Teknologi PLN',
        subtitle: subMessage || 'Informasi Resmi Kampus • itpln.ac.id'
      }, 'ITPLN SIGNAGE')
    ]);

    this.mountEl.textContent = '';
    this.mountEl.appendChild(slide);
  }

  _buildCaption(item, badgeLabel) {
    return el('div', { className: 'tv-media-caption-bar' }, [
      el('div', { style: { minWidth: '0' } }, [
        el('div', { className: 'tv-media-caption-title', text: item.title || '' }),
        item.subtitle ? el('div', { className: 'tv-media-caption-sub', text: item.subtitle }) : null
      ]),
      el('span', { className: 'tv-media-badge', text: badgeLabel || 'INFO' })
    ]);
  }
}
