const $ = (selector, root = document) => root.querySelector(selector);

const STAR_PATH =
  'M12 2.6l2.9 6.06 6.69.96-4.84 4.72 1.14 6.66L12 17.86l-5.99 3.14 1.14-6.66L2.3 9.62l6.69-.96L12 2.6z';

const GOOGLE_ICON = `<svg class="src-icon" viewBox="0 0 48 48" aria-hidden="true">
  <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.6 2.4 30.2 0 24 0 14.6 0 6.4 5.4 2.5 13.2l7.9 6.1C12.2 13.2 17.6 9.5 24 9.5z"/>
  <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-2.8-.4-4.1H24v8.4h12.8c-.3 2.1-1.6 5.2-4.6 7.3l7.7 6c4.5-4.2 6.6-10.3 6.6-17.6z"/>
  <path fill="#FBBC05" d="M10.4 28.7a14.5 14.5 0 0 1 0-9.3l-7.9-6.1a24 24 0 0 0 0 21.5l7.9-6.1z"/>
  <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.1 1.4-4.9 2.4-8.2 2.4-6.4 0-11.8-3.7-13.6-9l-7.9 6.1C6.4 42.6 14.6 48 24 48z"/>
</svg>`;

const QR_ICON = `<svg class="src-icon src-icon--qr" viewBox="0 0 24 24" aria-hidden="true">
  <path fill="currentColor" d="M12 2.2l1.85 6 5.95 1.8-5.95 1.8L12 17.8l-1.85-6L4.2 10l5.95-1.8L12 2.2z"/>
  <circle cx="18.5" cy="18.5" r="2.1" fill="currentColor"/>
</svg>`;

const state = {
  reviews: [],
  stats: { rating: 4.6, count: 41 },
  slideMs: 11_000,
  index: 0,
  paused: false,
  timer: null,
  startedAt: 0,
  remaining: 0,
  takeoverTimer: null,
};

const FALLBACK_PHOTO = '/images/interior-night.jpg';
const shotImages = [$('#shotImageA'), $('#shotImageB')];
let shotTurn = 0;
let shotToken = 0;

const escapeHtml = (value = '') =>
  String(value).replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character],
  );

const starMarkup = (rating) =>
  Array.from(
    { length: 5 },
    (_, index) =>
      `<svg class="star${index < Math.round(rating) ? ' is-on' : ''}" style="--i:${index}" viewBox="0 0 24 24" aria-hidden="true"><path d="${STAR_PATH}"/></svg>`,
  ).join('');

const currentReview = () => state.reviews[state.index];

const formatRating = (value) => Number(value).toFixed(1).replace('.', ',');

/* -------------------------------------------------------------------------- */
/* Start                                                                       */
/* -------------------------------------------------------------------------- */

boot();

async function boot() {
  try {
    const response = await fetch('/api/feed');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const feed = await response.json();

    state.reviews = Array.isArray(feed.reviews) ? feed.reviews : [];
    state.stats = feed.stats || state.stats;
    state.slideMs = Math.max(5000, (feed.slideSeconds || 11) * 1000);

    document.title = `${feed.place?.name || 'Live Recensioner'} · Live recensioner`;
    applyPlace(feed.place);
    updateStats(state.stats);

    if (!state.reviews.length) {
      $('#reviewInner').innerHTML =
        '<p class="eyebrow">Inga recensioner ännu</p><blockquote class="quote">Bli den första att lämna ett betyg via QR-koden.</blockquote>';
      return;
    }

    buildDots();
    showSlide(0);
    startClock();
    connectLive(feed.sseSupported !== false);
    requestWakeLock();
  } catch (error) {
    console.error(error);
    $('#reviewInner').innerHTML =
      '<p class="eyebrow">Anslutningen bröts</p><blockquote class="quote">Kunde inte hämta recensionerna just nu.</blockquote>';
  }
}

function applyPlace(place) {
  if (!place) return;
  if (place.name) $('#brandName').textContent = place.name;
  if (place.nameAccent) $('#brandAccent').textContent = place.nameAccent;
  if (place.tagline) $('#brandTagline').textContent = place.tagline;
}

/* -------------------------------------------------------------------------- */
/* Slides                                                                      */
/* -------------------------------------------------------------------------- */

function showSlide(index) {
  const total = state.reviews.length;
  if (!total) return;

  state.index = ((index % total) + total) % total;
  const review = state.reviews[state.index];

  setPhoto(review);
  renderShot(review);
  renderReview(review);
  renderRail();
  preloadNext();

  state.paused = false;
  document.body.classList.remove('is-paused');
  beginSlide();
}

function renderReview(review) {
  const inner = $('#reviewInner');
  const length = (review.text || '').length;
  const sizeClass = length > 240 ? ' is-xlong' : length > 150 ? ' is-long' : '';

  inner.className = `review-inner${sizeClass}`;
  inner.innerHTML = reviewMarkup(review);
  void inner.offsetWidth;
  inner.classList.add('go');
}

function avatarMarkup(review, extraClass = '') {
  const photo = review.authorPhoto
    ? `<img src="${escapeHtml(review.authorPhoto)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()" />`
    : '';
  return `<div class="avatar${extraClass ? ` ${extraClass}` : ''}"><span>${escapeHtml(
    review.initials || '',
  )}</span>${photo}</div>`;
}

function reviewMarkup(review) {
  const isQr = review.source === 'qr';
  const sourceIcon = isQr ? QR_ICON : GOOGLE_ICON;
  const sourceLabel = isQr ? 'gäst på plats' : 'Google Maps';

  return `
    <p class="eyebrow">
      ${sourceIcon}
      <span class="eyebrow-line"></span>
      <span>Recension från <b>${escapeHtml(sourceLabel)}</b></span>
    </p>
    <div class="stars" role="img" aria-label="${review.rating} av 5 stjärnor">${starMarkup(review.rating)}</div>
    <blockquote class="quote">${escapeHtml(review.text)}</blockquote>`;
}

function renderShot(review) {
  const rating = $('#shotRating');
  if (rating) rating.textContent = formatRating(review.rating);

  const score = $('#shotScore');
  if (score) score.setAttribute('aria-label', `${formatRating(review.rating)} av 5 stjärnor`);

  const author = $('#shotAuthor');
  if (author) {
    const meta = [review.authorMeta, review.relative].filter(Boolean).join(' · ');
    author.innerHTML = `${avatarMarkup(review)}<span class="shot-author-copy"><span class="shot-author-name">${escapeHtml(
      review.author,
    )}</span><span class="shot-author-meta">${escapeHtml(meta)}</span></span>`;
  }
}

function photoSource(review) {
  return review?.photos?.[0] || FALLBACK_PHOTO;
}

function setPhoto(review) {
  const source = photoSource(review);
  const token = ++shotToken;
  const next = shotImages[shotTurn ^ 1];
  const current = shotImages[shotTurn];
  shotTurn ^= 1;
  if (!next) return;

  const reveal = () => {
    if (token !== shotToken) return;
    next.classList.add('is-active');
    current?.classList.remove('is-active');
  };

  next.classList.remove('is-active');
  next.onload = reveal;
  next.onerror = () => {
    if (token !== shotToken || next.dataset.fallback === '1') return;
    next.dataset.fallback = '1';
    next.src = FALLBACK_PHOTO;
  };
  next.dataset.fallback = '';
  next.src = source;

  if (next.complete && next.naturalWidth) reveal();
}

function preloadNext() {
  const next = state.reviews[(state.index + 1) % state.reviews.length];
  const image = new Image();
  image.src = photoSource(next);
}

/* -------------------------------------------------------------------------- */
/* Tid och förlopp                                                             */
/* -------------------------------------------------------------------------- */

function beginSlide() {
  clearTimeout(state.timer);
  stopAutoScroll();
  window.scrollTo(0, 0);

  const token = ++slideToken;
  const review = currentReview();
  const plan = scrollPlan();
  const duration = plan
    ? SCROLL_DELAY + plan.each * 2 + plan.holdBottom
    : durationFor(review);

  const fill = $('#progressFill');
  fill.style.transition = 'none';
  fill.style.width = '0%';
  void fill.offsetWidth;
  fill.style.transition = `width ${duration}ms linear`;
  fill.style.width = '100%';

  state.startedAt = performance.now();
  state.remaining = duration;
  /* Reservtimer i fall att rullningen inte kan köras (t.ex. flik i bakgrunden). */
  state.timer = setTimeout(() => showSlide(state.index + 1), duration + 1200);

  startAutoScroll(plan, () => {
    if (token !== slideToken) return;
    showSlide(state.index + 1);
  });
}

/* -------------------------------------------------------------------------- */
/* Automatisk rullning när innehållet är högre än skärmen                      */
/* -------------------------------------------------------------------------- */

const SCROLL_SPEED = 110; // px per sekund
const SCROLL_MIN_MS = 900;
const SCROLL_MAX_MS = 5000;
const SCROLL_DELAY = 450;
const SCROLL_HOLD_BOTTOM = 1100;
let scrollRaf = 0;
let scrollTimer = 0;
let slideToken = 0;

function overflowDistance() {
  if (getComputedStyle(document.body).overflowY === 'hidden') return 0;
  const height = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
  return Math.max(0, height - window.innerHeight);
}

function scrollPlan() {
  const distance = overflowDistance();
  if (distance < 40) return null;
  const each = Math.min(
    SCROLL_MAX_MS,
    Math.max(SCROLL_MIN_MS, Math.round((distance / SCROLL_SPEED) * 1000)),
  );
  return { distance, each, holdBottom: SCROLL_HOLD_BOTTOM };
}

function stopAutoScroll() {
  if (scrollRaf) cancelAnimationFrame(scrollRaf);
  scrollRaf = 0;
  clearTimeout(scrollTimer);
  scrollTimer = 0;
}

function animateScroll(target, duration, onDone) {
  const start = window.scrollY;
  const span = target - start;

  if (Math.abs(span) < 4) {
    onDone?.();
    return;
  }

  const startedAt = performance.now();
  const step = (now) => {
    const progress = Math.min(1, (now - startedAt) / duration);
    window.scrollTo(0, start + span * progress);
    if (progress < 1) {
      scrollRaf = requestAnimationFrame(step);
    } else {
      scrollRaf = 0;
      onDone?.();
    }
  };
  scrollRaf = requestAnimationFrame(step);
}

/* Ner till botten (QR-kort + bottenrad), kort paus, upp igen – sedan nästa. */
function startAutoScroll(plan, onDone) {
  stopAutoScroll();
  if (!plan) return;

  scrollTimer = setTimeout(() => {
    animateScroll(plan.distance, plan.each, () => {
      scrollTimer = setTimeout(() => {
        animateScroll(0, plan.each, onDone);
      }, plan.holdBottom);
    });
  }, SCROLL_DELAY);
}

function durationFor(review) {
  const length = (review?.text || '').length;
  if (length > 240) return state.slideMs + 6500;
  if (length > 150) return state.slideMs + 3500;
  return state.slideMs;
}

function pause() {
  if (state.paused) return;
  state.paused = true;
  slideToken += 1;
  clearTimeout(state.timer);
  stopAutoScroll();
  state.remaining = Math.max(900, state.remaining - (performance.now() - state.startedAt));

  const fill = $('#progressFill');
  const trackWidth = fill.parentElement.getBoundingClientRect().width;
  const fillWidth = fill.getBoundingClientRect().width;
  fill.style.transition = 'none';
  fill.style.width = `${trackWidth ? (fillWidth / trackWidth) * 100 : 0}%`;

  document.body.classList.add('is-paused');
}

function resume() {
  if (!state.paused) return;
  state.paused = false;
  document.body.classList.remove('is-paused');

  const fill = $('#progressFill');
  fill.style.transition = `width ${state.remaining}ms linear`;
  fill.style.width = '100%';

  state.startedAt = performance.now();
  state.timer = setTimeout(() => showSlide(state.index + 1), state.remaining);

  const token = ++slideToken;
  startAutoScroll(scrollPlan(), () => {
    if (token !== slideToken) return;
    showSlide(state.index + 1);
  });
}

function renderRail() {
  const total = state.reviews.length;
  const pad = (value) => String(value).padStart(2, '0');

  $('#counter').textContent = `${pad(state.index + 1)} / ${pad(total)}`;

  const next = state.reviews[(state.index + 1) % total];
  $('#nextUp').textContent = next ? `Nästa · ${next.author.split(' ')[0]}` : '';

  [...$('#dots').children].forEach((dot, index) => {
    dot.classList.toggle('is-active', index === state.index);
  });
}

function buildDots() {
  const dots = $('#dots');
  dots.innerHTML = state.reviews
    .map((_, index) => `<span class="dot${index === state.index ? ' is-active' : ''}"></span>`)
    .join('');
}

function updateStats(stats) {
  if (!stats) return;
  state.stats = { ...state.stats, ...stats };
  const count = new Intl.NumberFormat('sv-SE').format(stats.count);

  $('#ratingValue').textContent = formatRating(stats.rating);
  $('#ratingCount').textContent = count;

  const qrRating = $('#qrRatingValue');
  const qrCount = $('#qrRatingCount');
  if (qrRating) qrRating.textContent = formatRating(stats.rating);
  if (qrCount) qrCount.textContent = count;
}

function startClock() {
  const clock = $('#clock');
  const tick = () => {
    clock.textContent = new Intl.DateTimeFormat('sv-SE', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date());
  };
  tick();
  setInterval(tick, 10_000);
}

/* -------------------------------------------------------------------------- */
/* Live-uppdateringar                                                          */
/* -------------------------------------------------------------------------- */

function handleIncomingReview(review, stats) {
  if (!review) return;
  const isNew = !state.reviews.some((item) => item.id === review.id);
  if (isNew) {
    state.reviews.unshift(review);
  }
  updateStats(stats);
  buildDots();
  if (isNew) celebrate(review);
}

function connectLive(useSse = true) {
  if (!useSse) {
    const pollTimer = setInterval(async () => {
      try {
        const response = await fetch('/api/feed', { cache: 'no-store' });
        if (!response.ok) return;
        const feed = await response.json();
        const incoming = Array.isArray(feed.reviews) ? feed.reviews : [];
        const newQr = incoming.find(
          (item) => item.source === 'qr' && !state.reviews.some((cur) => cur.id === item.id),
        );
        if (newQr) {
          handleIncomingReview(newQr, feed.stats);
        } else if (
          incoming.length !== state.reviews.length ||
          incoming.some((item, i) => state.reviews[i]?.id !== item.id)
        ) {
          state.reviews = incoming;
          updateStats(feed.stats);
          buildDots();
        }
      } catch (error) {
        console.warn('[LiveRecension:poll]', error);
      }
    }, 4_000);
    window.addEventListener('beforeunload', () => clearInterval(pollTimer), { once: true });
    return;
  }

  const source = new EventSource('/api/events');
  let liveConnected = false;

  // Ladda om efter ett avbrott så skärmen aldrig ligger kvar med gamla bilder.
  source.onopen = () => {
    if (liveConnected) window.location.reload();
    liveConnected = true;
  };

  source.addEventListener('review', (event) => {
    try {
      const payload = JSON.parse(event.data);
      handleIncomingReview(payload.review, payload.stats);
    } catch (error) {
      console.error(error);
    }
  });

  source.addEventListener('reset', () => window.location.reload());
}

function celebrate(review) {
  pause();

  const takeover = $('#takeover');
  $('#takeoverStars').innerHTML = starMarkup(review.rating);
  $('#takeoverQuote').textContent = review.text;
  $('#takeoverAuthor').innerHTML = `${avatarMarkup(review, 'avatar--sm')}<span>${escapeHtml(
    [review.author, review.relative].filter(Boolean).join(' · '),
  )}</span>`;

  takeover.classList.add('is-visible');
  takeover.setAttribute('aria-hidden', 'false');
  document.body.classList.add('is-celebrating');

  clearTimeout(state.takeoverTimer);
  state.takeoverTimer = setTimeout(() => {
    takeover.classList.remove('is-visible');
    takeover.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('is-celebrating');
    showSlide(0);
  }, 7200);
}

/* -------------------------------------------------------------------------- */
/* QR-modal                                                                    */
/* -------------------------------------------------------------------------- */

const qrModal = $('#qrModal');
const qrExpand = $('#qrExpand');
const qrModalClose = $('#qrModalClose');
const qrModalDone = $('#qrModalDone');
const qrModalBackdrop = $('.qr-modal-backdrop');
const appRoot = $('.app');
let qrReturnFocus = null;

function openQrModal() {
  if (!qrModal || !qrExpand) return;

  qrReturnFocus = document.activeElement;
  qrModal.classList.add('is-open');
  qrModal.setAttribute('aria-hidden', 'false');
  qrExpand.setAttribute('aria-expanded', 'true');
  if (appRoot) appRoot.inert = true;
  setTimeout(() => qrModalClose?.focus({ preventScroll: true }), 120);
}

function closeQrModal() {
  if (!qrModal) return;

  qrModal.classList.remove('is-open');
  qrModal.setAttribute('aria-hidden', 'true');
  qrExpand?.setAttribute('aria-expanded', 'false');
  if (appRoot) appRoot.inert = false;

  const target = qrReturnFocus instanceof HTMLElement ? qrReturnFocus : qrExpand;
  target?.focus?.();
}

if (qrModal && qrExpand) {
  qrExpand.addEventListener('click', openQrModal);
  qrModalClose?.addEventListener('click', closeQrModal);
  qrModalDone?.addEventListener('click', closeQrModal);
  qrModalBackdrop?.addEventListener('click', closeQrModal);
}

/* -------------------------------------------------------------------------- */
/* Interaktion                                                                 */
/* -------------------------------------------------------------------------- */

document.addEventListener('keydown', (event) => {
  if (qrModal?.classList.contains('is-open')) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeQrModal();
    }
    return;
  }

  if ($('#takeover').classList.contains('is-visible')) return;

  if (event.key === ' ') {
    event.preventDefault();
    state.paused ? resume() : pause();
    return;
  }

  if (event.key === 'ArrowRight') {
    showSlide(state.index + 1);
    return;
  }

  if (event.key === 'ArrowLeft') {
    showSlide(state.index - 1);
    return;
  }

  if (event.key.toLowerCase() === 'f') {
    toggleFullscreen();
  }
});

const fullscreenToggle = $('#fullscreenToggle');

function fullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}

function requestFullscreen() {
  const root = document.documentElement;
  if (root.requestFullscreen) return root.requestFullscreen();
  if (root.webkitRequestFullscreen) return root.webkitRequestFullscreen();
  return null;
}

function exitFullscreen() {
  if (document.exitFullscreen) return document.exitFullscreen();
  if (document.webkitExitFullscreen) return document.webkitExitFullscreen();
  return null;
}

function toggleFullscreen() {
  try {
    const result = fullscreenElement() ? exitFullscreen() : requestFullscreen();
    Promise.resolve(result).catch(() => {});
  } catch {
    /* webbläsaren nekade – knappen ska inte krascha sidan */
  }
}

let fullscreenIdleTimer = null;

/* Knappen göms efter 5 s i helskärm och tänds igen vid touch/mus. */
function armFullscreenIdle() {
  if (!fullscreenToggle) return;
  clearTimeout(fullscreenIdleTimer);
  fullscreenToggle.classList.remove('is-idle');

  if (!fullscreenElement()) return;

  fullscreenIdleTimer = setTimeout(() => {
    if (!fullscreenElement()) return;
    fullscreenToggle.classList.add('is-idle');
  }, 5000);
}

function wakeFullscreenButton() {
  if (!fullscreenToggle || !fullscreenElement()) return;
  armFullscreenIdle();
}

function syncFullscreenButton() {
  if (!fullscreenToggle) return;

  const active = Boolean(fullscreenElement());
  fullscreenToggle.classList.toggle('is-active', active);
  fullscreenToggle.setAttribute('aria-pressed', String(active));
  fullscreenToggle.setAttribute('aria-label', active ? 'Avsluta helskärm' : 'Visa i helskärm');
  fullscreenToggle.title = active ? 'Avsluta helskärm (F)' : 'Helskärm (F)';

  const label = fullscreenToggle.querySelector('.fullscreen-label');
  if (label) label.textContent = active ? 'Stäng' : 'Helskärm';

  armFullscreenIdle();
}

if (fullscreenToggle) {
  const supported = Boolean(
    document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen,
  );

  if (!supported) {
    fullscreenToggle.hidden = true;
  } else {
    fullscreenToggle.addEventListener('click', toggleFullscreen);
    document.addEventListener('fullscreenchange', syncFullscreenButton);
    document.addEventListener('webkitfullscreenchange', syncFullscreenButton);
    syncFullscreenButton();

    ['pointermove', 'pointerdown', 'touchstart', 'keydown', 'wheel'].forEach((type) =>
      window.addEventListener(type, wakeFullscreenButton, { passive: true }),
    );
  }
}

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) await navigator.wakeLock.request('screen');
  } catch {
    /* webbläsaren kan neka – ignoreras */
  }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') requestWakeLock();
});
