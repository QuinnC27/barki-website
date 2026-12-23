// DaySmart UTM passthrough — preserves campaign attribution across the booking handoff
(function initDaySmartAttribution() {
  const bookingHost = 'book.daysmart.com';
  const params = new URLSearchParams(window.location.search);
  const utms = ['utm_source','utm_medium','utm_campaign','utm_content','utm_term'];
  const carried = {};
  utms.forEach(function (k) { if (params.get(k)) carried[k] = params.get(k); });

  // If no UTMs on this visit, tag it as organic website traffic so DaySmart reports show source
  if (!carried.utm_source) {
    carried.utm_source = 'barkisouthend.com';
    carried.utm_medium = 'website';
  }

  document.querySelectorAll(`a[href^="https://${bookingHost}"]`).forEach(function (link) {
    try {
      const url = new URL(link.href);
      Object.entries(carried).forEach(function ([k, v]) { url.searchParams.set(k, v); });
      link.href = url.toString();
    } catch (_) {}
  });

  // Also patch any booking links inserted later
  const observer = new MutationObserver(function (mutations) {
    mutations.forEach(function (m) {
      m.addedNodes.forEach(function (node) {
        if (node.nodeType !== 1) return;
        const links = node.matches?.(`a[href^="https://${bookingHost}"]`)
          ? [node]
          : Array.from(node.querySelectorAll?.(`a[href^="https://${bookingHost}"]`) || []);
        links.forEach(function (link) {
          try {
            const url = new URL(link.href);
            Object.entries(carried).forEach(function ([k, v]) { url.searchParams.set(k, v); });
            link.href = url.toString();
          } catch (_) {}
        });
      });
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });
}());

// GA4 outbound conversion tracking — hardened event delegation
(function initGA4Tracking() {
  const MAX_DELAY = 150;
  const DEBUG = new URLSearchParams(window.location.search).has('debug_analytics');
  const fired = new WeakSet(); // dedupe: guard against synthetic re-dispatches

  function log(...args) {
    if (DEBUG) console.log('[GA4]', ...args);
  }

  function fireEvent(eventName, extra) {
    return new Promise(function (resolve) {
      if (typeof gtag !== 'function') { log('gtag unavailable, skipping', eventName); resolve(); return; }
      const params = { event_category: 'conversion', event_label: 'website', ...extra };
      log('fire', eventName, params);
      if (navigator.sendBeacon) {
        // sendBeacon transport queues the hit and survives navigation — no delay needed
        gtag('event', eventName, { ...params, transport_type: 'beacon' });
        resolve();
        return;
      }
      // Fallback: event_callback with hard timeout cap
      let done = false;
      const finish = function () { if (!done) { done = true; resolve(); } };
      const t = setTimeout(finish, MAX_DELAY);
      gtag('event', eventName, { ...params, event_callback: function () { clearTimeout(t); finish(); } });
    });
  }

  document.addEventListener('click', function (e) {
    if (e.button === 1) return;                          // middle-click — let browser handle
    const link = e.target.closest('a[href]');
    if (!link) return;
    if (fired.has(e)) return;                            // already handled this event object
    const href = link.getAttribute('href') || '';
    if (!href || href.startsWith('#')) return;           // hash / no-op links
    if (link.hasAttribute('download')) return;           // file downloads

    let eventName;
    if (href.startsWith('https://book.daysmart.com')) eventName = 'book_appointment';
    else if (href.startsWith('tel:'))                   eventName = 'click_call';
    else if (href.startsWith('sms:'))                   eventName = 'sms_click';
    else return;

    fired.add(e);
    log('intercepted', eventName, href);

    // Modified click or new-tab target — fire event without blocking browser behavior
    if (link.target === '_blank' || e.metaKey || e.ctrlKey || e.shiftKey) {
      fireEvent(eventName, {});
      return;
    }

    // Same-tab navigation — preventDefault synchronously, fire, then navigate
    e.preventDefault();
    const destination = link.href;
    fireEvent(eventName, {}).then(function () {
      window.location.href = destination;
    });
  });

  log('GA4 tracking initialized — debug mode on');
}());


// Mobile menu — works on the home page and on subpages (which ship without a menu button)
(function initMenu() {
  const header = document.querySelector('.site-header');
  const nav = header?.querySelector('.site-nav');
  if (!header || !nav) return;

  if (!nav.id) nav.id = 'site-nav';

  let button = header.querySelector('.menu-button');
  if (!button) {
    button = document.createElement('button');
    button.className = 'menu-button';
    button.type = 'button';
    button.setAttribute('aria-controls', nav.id);
    button.innerHTML = '<span></span><span></span><span></span>';
    header.append(button);
  }

  const setOpen = function (open) {
    nav.classList.toggle('is-open', open);
    button.setAttribute('aria-expanded', String(open));
    button.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  };
  setOpen(false);

  button.addEventListener('click', function () {
    setOpen(!nav.classList.contains('is-open'));
  });
  nav.querySelectorAll('a').forEach(function (link) {
    link.addEventListener('click', function () { setOpen(false); });
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') setOpen(false);
  });
  document.addEventListener('click', function (e) {
    if (nav.classList.contains('is-open') && !header.contains(e.target)) setOpen(false);
  });
}());

// Salon open/closed status right now (salon time is America/New_York); shared by the status UI and the chat
function getSalonStatus() {
  const schedule = { 0: [10, 17], 1: [10, 17], 2: null, 3: null, 4: [10, 17], 5: [10, 17], 6: [10, 17] };
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false })
      .formatToParts(new Date())
      .map(function (p) { return [p.type, p.value]; })
  );
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  const minutes = (Number(parts.hour) % 24) * 60 + Number(parts.minute);
  const today = schedule[day];
  const isOpen = Boolean(today && minutes >= today[0] * 60 && minutes < today[1] * 60);

  let label;
  if (isOpen) label = 'Open now · until 5 PM';
  else if (today && minutes < today[0] * 60) label = 'Opens today at 10 AM';
  else if (!today) label = 'By appointment today';
  else label = 'Closed now · Book online anytime';

  return { day: day, today: today, isOpen: isOpen, label: label };
}

// Live open/closed status and today's hours
(function initSalonStatus() {
  const status = getSalonStatus();
  const day = status.day;
  const today = status.today;
  const isOpen = status.isOpen;
  const label = status.label;

  document.querySelectorAll('[data-status-text]').forEach(function (el) { el.textContent = label; });
  document.querySelectorAll('[data-status-dot]').forEach(function (el) { el.classList.toggle('is-open', isOpen); });
  document.querySelectorAll('[data-status-pill]').forEach(function (el) {
    el.textContent = isOpen ? 'Open now' : (today ? 'Closed now' : 'By appointment');
    el.classList.toggle('is-open', isOpen);
  });
  document.querySelectorAll('.hours-list [data-day="' + day + '"]').forEach(function (el) { el.classList.add('is-today'); });
  document.querySelectorAll('[data-year]').forEach(function (el) { el.textContent = String(new Date().getFullYear()); });

  // Add, remove, or reorder announcements here. The live salon status always
  // appears first; each announcement can link to any page or booking URL.
  // Optional `until: 'YYYY-MM-DD'` hides a seasonal announcement after that day.
  const announcements = [
    { text: label, href: 'https://book.daysmart.com/booking/service?DSID=DC-2364573', isStatus: true },
    { text: 'Happy holidays from the whole Barki pack!', href: '#cozy-season', until: '2027-01-01' },
    { text: 'New year, fresh pup · Book a winter refresh', href: 'https://book.daysmart.com/booking/service?DSID=DC-2364573', until: '2027-02-28' },
    { text: 'New clients always welcome · Book online anytime', href: 'https://book.daysmart.com/booking/service?DSID=DC-2364573' },
    { text: 'Proud Animal Behavior College partner facility', href: '#abc-partner' },
    { text: 'See happy transformations on Instagram', href: 'https://www.instagram.com/barkipetsalons/' }
  ].filter(function (announcement) {
    if (!announcement.until) return true;
    const parts = announcement.until.split('-').map(Number);
    return new Date() < new Date(parts[0], parts[1] - 1, parts[2] + 1);
  });

  document.querySelectorAll('[data-announcement-rotator]').forEach(function (rotator) {
    const text = rotator.querySelector('[data-announcement-text]');
    const link = rotator.querySelector('[data-announcement-link]');
    const toggle = rotator.querySelector('[data-announcement-toggle]');
    const toggleIcon = rotator.querySelector('[data-announcement-toggle-icon]');
    const dot = rotator.querySelector('[data-status-dot]');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let index = 0;
    let paused = reduceMotion;
    let timer;

    if (!text || !link || !toggle || announcements.length < 2) return;
    const rotation = announcements.map(function (announcement) {
      return announcement.href.includes('book.daysmart.com')
        ? { ...announcement, href: link.href }
        : announcement;
    });

    function render(nextIndex, animate) {
      index = (nextIndex + rotation.length) % rotation.length;
      const announcement = rotation[index];
      const update = function () {
        text.textContent = announcement.text;
        link.href = announcement.href;
        link.target = announcement.href.startsWith('http') && !announcement.href.includes('book.daysmart.com') ? '_blank' : '';
        link.rel = link.target === '_blank' ? 'noopener' : '';
        if (dot) dot.classList.toggle('is-announcement', !announcement.isStatus);
        text.classList.remove('is-changing');
      };

      if (animate) {
        text.classList.add('is-changing');
        window.setTimeout(update, 180);
      } else {
        update();
      }
    }

    function schedule() {
      window.clearInterval(timer);
      if (!paused) timer = window.setInterval(function () { render(index + 1, true); }, 5000);
    }

    function updateToggle() {
      toggle.setAttribute('aria-label', paused ? 'Play announcements' : 'Pause announcements');
      toggle.title = paused ? 'Play announcements' : 'Pause announcements';
      toggleIcon.textContent = paused ? '▶' : 'Ⅱ';
    }

    toggle.addEventListener('click', function () {
      paused = !paused;
      updateToggle();
      schedule();
    });
    rotator.addEventListener('mouseenter', function () { window.clearInterval(timer); });
    rotator.addEventListener('mouseleave', schedule);
    rotator.addEventListener('focusin', function () { window.clearInterval(timer); });
    rotator.addEventListener('focusout', schedule);

    render(0, false);
    updateToggle();
    schedule();
  });
}());

// Gallery lightbox
(function initLightbox() {
  const box = document.querySelector('.lightbox');
  const items = Array.from(document.querySelectorAll('.gallery-item'));
  if (!box || !items.length) return;

  const img = box.querySelector('.lightbox-img');
  const count = box.querySelector('.lightbox-count');
  let index = 0;
  let lastFocus = null;

  const show = function (i) {
    index = (i + items.length) % items.length;
    const source = items[index].querySelector('img');
    img.src = source.currentSrc || source.src;
    img.alt = source.alt;
    count.textContent = (index + 1) + ' / ' + items.length;
  };
  const open = function (i) {
    lastFocus = document.activeElement;
    show(i);
    box.hidden = false;
    document.body.style.overflow = 'hidden';
    box.querySelector('.lightbox-close').focus();
  };
  const close = function () {
    box.hidden = true;
    document.body.style.overflow = '';
    lastFocus?.focus();
  };

  items.forEach(function (item, i) {
    item.addEventListener('click', function () { open(i); });
  });
  box.querySelector('.lightbox-close').addEventListener('click', close);
  box.querySelector('.lightbox-prev').addEventListener('click', function () { show(index - 1); });
  box.querySelector('.lightbox-next').addEventListener('click', function () { show(index + 1); });
  box.addEventListener('click', function (e) { if (e.target === box) close(); });
  document.addEventListener('keydown', function (e) {
    if (box.hidden) return;
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowLeft') show(index - 1);
    if (e.key === 'ArrowRight') show(index + 1);
  });

  let touchX = null;
  box.addEventListener('touchstart', function (e) { touchX = e.touches[0].clientX; }, { passive: true });
  box.addEventListener('touchend', function (e) {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    if (Math.abs(dx) > 50) show(index + (dx < 0 ? 1 : -1));
    touchX = null;
  });
}());

// Download-the-app banner
(function initAppBanner() {
  const banner = document.querySelector('[data-app-banner]');
  const close = document.querySelector('[data-app-banner-close]');
  if (!banner) return;
  const storageKey = 'barki-app-banner-dismissed';
  try {
    if (window.localStorage.getItem(storageKey)) banner.hidden = true;
  } catch (error) {}
  if (close) close.addEventListener('click', function () {
    banner.hidden = true;
    try {
      window.localStorage.setItem(storageKey, '1');
    } catch (error) {}
  });
}());

// Public Barki Social community feed
(function initSocialFeed() {
  const feed = document.querySelector('[data-social-feed]');
  const fallback = document.querySelector('[data-social-feed-fallback]');
  const statusText = document.querySelector('[data-social-status]');
  const updatedTime = document.querySelector('[data-social-updated]');
  if (!feed) return;
  // Add ?localFeed to the page URL to preview against a Barki Social backend on localhost:3001
  const useLocalFeed = new URLSearchParams(window.location.search).has('localFeed');
  const feedUrl = useLocalFeed ? 'http://localhost:3001/api/public/feed?limit=6' : feed.dataset.feedUrl;
  const fallbackPictures = [
    { src: '/assets/gallery/gallery-dog-01.jpg', alt: 'Apricot poodle wearing a pumpkin bandana in an autumn setting' },
    { src: '/assets/gallery/gallery-dog-02.jpg', alt: 'Cream dog wearing a pumpkin bandana and fall bow' },
    { src: '/assets/gallery/gallery-dog-03.jpg', alt: 'Black poodle wearing a red maple-leaf bandana' },
    { src: '/assets/gallery/gallery-dog-04.jpg', alt: 'Brown poodle wearing an autumn leaf bandana' },
    { src: '/assets/gallery/gallery-dog-05.jpg', alt: 'Gray and white dog wearing a maple-leaf bandana and fall bow' }
  ];
  let hasPosts = false;
  let lastUpdated = null;
  let postSnapshot = new Map();

  const relativeTime = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

  function timeAgo(value) {
    const seconds = Math.round((new Date(value).getTime() - Date.now()) / 1000);
    const ranges = [
      ['year', 31536000],
      ['month', 2592000],
      ['week', 604800],
      ['day', 86400],
      ['hour', 3600],
      ['minute', 60]
    ];
    for (const [unit, size] of ranges) {
      if (Math.abs(seconds) >= size) return relativeTime.format(Math.round(seconds / size), unit);
    }
    return 'just now';
  }

  function make(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function fallbackPictureFor(post, index) {
    if (Number.isInteger(index)) return fallbackPictures[index % fallbackPictures.length];
    const key = String(post.id || post.author.handle || post.author.displayName);
    const hash = Array.from(key).reduce(function (total, character) {
      return ((total * 31) + character.charCodeAt(0)) >>> 0;
    }, 0);
    return fallbackPictures[hash % fallbackPictures.length];
  }

  // Starter profiles serve the pack's dog photo as a cover image next to the owner avatar
  function profileCoverFor(post) {
    if (!post.author.avatarUrl) return null;
    try {
      const url = new URL(post.author.avatarUrl, window.location.href);
      if (!url.pathname.startsWith('/starter-profiles/')) return null;
      url.searchParams.set('kind', 'cover');
      return url.href;
    } catch (error) {
      return null;
    }
  }

  function cardFor(post, index) {
    const card = make('article', 'social-card');
    const previous = postSnapshot.get(post.id);
    if (previous && (post.likeCount > previous.likeCount || post.commentCount > previous.commentCount)) {
      card.classList.add('social-card-active');
    }

    const mediaLink = make('a', 'social-card-link');
    mediaLink.href = post.postUrl;
    mediaLink.target = '_blank';
    mediaLink.rel = 'noopener';
    mediaLink.setAttribute('aria-label', 'View ' + post.author.displayName + "'s post on Barki Social");

    const media = make('div', 'social-card-media');
    const mediaUrl = post.media && (post.media.kind === 'VIDEO' ? post.media.posterUrl : post.media.url);
    const profileCover = mediaUrl ? null : profileCoverFor(post);
    const fallbackPicture = fallbackPictureFor(post, index);
    const image = document.createElement('img');
    image.loading = 'lazy';
    image.width = 1200;
    image.height = 1600;
    function useFallbackPicture() {
      media.classList.remove('social-card-media-profile');
      media.classList.add('social-card-media-curated');
      image.src = fallbackPicture.src;
      image.alt = fallbackPicture.alt;
    }
    if (mediaUrl) {
      image.src = mediaUrl;
      image.alt = post.body ? post.body.slice(0, 120) : '';
    } else if (profileCover) {
      media.classList.add('social-card-media-profile');
      image.src = profileCover;
      image.alt = 'Dog photo from ' + post.author.displayName + "'s Barki Social profile";
      image.width = 1500;
      image.height = 500;
      image.addEventListener('error', useFallbackPicture, { once: true });
    } else {
      useFallbackPicture();
    }
    media.append(image);
    if (post.media && post.media.kind === 'VIDEO') media.append(make('span', 'social-card-video', '▶'));
    mediaLink.append(media);

    const copy = make('div', 'social-card-copy');
    const author = make('div', 'social-card-author');
    if (post.author.avatarUrl) {
      const avatar = document.createElement('img');
      avatar.className = 'social-card-avatar';
      avatar.src = post.author.avatarUrl;
      avatar.alt = '';
      avatar.loading = 'lazy';
      author.append(avatar);
    } else {
      author.append(make('span', 'social-card-avatar social-card-avatar-fallback', post.author.displayName.charAt(0).toUpperCase()));
    }
    const identity = make('span');
    identity.append(make('strong', '', post.author.displayName));
    const meta = [post.author.location, timeAgo(post.createdAt)].filter(Boolean).join(' · ');
    identity.append(make('small', '', meta));
    author.append(identity);

    copy.append(author);
    copy.append(make('span', 'social-card-role', post.author.role));
    copy.append(make('p', 'social-card-caption', post.body || 'Shared a new moment with the pack.'));
    const actions = make('div', 'social-card-actions');
    const like = make('a', 'social-card-action social-card-action-like', '♡ ' + (post.likeCount || 'Like'));
    like.href = post.postUrl;
    like.target = '_blank';
    like.rel = 'noopener';
    like.setAttribute('aria-label', 'Like this post on Barki Social. ' + post.likeCount + ' likes');
    const comment = make('a', 'social-card-action', '◯ ' + (post.commentCount || 'Comment'));
    comment.href = post.postUrl;
    comment.target = '_blank';
    comment.rel = 'noopener';
    comment.setAttribute('aria-label', 'Comment on this post on Barki Social. ' + post.commentCount + ' comments');
    const view = make('a', 'social-card-action social-card-action-view', 'View post →');
    view.href = post.postUrl;
    view.target = '_blank';
    view.rel = 'noopener';
    actions.append(like, comment, view);
    copy.append(actions);

    card.append(mediaLink, copy);
    return card;
  }

  function activityMessage(posts) {
    if (!hasPosts) return 'Connected · likes and comments update automatically';
    let newPosts = 0;
    let newLikes = 0;
    let newComments = 0;
    posts.forEach(function (post) {
      const previous = postSnapshot.get(post.id);
      if (!previous) {
        newPosts += 1;
        return;
      }
      newLikes += Math.max(0, post.likeCount - previous.likeCount);
      newComments += Math.max(0, post.commentCount - previous.commentCount);
    });
    const updates = [];
    if (newPosts) updates.push(newPosts + (newPosts === 1 ? ' new post' : ' new posts'));
    if (newLikes) updates.push(newLikes + (newLikes === 1 ? ' new like' : ' new likes'));
    if (newComments) updates.push(newComments + (newComments === 1 ? ' new comment' : ' new comments'));
    return updates.length ? updates.join(' · ') : 'Watching for new likes, comments, and posts';
  }

  function updateTimestamp() {
    if (!updatedTime || !lastUpdated) return;
    updatedTime.dateTime = lastUpdated.toISOString();
    updatedTime.textContent = 'Updated ' + timeAgo(lastUpdated);
  }

  function loadFeed() {
    if (statusText && hasPosts) statusText.textContent = 'Checking for new activity…';
    return fetch(feedUrl, { headers: { Accept: 'application/json' }, cache: 'no-store' })
      .then(function (response) {
        if (!response.ok) throw new Error('Feed unavailable');
        return response.json();
      })
      .then(function (data) {
        if (!Array.isArray(data.posts) || data.posts.length === 0) throw new Error('No posts');
        if (statusText) statusText.textContent = activityMessage(data.posts);
        feed.replaceChildren(...data.posts.map(cardFor));
        postSnapshot = new Map(data.posts.map(function (post) {
          return [post.id, { likeCount: post.likeCount, commentCount: post.commentCount }];
        }));
        feed.hidden = false;
        feed.setAttribute('aria-busy', 'false');
        if (fallback) fallback.hidden = true;
        hasPosts = true;
        lastUpdated = new Date(data.updatedAt || Date.now());
        updateTimestamp();
      })
      .catch(function () {
        feed.setAttribute('aria-busy', 'false');
        if (statusText) statusText.textContent = hasPosts
          ? 'Connection interrupted · showing the latest available activity'
          : 'The live feed is temporarily unavailable';
        if (!hasPosts) {
          feed.hidden = true;
          if (fallback) fallback.hidden = false;
        }
      });
  }

  loadFeed();
  window.setInterval(function () {
    if (document.visibilityState === 'visible') loadFeed();
  }, 15 * 1000);
  window.setInterval(updateTimestamp, 30 * 1000);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') loadFeed();
  });
}());

// Fade sections in as they scroll into view
(function initReveal() {
  if (!('IntersectionObserver' in window)) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const targets = document.querySelectorAll(
    '.section-head, .service-card, .steps li, .gallery-item, .review, .cta-card, .visit-info, .hours-card, .more-card'
  );
  const observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-visible');
      observer.unobserve(entry.target);
    });
  }, { rootMargin: '0px 0px -8% 0px' });

  targets.forEach(function (el) {
    // Stagger siblings slightly so grids cascade in
    const siblings = Array.from(el.parentElement.children);
    el.style.transitionDelay = Math.min(siblings.indexOf(el), 5) * 70 + 'ms';
    el.classList.add('reveal');
    observer.observe(el);
  });
}());

// Hide the mobile action bar while the hero buttons or footer are on screen
(function initActionBar() {
  const bar = document.querySelector('.action-bar');
  if (!bar || !('IntersectionObserver' in window)) return;

  const watched = [document.querySelector('.hero-actions'), document.querySelector('.site-footer')].filter(Boolean);
  const visible = new Set();
  const observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) visible.add(entry.target);
      else visible.delete(entry.target);
    });
    bar.classList.toggle('is-hidden', visible.size > 0);
  });
  watched.forEach(function (el) { observer.observe(el); });
}());

// Rotate the hero arch photos and sync the badge text
(function initHeroSlides() {
  // Drop time-limited slides (e.g. event flyers) once their data-hide-after date (YYYY-MM-DD, last day shown) has passed
  const today = new Date();
  document.querySelectorAll('[data-hero-slides] img[data-hide-after]').forEach(function (slide) {
    const parts = slide.dataset.hideAfter.split('-').map(Number);
    if (today >= new Date(parts[0], parts[1] - 1, parts[2] + 1)) slide.remove();
  });

  const arches = document.querySelectorAll('[data-hero-slides]');
  if (!arches.length || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const badge = document.querySelector('.hero-badge');
  const badgeTitle = document.querySelector('[data-hero-badge-title]');
  const badgeText = document.querySelector('[data-hero-badge-text]');
  const defaultBadge = badgeTitle && badgeText ? { title: badgeTitle.textContent, text: badgeText.textContent } : null;

  function syncBadge(slide) {
    if (!badge || !defaultBadge) return;
    const title = slide.dataset.badgeTitle || defaultBadge.title;
    const text = slide.dataset.badgeText || defaultBadge.text;
    if (badgeTitle.textContent === title && badgeText.textContent === text) return;
    badge.classList.add('is-swapping');
    window.setTimeout(function () {
      badgeTitle.textContent = title;
      badgeText.textContent = text;
      badge.classList.remove('is-swapping');
    }, 300);
  }

  arches.forEach(function (arch) {
    const slides = Array.from(arch.querySelectorAll('img'));
    if (slides.length < 2) return;
    const interval = Number(arch.dataset.heroInterval) || 5000;
    const delay = Number(arch.dataset.heroDelay) || 0;
    const ownsBadge = arch.classList.contains('arch-main');
    let index = Math.max(0, slides.findIndex(function (slide) { return slide.classList.contains('is-active'); }));

    function advance() {
      if (document.hidden) return;
      const current = slides[index];
      index = (index + 1) % slides.length;
      const next = slides[index];
      current.classList.remove('is-active');
      current.classList.add('is-leaving');
      next.classList.add('is-active');
      window.setTimeout(function () { current.classList.remove('is-leaving'); }, 1400);
      if (ownsBadge) syncBadge(next);
    }

    window.setTimeout(function () { window.setInterval(advance, interval); }, delay);
  });
}());

// Barki AI chat: a scripted assistant that answers common questions (hours, prices, booking,
// location) and collects callback, text-back, or email requests, which are sent to the salon
// inbox through Web3Forms. On phones the launcher sits above the Call / Text / Book bar.
(function initBarkiChat() {
  if (!document.body) return;

  const bookingUrl = 'https://book.daysmart.com/booking/service?DSID=DC-2364573';
  const callUrl = 'tel:9802632999';
  const callDisplay = '(980) 263-2999';
  const textUrl = 'sms:+18889167620';
  const textDisplay = '(888) 916-7620';
  const web3formsKey = 'bee87c16-89dc-4ae1-8082-0e56ff1e67c4';
  const chatIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.4L3 21l2.1-5.7A8.4 8.4 0 1 1 21 11.5z"/></svg>';

  const status = getSalonStatus();
  const state = { introShown: false, mode: null, stepIndex: -1, intake: {} };

  function track(name, params) {
    if (window.gtag) gtag('event', name, params || {});
  }

  const launcher = document.createElement('button');
  launcher.type = 'button';
  launcher.className = 'chat-launcher';
  launcher.setAttribute('aria-expanded', 'false');
  launcher.setAttribute('aria-controls', 'barki-chat');
  launcher.setAttribute('aria-label', 'Chat with Barki AI');
  launcher.innerHTML = chatIcon + '<span>Chat with Barki AI</span>';

  const panel = document.createElement('section');
  panel.className = 'chat-panel';
  panel.id = 'barki-chat';
  panel.setAttribute('aria-label', 'Barki AI assistant chat');
  panel.innerHTML =
    '<div class="chat-header">' +
      '<span class="chat-avatar" aria-hidden="true">' + chatIcon + '</span>' +
      '<div class="chat-title"><strong>Barki AI Assistant</strong><small class="chat-status' + (status.isOpen ? ' is-open' : '') + '">' + status.label + '</small></div>' +
      '<button type="button" class="chat-close" aria-label="Close chat">&times;</button>' +
    '</div>' +
    '<div class="chat-log" aria-live="polite"></div>' +
    '<form class="chat-input-row">' +
      '<input type="text" placeholder="Ask about hours, prices, booking..." autocomplete="off" aria-label="Type your message">' +
      '<button type="submit">Send</button>' +
    '</form>';

  document.body.append(launcher, panel);

  const log = panel.querySelector('.chat-log');
  const form = panel.querySelector('.chat-input-row');
  const input = form.querySelector('input');

  function addMessage(text, role) {
    const bubble = document.createElement('div');
    bubble.className = 'chat-msg ' + (role || 'bot');
    bubble.textContent = text;
    log.append(bubble);
    log.scrollTop = log.scrollHeight;
  }

  function addOptions(options) {
    const row = document.createElement('div');
    row.className = 'chat-options';
    options.forEach(function (option) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = option.label;
      button.addEventListener('click', function () {
        row.remove();
        option.onClick();
      });
      row.append(button);
    });
    log.append(row);
    log.scrollTop = log.scrollHeight;
  }

  function go(url, channel) {
    return function () {
      track('chat_contact_clicked', { channel: channel });
      if (url.startsWith('http')) window.open(url, '_blank', 'noopener');
      else window.location.href = url;
    };
  }

  const actions = {
    book: { label: 'Book online', onClick: go(bookingUrl, 'book') },
    call: { label: 'Call now', onClick: go(callUrl, 'call') },
    text: { label: 'Text us', onClick: go(textUrl, 'text') },
    textBack: { label: 'Have the salon text me', onClick: function () { startIntake('textBack'); } },
    callback: { label: 'Request a callback', onClick: function () { startIntake('callback'); } },
    email: { label: 'Email follow-up', onClick: function () { startIntake('email'); } }
  };

  function addPrimaryActions() {
    addOptions(status.isOpen
      ? [actions.book, actions.call, actions.text, actions.callback, actions.email]
      : [actions.book, actions.text, actions.textBack, actions.callback, actions.email]);
  }

  const nameStep = { key: 'name', prompt: 'What is your name?', invalid: 'Please share your name.', validate: function (v) { return v.length >= 2; } };
  const phoneStep = { key: 'phone', invalid: 'Please enter a phone number with at least 10 digits.', validate: function (v) { return v.replace(/\D/g, '').length >= 10; } };

  function stepsFor(mode) {
    if (mode === 'textBack') {
      return [
        nameStep,
        Object.assign({ prompt: 'What number should the salon text you at?' }, phoneStep),
        { key: 'service', prompt: 'What service do you need help with?', invalid: 'Please include the service (for example: full groom, bath, nails).', validate: function (v) { return v.length >= 3; } },
        { key: 'notes', prompt: 'What message should we pass to the team?', invalid: 'Please include a short message.', validate: function (v) { return v.length >= 3; } }
      ];
    }
    return [
      nameStep,
      { key: 'petName', prompt: "What is your pet's name? (type 'skip' to leave it out)", optional: true },
      { key: 'service', prompt: 'What service are you interested in?', invalid: 'Please include the service (for example: full groom, bath, nails).', validate: function (v) { return v.length >= 3; } },
      mode === 'callback'
        ? Object.assign({ prompt: 'What phone number should we call?' }, phoneStep)
        : { key: 'email', prompt: 'What email should we use to follow up?', invalid: 'Please enter a valid email address.', validate: function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v); } },
      { key: 'bestTime', prompt: 'What is the best time to reach you?', invalid: 'Please include a preferred time.', validate: function (v) { return v.length >= 3; } },
      { key: 'notes', prompt: "Anything else we should pass to the team? (type 'skip' if not)", optional: true }
    ];
  }

  const requestTypes = { callback: 'Callback', textBack: 'Text back', email: 'Email follow-up' };
  const fieldLabels = { name: 'Name', petName: 'Pet', service: 'Service', phone: 'Phone', email: 'Email', bestTime: 'Best time', notes: 'Notes' };

  function resetIntake() {
    state.mode = null;
    state.stepIndex = -1;
    state.intake = {};
  }

  function startIntake(mode) {
    resetIntake();
    state.mode = mode;
    state.stepIndex = 0;
    addMessage({
      callback: "Great, I'll collect a few details so the team can call you back.",
      textBack: "Great, I'll collect a few details so the salon can text you back.",
      email: "Great, I'll collect a few details so the team can email you."
    }[mode]);
    addMessage(stepsFor(mode)[0].prompt);
  }

  function summaryLines() {
    return Object.keys(state.intake)
      .filter(function (key) { return state.intake[key]; })
      .map(function (key) { return fieldLabels[key] + ': ' + state.intake[key]; });
  }

  function finishIntake() {
    addMessage("Here's what I have:\n" + summaryLines().map(function (line) { return '• ' + line; }).join('\n'));
    addOptions([
      { label: 'Send request', onClick: sendRequest },
      { label: 'Start over', onClick: function () { resetIntake(); addMessage('No problem. How would you like us to follow up?'); addOptions([actions.callback, actions.textBack, actions.email]); } }
    ]);
  }

  function sendRequest() {
    const mode = state.mode;
    const intake = state.intake;
    addMessage('Sending...');
    fetch('https://api.web3forms.com/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        access_key: web3formsKey,
        subject: 'Website Chat: ' + requestTypes[mode] + ' request - ' + intake.name,
        from_name: 'Barki Website Chat',
        request_type: requestTypes[mode],
        name: intake.name,
        pet_name: intake.petName || '(not provided)',
        service: intake.service,
        phone: intake.phone || '',
        email: intake.email || '',
        best_time: intake.bestTime || '',
        notes: intake.notes || '(none)',
        salon_status_at_request: status.label,
        page: window.location.pathname
      })
    })
      .then(function (response) { return response.json(); })
      .then(function (result) {
        if (!result.success) throw new Error(result.message);
        track('chat_request_submitted', { request_type: mode });
        resetIntake();
        addMessage(status.isOpen
          ? 'Sent! The team will reach out shortly.'
          : "Sent! The team will reach out when the salon opens. You can also book online anytime.");
        addOptions([actions.book]);
      })
      .catch(function () {
        addMessage('Sorry, that did not go through. You can text us at ' + textDisplay + ' or call ' + callDisplay + '.');
        addOptions([{ label: 'Try again', onClick: sendRequest }, actions.text, actions.call]);
      });
  }

  function handleIntakeInput(value) {
    const steps = stepsFor(state.mode);
    const step = steps[state.stepIndex];
    if (step.optional && /^skip$/i.test(value)) {
      state.intake[step.key] = '';
    } else if (step.validate && !step.validate(value)) {
      addMessage(step.invalid);
      return;
    } else {
      state.intake[step.key] = value;
    }
    state.stepIndex += 1;
    if (state.stepIndex >= steps.length) finishIntake();
    else addMessage(steps[state.stepIndex].prompt);
  }

  // Keyword answers; the first matching topic wins
  const topics = [
    { match: /\b(text|sms)\b/, reply: function () { addMessage('You can text us at ' + textDisplay + ', or I can have the salon text you back.'); addOptions([actions.text, actions.textBack]); } },
    { match: /call me|callback|call back/, reply: function () { startIntake('callback'); } },
    { match: /\b(call|phone|number)\b/, reply: function () { addMessage('You can call us at ' + callDisplay + '.'); addOptions(status.isOpen ? [actions.call, actions.callback] : [actions.callback, actions.text]); } },
    { match: /\bemail\b/, reply: function () { startIntake('email'); } },
    { match: /price|cost|how much|\$/, reply: function () { addMessage('Starting prices: Full Groom from $75, Full Service Bath from $40, Shed Treatment from $25, Nail Clip & Grind from $15. Teeth cleaning is an add-on, and Neat & Tidy is priced by size. The team can give you an exact quote for your pup.'); addOptions([actions.book, actions.callback, actions.text]); } },
    { match: /book|appointment|schedule|availab/, reply: function () { addMessage(status.isOpen ? 'You can book online anytime, or call or text us right now.' : 'You can book online anytime. You can also text us, or I can collect your details for a follow-up.'); addPrimaryActions(); } },
    { match: /hour|open|close|sunday|monday|tuesday|wednesday|thursday|friday|saturday/, reply: function () { addMessage(status.label + '. Our hours are Thursday through Monday, 10 AM to 5 PM. Tuesday and Wednesday are by appointment.'); addPrimaryActions(); } },
    { match: /where|address|location|direction|park/, reply: function () { addMessage("We're at 141 New Bern Street, Suite B, Charlotte, NC 28209, in South End."); addOptions([{ label: 'Get directions', onClick: go('https://www.google.com/maps/dir/?api=1&destination=141+New+Bern+Street+Suite+B+Charlotte+NC+28209', 'directions') }]); } },
    { match: /partner|daycare|day care|boarding|\bvets?\b|veterinar|clinic/, reply: function () { addMessage('We partner with dog daycares, boarding facilities, and vet clinics. Tell us about your business on our Partnership page and we will reach out.'); addOptions([{ label: 'Partnership form', onClick: function () { window.location.href = '/partnership/'; } }]); } },
    { match: /job|career|hiring|work for|apply/, reply: function () { addMessage("We're hiring! See open positions on our Careers page."); addOptions([{ label: 'View careers', onClick: function () { window.location.href = '/careers/'; } }]); } },
    { match: /volunteer/, reply: function () { addMessage('We welcome weekend volunteers ages 16 and up.'); addOptions([{ label: 'Volunteer form', onClick: function () { window.location.href = '/volunteer/'; } }]); } }
  ];

  function handleMessage(text) {
    const query = text.toLowerCase();
    const topic = topics.find(function (t) { return t.match.test(query); });
    if (topic) {
      topic.reply();
      return;
    }
    addMessage('I can help with hours, prices, booking, and directions, or pass a message to the team.');
    addPrimaryActions();
  }

  function setOpen(open) {
    document.body.classList.toggle('chat-open', open);
    launcher.setAttribute('aria-expanded', String(open));
    if (!open) return;
    if (!state.introShown) {
      state.introShown = true;
      track('chat_opened');
      addMessage("Hi! I'm the Barki AI assistant. " + status.label + '.');
      addMessage(status.isOpen
        ? 'Ask me about prices, hours, or booking, or reach the team right now.'
        : 'Ask me about prices, hours, or booking. You can book online anytime, or leave a message for the team.');
      addPrimaryActions();
    }
    input.focus();
  }

  launcher.addEventListener('click', function () {
    setOpen(!document.body.classList.contains('chat-open'));
  });
  panel.querySelector('.chat-close').addEventListener('click', function () {
    setOpen(false);
    launcher.focus();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && document.body.classList.contains('chat-open')) setOpen(false);
  });

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    const text = input.value.trim();
    input.value = '';
    if (!text) return;
    addMessage(text, 'user');
    if (state.mode) handleIntakeInput(text);
    else handleMessage(text);
  });
}());
