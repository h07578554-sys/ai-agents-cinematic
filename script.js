(() => {
  const canvas = document.getElementById('sequence');
  const context = canvas.getContext('2d', { alpha: true, desynchronized: true });
  const totalFrames = 442;
  const frames = new Map();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let cssWidth = 0;
  let cssHeight = 0;
  let pixelRatio = 1;
  let renderQueued = false;
  let lastFrameIndex = 0;
  let lastDrawnFrame = null;

  function frameUrl(index) {
    return `public/frames/frame-${String(index + 1).padStart(4, '0')}.jpg`;
  }

  function requestFrame(index, priority = 'low') {
    if (index < 0 || index >= totalFrames) return null;
    const existing = frames.get(index);
    if (existing) {
      existing.usedAt = performance.now();
      if (!existing.ready && !existing.failed && priority === 'high') existing.image.fetchPriority = 'high';
      return existing;
    }

    const image = new Image();
    image.decoding = 'async';
    image.fetchPriority = priority;
    const entry = { image, ready: false, failed: false, cancelled: false, usedAt: performance.now() };
    frames.set(index, entry);
    image.onload = () => {
      const decoded = () => {
        if (entry.cancelled) return;
        entry.ready = true;
        drawSoon();
      };
      if (typeof image.decode === 'function') image.decode().then(decoded, decoded);
      else decoded();
    };
    image.onerror = () => {
      if (entry.cancelled) return;
      entry.failed = true;
      drawSoon();
    };
    image.src = frameUrl(index);
    return entry;
  }

  function cancelFrame(index, entry) {
    entry.cancelled = true;
    entry.image.onload = null;
    entry.image.onerror = null;
    entry.image.removeAttribute('src');
    frames.delete(index);
  }

  function prepareWindow(center, direction) {
    // Discard stale pending requests first, so a fast fling cannot leave current frames
    // queued behind images that are no longer near the visitor's scroll position.
    for (const [index, entry] of frames) {
      if (!entry.ready && !entry.failed && Math.abs(index - center) > 12) cancelFrame(index, entry);
    }

    // Current and adjacent frames get browser high priority for immediate, smooth scrubbing.
    requestFrame(center, 'high');
    requestFrame(center + 1, 'high');

    // A short nearby window prevents network waits without decoding the full 442-frame set
    // into memory, which is too costly on many phones.
    const nearby = [];
    for (let distance = 2; distance <= 8; distance++) nearby.push(center + direction * distance);
    for (let distance = 1; distance <= 2; distance++) nearby.push(center - direction * distance);
    for (const index of nearby) {
      if (frames.size >= 22) break;
      requestFrame(index, 'low');
    }

    if (frames.size > 26) {
      const old = [...frames.entries()]
        .filter(([index, entry]) => Math.abs(index - center) > 4 && (entry.ready || entry.failed))
        .sort((a, b) => a[1].usedAt - b[1].usedAt);
      while (frames.size > 22 && old.length) frames.delete(old.shift()[0]);
    }
  }

  function sizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    cssWidth = rect.width;
    cssHeight = rect.height;
    canvas.width = Math.max(1, Math.round(cssWidth * pixelRatio));
    canvas.height = Math.max(1, Math.round(cssHeight * pixelRatio));
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    render();
  }

  function paint(image, alpha = 1) {
    if (!image || !image.naturalWidth || alpha <= 0) return;
    const scale = Math.max(cssWidth / image.naturalWidth, cssHeight / image.naturalHeight);
    const width = image.naturalWidth * scale;
    const height = image.naturalHeight * scale;
    context.globalAlpha = alpha;
    context.drawImage(image, (cssWidth - width) / 2, (cssHeight - height) / 2, width, height);
  }

  function render() {
    renderQueued = false;
    if (!cssWidth || !cssHeight) return;

    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const progress = reducedMotion.matches ? 0 : Math.max(0, Math.min(1, window.scrollY / maxScroll));
    const position = progress * (totalFrames - 1);
    const index = Math.floor(position);
    const fraction = position - index;
    const direction = index < lastFrameIndex ? -1 : 1;
    lastFrameIndex = index;

    prepareWindow(index, direction);
    const current = requestFrame(index, 'high');
    const adjacentIndex = Math.min(totalFrames - 1, index + 1);
    const adjacent = requestFrame(adjacentIndex, 'high');
    let baseImage = current?.ready ? current.image : null;
    let nextImage = adjacent?.ready ? adjacent.image : null;

    if (!baseImage) {
      let nearest = null;
      let nearestDistance = Infinity;
      for (const [frameIndex, entry] of frames) {
        if (!entry.ready) continue;
        const distance = Math.abs(frameIndex - position);
        if (distance < nearestDistance) {
          nearest = entry.image;
          nearestDistance = distance;
        }
      }
      baseImage = nearest || lastDrawnFrame;
      nextImage = null;
    }

    // Keep the last decoded frame on the canvas until its replacement is ready.
    if (!baseImage) return;
    context.clearRect(0, 0, cssWidth, cssHeight);
    paint(baseImage);
    if (nextImage && nextImage !== baseImage && !reducedMotion.matches) paint(nextImage, fraction);
    lastDrawnFrame = nextImage && fraction >= 0.5 ? nextImage : baseImage;
    context.globalAlpha = 1;
  }

  function drawSoon() {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(render);
  }

  window.addEventListener('scroll', drawSoon, { passive: true });
  window.addEventListener('resize', sizeCanvas, { passive: true });
  reducedMotion.addEventListener?.('change', drawSoon);
  prepareWindow(0, 1);
  sizeCanvas();

  const menuButton = document.querySelector('.menu-toggle');
  const navigation = document.querySelector('.main-nav');
  menuButton.addEventListener('click', () => {
    const open = navigation.classList.toggle('is-open');
    menuButton.setAttribute('aria-expanded', String(open));
    menuButton.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  });
  navigation.querySelectorAll('a').forEach((link) => link.addEventListener('click', () => {
    navigation.classList.remove('is-open');
    menuButton.setAttribute('aria-expanded', 'false');
    menuButton.setAttribute('aria-label', 'Open menu');
  }));

  const industryButtons = [...document.querySelectorAll('.industry')];
  const industryText = document.querySelector('.industry-detail p');
  industryButtons.forEach((button) => button.addEventListener('click', () => {
    industryButtons.forEach((item) => {
      const selected = item === button;
      item.classList.toggle('active', selected);
      item.setAttribute('aria-expanded', String(selected));
    });
    industryText.textContent = button.dataset.detail;
  }));

  if ('IntersectionObserver' in window) {
    const revealObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12 });
    document.querySelectorAll('.reveal').forEach((element) => revealObserver.observe(element));
  } else {
    document.querySelectorAll('.reveal').forEach((element) => element.classList.add('is-visible'));
  }

  const dateInput = document.querySelector('input[name="date"]');
  dateInput.min = new Date().toLocaleDateString('en-CA');
  document.getElementById('request-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const values = Object.fromEntries(new FormData(form).entries());
    const subject = `Free consultation request — ${values.business}`;
    const body = [
      'AI AGENTS consultation request (not a confirmed appointment)', '',
      `Name: ${values.name}`, `Business: ${values.business}`, `Email: ${values.email}`,
      `WhatsApp: ${values.whatsapp}`, `Industry: ${values.industry}`,
      `Interested in: ${values.service}`, `Preferred date: ${values.date || 'No preference'}`,
      `Preferred time: ${values.time || 'No preference'}`, '',
      `Requirements: ${values.requirements || 'Not provided'}`
    ].join('\n');
    form.querySelector('.form-status').textContent = 'Your email app will open with the request. The consultation is not confirmed until our team replies.';
    window.location.href = `mailto:agenticai1635@gmail.com?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  });
})();
