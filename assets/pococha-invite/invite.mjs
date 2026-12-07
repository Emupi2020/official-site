function clipSheet(points, edge, normal, keepBefore) {
  const output = [];
  const measure = ({x, y}) => (x * normal.x + y * normal.y - edge) * (keepBefore ? 1 : -1);
  for (let index = 0; index < points.length; index++) {
    const a = points[index];
    const b = points[(index + 1) % points.length];
    const da = measure(a);
    const db = measure(b);
    if (da <= 0) output.push(a);
    if ((da <= 0) !== (db <= 0)) {
      const t = da / (da - db);
      output.push({x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t});
    }
  }
  return output;
}

function traceSheet(context, points, append = false) {
  if (points.length < 3) return false;
  if (!append) context.beginPath();
  for (const [index, point] of points.entries()) {
    if (index === 0) context.moveTo(point.x, point.y);
    else context.lineTo(point.x, point.y);
  }
  context.closePath();
  return true;
}

function createInvitationCurl(sheet, canvas, foldSize, renderPhoto) {
  const {width, height} = canvas.getBoundingClientRect();
  const context = canvas.getContext('2d');
  if (!context || !width || !height) return null;

  const density = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  context.scale(density, density);

  const styles = getComputedStyle(sheet);
  const dark = styles.colorScheme === 'dark' || (styles.colorScheme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  const paper = styles.backgroundColor;
  const texture = document.createElement('canvas');
  texture.width = Math.ceil(width);
  texture.height = Math.ceil(height);
  const ink = texture.getContext('2d');
  ink.fillStyle = paper;
  ink.fillRect(0, 0, width, height);

  const normal = {x: .68, y: Math.sqrt(1 - .68 ** 2)};
  const cornerRadius = Math.min(parseFloat(styles.getPropertyValue('--round')) || 24, width / 2, height / 2);
  const corners = [
    {x: width - cornerRadius, y: cornerRadius, start: -Math.PI / 2},
    {x: width - cornerRadius, y: height - cornerRadius, start: 0},
    {x: cornerRadius, y: height - cornerRadius, start: Math.PI / 2},
    {x: cornerRadius, y: cornerRadius, start: Math.PI},
  ];
  const outline = corners.flatMap((corner) => Array.from({length: 9}, (_, index) => {
    const angle = corner.start + Math.PI * index / 16;
    return {x: corner.x + cornerRadius * Math.cos(angle), y: corner.y + cornerRadius * Math.sin(angle)};
  }));
  const farCorner = Math.max(...outline.map(({x, y}) => x * normal.x + y * normal.y));
  const baseRadius = Math.min(width, height) * .13;
  const travel = farCorner + baseRadius * 1.9;
  const idleCrease = width * normal.x + height * normal.y - foldSize * (normal.x + normal.y) / 2;
  const start = Math.max(0, Math.min((farCorner - idleCrease) / travel, .15));
  const render = (progress) => {
    const photoFrame = renderPhoto(Math.max(0, (progress - start) / (1 - start)));
    const distance = travel * progress;
    const relaxedRadius = baseRadius * (.45 + .55 * Math.sin(Math.PI * progress));
    const radius = Math.max(2.5, Math.min(relaxedRadius, distance * .21));
    const bend = Math.PI * radius;
    const crease = farCorner - distance;
    const flat = clipSheet(outline, crease, normal, true);
    sheet.style.clipPath = flat.length >= 3
      ? 'polygon(' + flat.map(({x, y}) => x + 'px ' + y + 'px').join(',') + ')'
      : 'inset(100%)';
    context.clearRect(0, 0, width, height);

    if (progress < 1) {
      const shadow = context.createLinearGradient(
        normal.x * (crease - 11), normal.y * (crease - 11),
        normal.x * (crease + radius * 1.65), normal.y * (crease + radius * 1.65)
      );
      const strength = Math.min(1, progress * 10) * Math.min(1, (1 - progress) * 6);
      shadow.addColorStop(0, 'transparent');
      shadow.addColorStop(.28, 'rgba(0,0,0,' + .24 * strength + ')');
      shadow.addColorStop(1, 'transparent');
      context.fillStyle = shadow;
      context.fillRect(0, 0, width, height);

      const project = (distance) => distance < bend ? radius * Math.sin(distance / radius) : bend - distance;
      const projectStrip = (from, to, back) => {
        const strip = clipSheet(clipSheet(outline, crease + from, normal, false), crease + to, normal, true);
        const pa = project(from);
        const pb = project(to);
        const ratio = (pb - pa) / (to - from);
        const offset = crease + pa - ratio * (crease + from);
        const projected = strip.map(({x, y}) => {
          const delta = (ratio - 1) * (x * normal.x + y * normal.y) + offset;
          return {x: x + normal.x * delta, y: y + normal.y * delta};
        });
        return {projected, ratio, offset, back, angle: Math.min((from + to) / (2 * radius), Math.PI)};
      };
      const strips = Array.from({length: 32}, (_, index) =>
        projectStrip(bend * index / 32, bend * (index + 1) / 32, index >= 16)
      );
      if (farCorner > crease + bend) strips.push(projectStrip(bend, farCorner - crease + 1, true));

      // Use the projected back surface as a silhouette, clipped to the page below.
      const exposed = clipSheet(outline, crease, normal, false);
      context.save();
      if (traceSheet(context, exposed)) {
        context.clip();
        const shift = width + height + 64;
        context.translate(-shift, 0);
        context.beginPath();
        for (const strip of strips) {
          if (strip.back) traceSheet(context, strip.projected, true);
        }
        context.fillStyle = '#000';
        context.shadowColor = 'rgba(0,0,0,' + (dark ? .54 : .49) * strength + ')';
        context.shadowBlur = 5 * density;
        context.shadowOffsetX = (shift + 1.5) * density;
        context.shadowOffsetY = 2.5 * density;
        context.fill();
      }
      context.restore();

      for (const {projected, ratio, offset, back, angle} of strips) {
        if (!traceSheet(context, projected)) continue;
        context.save();
        context.clip();
        if (back) {
          const light = Math.round((dark ? 60 : 224) + Math.sin(angle) * (dark ? 49 : 25) - 23 * Math.pow(Math.max(0, -Math.cos(angle)), 4));
          context.fillStyle = 'rgb(' + light + ',' + light + ',' + (light + 4) + ')';
          context.fillRect(0, 0, width, height);
        } else {
          // Keep the moving portrait visible through the curved front surface.
          context.save();
          context.beginPath();
          context.rect(0, 0, width, height);
          const {x, y, width: photoWidth, height: photoHeight, radius: photoRadius} = photoFrame;
          if (context.roundRect) context.roundRect(x, y, photoWidth, photoHeight, photoRadius);
          else context.rect(x, y, photoWidth, photoHeight);
          context.clip('evenodd');
          const change = ratio - 1;
          context.transform(1 + change * normal.x ** 2, change * normal.x * normal.y,
            change * normal.x * normal.y, 1 + change * normal.y ** 2, offset * normal.x, offset * normal.y);
          context.drawImage(texture, 0, 0);
          context.restore();

          const curved = Math.sin(angle);
          const shadowTone = .16 * curved ** 2;
          const highlight = .16 * curved ** 5;
          context.fillStyle = 'rgba(0,0,0,' + shadowTone + ')';
          context.fillRect(0, 0, width, height);
          context.fillStyle = 'rgba(255,255,255,' + highlight + ')';
          context.fillRect(0, 0, width, height);
        }
        context.restore();
      }
    }
  };
  return {
    start,
    render,
    clear: () => sheet.style.removeProperty('clip-path'),
  };
}

function animateCurl(renderer, from, to, duration, paced = false) {
  if (!renderer) return Promise.resolve();
  return new Promise((resolve) => {
    let start;
    const advance = (time) => {
      start ??= time;
      const elapsed = Math.min((time - start) / duration, 1);
      const progress = paced ? elapsed + .085 * Math.sin(2 * Math.PI * elapsed) : elapsed;
      const eased = progress * progress * (3 - 2 * progress);
      renderer.render(from + (to - from) * eased);
      if (elapsed < 1) requestAnimationFrame(advance);
      else {
        renderer.clear();
        resolve();
      }
    };
    requestAnimationFrame(advance);
  });
}

function attachInvitation(dialog, source) {
  const notice = dialog.querySelector('.notice');
  const close = dialog.querySelector('.close-note');
  const download = dialog.querySelector('.download');
  const manualDownload = dialog.querySelector('.manual-download');
  const status = dialog.querySelector('.copy-status');
  const code = dialog.querySelector('.invite code');
  const curl = dialog.querySelector('.invite-curl');
  const flight = dialog.querySelector('.invite-flight');
  const inviteIntro = dialog.querySelector('.invite-intro');
  const inviteDetails = dialog.querySelector('.invite-details');
  const invitationTitle = dialog.querySelector('#emupi-invitation-title');
  const inviteScreen = dialog.querySelector('.invite-screen');
  const confirmScreen = dialog.querySelector('.confirm-screen');
  const confirmOk = dialog.querySelector('.confirm-ok');
  const storeHelp = dialog.querySelector('.store-help');
  const isAndroid = /Android/i.test(navigator.userAgent);
  const isEmbeddedBrowser = /TikTok|musical_ly|BytedanceWebview|trill_|Twitter|;\s*wv\)/i.test(navigator.userAgent);
  const storeUrl = isAndroid
    ? 'https://play.google.com/store/apps/details?id=com.dena.pokota'
    : confirmOk.href;
  const invitationUrl = new URL(location.href);
  const downloadStep = invitationUrl.searchParams.get('download');
  const resumingDownload = downloadStep === 'ready' || downloadStep === 'store';
  invitationUrl.searchParams.delete('download');
  const deviceStoreLabel = isAndroid ? 'Google Playを開く' : 'App Storeを開く';
  const continueUrl = new URL(invitationUrl);
  continueUrl.searchParams.set('download', 'store');
  confirmOk.href = isEmbeddedBrowser ? continueUrl.href : storeUrl;
  const appUrl = 'https://go.dena.my/NHFXJQN';
  manualDownload.href = source === 'x' ? appUrl : storeUrl;
  if (source === 'x') manualDownload.textContent = 'アプリを開く';
  const showBrowserGuide = () => {
    confirmOk.hidden = true;
    storeHelp.hidden = false;
    storeHelp.focus({preventScroll:true});
  };
  confirmOk.addEventListener('click', () => {
    if (!isEmbeddedBrowser) storeHelp.hidden = false;
  });
  let copying = false;
  let openCount = 0;
  let drag = null;
  let suppressPointerClick = false;
  const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
  const showConfirmation = (show) => {
    inviteScreen.hidden = show;
    confirmScreen.hidden = !show;
    storeHelp.hidden = true;
    dialog.setAttribute('aria-labelledby', show ? 'emupi-copy-confirm' : 'emupi-invitation-title');
  };
  const clearFlight = () => {
    flight.hidden = true;
    delete inviteScreen.dataset.photoFlight;
    inviteDetails.style.removeProperty('--landing-offset');
  };
  const preparePhotoFlight = () => {
    const frame = inviteScreen.getBoundingClientRect();
    const cover = inviteIntro.querySelector('.invitation-cover').getBoundingClientRect();
    const portrait = inviteDetails.querySelector('.portrait').getBoundingClientRect();
    // Match the portrait's final position once the shorter card is recentered.
    const landingOffset = (frame.height - inviteDetails.offsetHeight) / 2;
    inviteDetails.style.setProperty('--landing-offset', landingOffset + 'px');
    inviteScreen.dataset.photoFlight = '';
    flight.hidden = false;
    const mix = (from, to, progress) => from + (to - from) * progress;
    return (progress) => {
      const x = mix(cover.left, portrait.left, progress) - frame.left;
      const y = mix(cover.top, portrait.top + landingOffset, Math.pow(progress, 1.28)) - frame.top;
      flight.style.transform = 'translate(' + x + 'px,' + y + 'px)';
      const width = mix(cover.width, portrait.width, progress);
      const height = mix(cover.height, portrait.height, progress);
      flight.style.width = width + 'px';
      flight.style.height = height + 'px';
      flight.style.borderRadius = 50 * progress + '%';
      flight.style.setProperty('--flight-position', mix(39, 50, progress) + '%');
      flight.style.setProperty('--flight-fade', 100 * (1 - progress) + '%');
      return {x, y, width, height, radius: {x: width * progress / 2, y: height * progress / 2}};
    };
  };
  const resetInvitation = () => {
    openCount++;
    clearFlight();
    showConfirmation(false);
    notice.dataset.step = "intro";
    inviteIntro.hidden = false;
    inviteDetails.hidden = true;
    inviteDetails.inert = false;
    invitationTitle.focus({preventScroll:true});
  };
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', (event) => {
    if (notice.dataset.step !== 'details') event.preventDefault();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog && notice.dataset.step === 'details') dialog.close();
  });
  dialog.addEventListener('close', () => {
    if (new URL(location.href).searchParams.has('download')) {
      history.replaceState(history.state, '', invitationUrl);
    }
    dialog.remove();
  }, {once:true});
  const finishTurn = () => {
    clearFlight();
    notice.dataset.step = 'details';
    inviteIntro.hidden = true;
    curl.hidden = true;
    inviteDetails.inert = false;
    dialog.setAttribute('aria-labelledby', 'emupi-center-title');
    download.focus();
  };
  const prepareTurn = () => {
    notice.style.setProperty('--invitation-height', notice.offsetHeight + 'px');
    inviteDetails.hidden = false;
    if (motionPreference.matches) return null;
    const foldSize = parseFloat(getComputedStyle(notice, '::after').width) || 31;
    inviteDetails.inert = true;
    notice.dataset.step = 'turning';
    curl.hidden = false;
    const renderPhoto = preparePhotoFlight();
    const renderer = createInvitationCurl(inviteIntro, curl, foldSize, renderPhoto);
    renderer?.render(renderer.start);
    return renderer;
  };
  notice.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    suppressPointerClick = false;
    if (notice.dataset.step !== 'intro') return;
    const bounds = notice.getBoundingClientRect();
    if (bounds.right - event.clientX > 72 || bounds.bottom - event.clientY > 72) return;
    drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      distance: (.68 * bounds.width + .733 * bounds.height) * .8,
      progress: 0,
      started: false,
      renderer: null,
    };
  });
  notice.addEventListener('pointermove', (event) => {
    if (event.pointerId !== drag?.id) return;
    const distance = .68 * (drag.x - event.clientX) + .733 * (drag.y - event.clientY);
    if (!drag.started) {
      if (distance < 7) return;
      drag.started = true;
      notice.setPointerCapture(event.pointerId);
      drag.renderer = prepareTurn();
    }
    const start = drag.renderer?.start ?? 0;
    const travel = Math.max(0, Math.min((distance - 7) / drag.distance, 1));
    drag.progress = start + (1 - start) * travel;
    drag.renderer?.render(drag.progress);
  });
  const releaseDrag = (event, cancelled) => {
    if (event.pointerId !== drag?.id) return;
    const {progress, renderer, started} = drag;
    drag = null;
    if (!started) return;
    suppressPointerClick = true;
    const shouldOpen = !cancelled && progress > .5;
    const target = shouldOpen ? 1 : (renderer?.start ?? 0);
    animateCurl(renderer, progress, target, 220 + 450 * Math.abs(target - progress)).then(() => {
      if (shouldOpen) finishTurn();
      else {
        curl.hidden = true;
        resetInvitation();
      }
    });
  };
  notice.addEventListener('pointerup', (event) => releaseDrag(event, false));
  notice.addEventListener('pointercancel', (event) => releaseDrag(event, true));
  notice.addEventListener('lostpointercapture', (event) => {
    // Touch can transfer implicit capture from a child to the card.
    if (event.target === notice) releaseDrag(event, true);
  });
  notice.addEventListener('click', (event) => {
    if (suppressPointerClick && event.detail > 0) return;
    if (!dialog.open || notice.dataset.step !== 'intro') return;
    if (event.target !== notice && !inviteIntro.contains(event.target)) return;
    const renderer = prepareTurn();
    animateCurl(renderer, renderer?.start ?? 0, 1, 1550, true).then(finishTurn);
  });
  download.addEventListener('click', async () => {
    if (copying) return;
    copying = true;
    const attempt = openCount;
    try {
      await navigator.clipboard.writeText(code.textContent.trim());
      if (attempt !== openCount) return;
      status.textContent = '';
      manualDownload.hidden = true;
      if (source === 'x') {
        status.textContent = '招待コードをコピーしました。';
        manualDownload.hidden = false;
        location.assign(appUrl);
        return;
      }
      showConfirmation(true);
      const readyUrl = new URL(invitationUrl);
      readyUrl.searchParams.set('download', 'ready');
      try {
        history.replaceState(history.state, '', readyUrl);
      } catch {
        // The OK link can still load the continuation in restricted webviews.
      }
      confirmOk.focus();
    } catch {
      if (attempt !== openCount) return;
      status.textContent = '自動コピーできない場合は、コードを長押ししてコピーしてください。';
      manualDownload.hidden = false;
    } finally {
      copying = false;
    }
  });
  if (resumingDownload) {
    dialog.dataset.resumingDownload = '';
    notice.dataset.step = 'details';
    showConfirmation(true);
    dialog.showModal();
    if (isEmbeddedBrowser) {
      showBrowserGuide();
    } else {
      confirmOk.textContent = deviceStoreLabel;
      confirmOk.focus();
      location.replace(storeUrl);
    }
    return;
  }
  if (source === 'x') {
    const title = inviteDetails.querySelector('h2');
    title.textContent = 'Pococha';
    title.tabIndex = -1;
    inviteDetails.querySelector('.foot').textContent = 'アプリの最初の登録画面で入力してください。';
    download.textContent = '招待コードをコピーしてアプリを開く';
    const appIcon = document.createElement('img');
    appIcon.className = 'x-app-icon';
    appIcon.src = 'https://is1-ssl.mzstatic.com/image/thumb/PurpleSource211/v4/31/56/b3/3156b3c0-348e-d159-ac74-e50b2ddc88be/Placeholder.mill/400x400Icon.ApSiOS01-75.webp';
    appIcon.alt = '';
    appIcon.width = 96;
    appIcon.height = 96;
    appIcon.addEventListener('error', () => appIcon.remove(), {once:true});
    title.before(appIcon);
    inviteDetails.hidden = false;
    finishTurn();
    dialog.showModal();
    title.focus({preventScroll:true});
    return;
  }
  dialog.showModal();
  resetInvitation();
}

export async function showPocochaInvitation(source) {
  const template = document.getElementById('emupi-live-invite-template');
  if (!template || document.getElementById('emupi-live-invite')) return;

  const font = document.createElement('link');
  font.rel = 'stylesheet';
  font.href = 'https://fonts.googleapis.com/css2?family=Shippori+Mincho:wght@500;700&display=swap';
  if (source === 'tiktok') document.head.append(font);

  const style = document.createElement('link');
  style.rel = 'stylesheet';
  style.href = new URL('./invite.css?v=11', import.meta.url).href;
  await new Promise((resolve, reject) => {
    style.addEventListener('load', resolve, {once:true});
    style.addEventListener('error', () => reject(new Error('Pococha invitation stylesheet failed to load')), {once:true});
    document.head.append(style);
  });

  const dialog = template.content.firstElementChild.cloneNode(true);
  dialog.dataset.entry = source;
  document.body.append(dialog);
  attachInvitation(dialog, source);
}
