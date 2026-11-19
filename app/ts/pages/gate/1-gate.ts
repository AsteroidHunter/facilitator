  // the cards the phone page keeps between opens (6-phone.ts, THE CARDS KEPT BETWEEN OPENS) are
  // wiped here: this is the page the board answers with when no sign-in stands (signed out, ended,
  // or never made), so none of the board's cards stay on a phone that is not signed in
  try { indexedDB.deleteDatabase("facilitator-m-copy"); } catch (_) {}

  // the launch picture first, before the steps begin. iOS copies the one this
  // page carries into the icon when it is added and never asks again, so it has
  // to be in place before anyone reaches Add to Home Screen. it paints nothing
  // off iOS, and a painter that did not arrive costs the picture and nothing else
  if (typeof installStartupImage === "function") installStartupImage(SPLASH_LOGO);
  const installed = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const showLogin = () => { document.body.classList.add('login'); document.getElementById('password')!.focus(); };
  if (installed) showLogin();
  else {
    const img = document.querySelector<HTMLImageElement>('.identity img');
    const gap = 400;
    let started = false;
    const run = () => {
      if (started) return; started = true;
      // the identity fades in together, gated on the logo above so the group
      // never appears before its own image has decoded
      ['.identity img','.name','.version'].forEach(sel => document.querySelector(sel)?.classList.add('shown'));
      const steps = document.querySelectorAll('.step');
      if (reduced) {
        document.querySelector('.install-face .card')?.classList.add('shown');
        steps.forEach(row => row.classList.add('shown'));
        document.querySelector('.browser-link')?.classList.add('shown');
        return;
      }
      setTimeout(() => document.querySelector('.install-face .card')?.classList.add('shown'), gap);
      steps.forEach((row,i) => setTimeout(() => row.classList.add('shown'), gap*2 + i*gap));
      setTimeout(() => document.querySelector('.browser-link')?.classList.add('shown'), gap*2 + steps.length*gap);
    };
    // the logo is inlined, so it is ready almost at once; reveal the identity
    // only once it has loaded (and decoded, where the browser offers that
    // signal) so the group never fades in before its own image. load and error
    // events and a short cap are fallbacks, so a missing image can never leave
    // the page blank
    if (img && img.complete && img.naturalWidth > 0) run();
    else if (img) {
      img.addEventListener('load', run, {once:true});
      img.addEventListener('error', run, {once:true});
      if (img.decode) img.decode().then(run, run);
    } else run();
    setTimeout(run, 600);
  }
  document.getElementById('use-browser')!.addEventListener('click', event => { event.preventDefault(); showLogin(); });

  // ---- the keyboard ----------------------------------------------------------
  // the page's floor is the small viewport's height, which the keyboard does
  // not change, and what the visual viewport lacks of it while the password box
  // is focused is the keyboard and its toolbar. the installed app focuses the box
  // as it opens, so the full height cannot be learned from an unfocused frame as
  // the board page learns it. the card's foot is kept the card's own inner
  // padding above that edge. the lockup rises with the card only into the room
  // it has under the status bar; past that the gap between the two closes, down
  // to a small one, and only past that does the lockup give way. the phone's pan
  // is read as where the page's box stands against the visible strip's top, and
  // each lift is that pan less the rise it was meant to be
  const KB_GAP = 18;          // the card's own inner padding (.login-copy, .password)
  const LOCKUP_MARGIN = 8;    // the least room kept between the lockup and the safe area's top
  const LOCKUP_GAP_MIN = 10;  // the least gap kept between the lockup and the card
  const SETTLE_MS = 250;      // the viewport can stop moving without a last event: read it once more
  let keyboardUp = false, applied = '', settleTimer: number | null = null, natural: GateMeasure | null = null;
  // the lockup's and the card's places in the page's box with no lift, read once
  // as the keyboard arrives (and again at a new width) with the lifts and their
  // motion off for the one read: WebKit's computed transform in the middle of a
  // transition is not the one painted, so a place read through a lift drifts
  function measure(body: HTMLElement): GateMeasure{
    body.classList.add('kb-measure');
    const origin = body.getBoundingClientRect().top;
    const lockup = document.querySelector('.identity')!.getBoundingClientRect();
    const card = document.getElementById('login-form')!.getBoundingClientRect();
    body.classList.remove('kb-measure');
    return { width: window.innerWidth, lockupTop: lockup.top - origin, lockupBottom: lockup.bottom - origin,
             cardTop: card.top - origin, cardBottom: card.bottom - origin };
  }
  function placeForKeyboard(){
    const vv = window.visualViewport, body = document.body;
    if (!vv || !body.classList.contains('login')) return;
    const atRest = Math.abs(vv.scale - 1) <= .01;
    const focused = document.activeElement === document.getElementById('password');
    const up = focused && atRest && parseFloat(getComputedStyle(body).minHeight) - vv.height > 1;   // the 100svh
    if (!up){
      if (!keyboardUp) return;
      keyboardUp = false; applied = ''; natural = null;
      body.classList.remove('kb');
      for (const name of ['--kb-lockup', '--kb-card']) body.style.removeProperty(name);
      return;
    }
    keyboardUp = true;
    if (!natural || natural.width !== window.innerWidth) natural = measure(body);
    body.classList.add('kb');
    // the safe area's top: the page's own 24px taken off the body's top padding
    const floor = parseFloat(getComputedStyle(body).paddingTop) - 24 + LOCKUP_MARGIN;
    const need = Math.max(0, natural.cardBottom + KB_GAP - vv.height);
    const lift = Math.min(need, Math.max(0, natural.lockupTop - floor));
    const squeeze = Math.min(need - lift, Math.max(0, natural.cardTop - natural.lockupBottom - LOCKUP_GAP_MIN));
    // how far the phone has panned the page: the box's top against the visible strip's
    const pan = Math.max(0, vv.pageTop - window.scrollY - body.getBoundingClientRect().top);
    const now = [Math.round(pan), Math.round(vv.height), Math.round(need - squeeze), Math.round(need)].join();
    if (now === applied) return;
    applied = now;
    body.style.setProperty('--kb-lockup', Math.round(pan - need + squeeze) + 'px');
    body.style.setProperty('--kb-card', Math.round(pan - need) + 'px');
    clearTimeout(settleTimer);
    settleTimer = setTimeout(placeForKeyboard, SETTLE_MS);
  }
  if (window.visualViewport){
    window.visualViewport.addEventListener('resize', placeForKeyboard);
    window.visualViewport.addEventListener('scroll', placeForKeyboard);
  }
  window.addEventListener('resize', placeForKeyboard);
  window.addEventListener('scroll', placeForKeyboard, { passive: true });
  document.addEventListener('focusin', placeForKeyboard);
  document.addEventListener('focusout', () => requestAnimationFrame(placeForKeyboard));
  document.getElementById('login-form')!.addEventListener('submit', async event => {
    event.preventDefault();
    const face = document.querySelector('.login-face')!;
    const field = document.getElementById<HTMLInputElement>('password')!;
    const button = document.querySelector<HTMLButtonElement>('.connect')!;
    const note = document.querySelector('.note')!;
    button.disabled = true; note.textContent = ''; face.classList.remove('bad','good');
    try {
      const response = await fetch('/auth/login', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:field.value}),cache:'no-store'});
      const answer = await response.json();
      if (!response.ok) { face.classList.add('bad'); note.textContent = answer.error || 'Could not sign in.'; return; }
      face.classList.add('good'); note.textContent = 'Connected';
      setTimeout(() => location.replace('/m'), 250);
    } catch (_) { note.textContent = "Your board isn't answering. Try again."; }
    finally { button.disabled = false; }
  });
