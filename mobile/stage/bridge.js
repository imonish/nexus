/*
 * bridge.js: connects the lion (stage.js) to the app.
 *
 * The app sends its state with NexusLion.set({...}); this page only draws. It answers with small
 * JSON messages: hello, ready, failed, slow, hour, day, mid. Everything the lion does has a meaning:
 *   its light  = the hub connection and the last quick scene
 *   its eyes   = awake, or asleep in the Sleep scene
 *   its hairs  = particles that become your voice, or a device's battery number
 *
 * The moods and the framing come from the design preview of the Home screen.
 */
'use strict';
(() => {
  const { rig, sunRig } = window.NexusStage;
  const $ = (id) => document.getElementById(id);
  const canvas = $('stage');
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

  /* ---------- light for each mood ---------- */

  rig('home', { mist: 0.1, keyD: [0.6, 0.6, 0.52], keyC: [2.4, 1.52, 0.8], fillC: [0.12, 0.13, 0.17], rimC: [1.1, 0.7, 0.36], rim2C: [1.2, 0.6, 0.24], sky: [0.05, 0.05, 0.06], bgA: [0.05, 0.045, 0.05], bgB: [0.008, 0.006, 0.006], haze: [0.13, 0.075, 0.035], haze2: [0.09, 0.04, 0.015], dustA: [1, 0.85, 0.6], dust: 0.9 });
  rig('focus', { mist: 0.1, keyD: [-0.4, 0.78, 0.55], keyC: [1.5, 1.62, 1.75], fillD: [0.75, 0.05, 0.6], fillC: [0.1, 0.125, 0.155], rimC: [0.4, 0.5, 0.64], rim2C: [0.3, 0.38, 0.5], sky: [0.05, 0.06, 0.07], bgA: [0.075, 0.092, 0.108], bgB: [0.016, 0.02, 0.025], haze: [0.05, 0.065, 0.08], haze2: [0, 0, 0], dust: 0.1, sat: 0.74, eye: 0.05, bloom: 0.22 });
  rig('gaming', { mist: 0.1, keyD: [0.82, 0.22, 0.46], keyC: [2.3, 0.26, 0.2], fillD: [-0.8, 0.1, 0.55], fillC: [0.02, 0.26, 0.22], rimC: [0.12, 1.7, 1.15], rim2C: [2.1, 0.22, 0.3], sky: [0.02, 0.03, 0.035], bgA: [0.055, 0.012, 0.028], bgB: [0.004, 0.006, 0.01], haze: [0.015, 0.12, 0.095], haze2: [0.2, 0.018, 0.03], dustA: [0.4, 1, 0.8], dustB: [1, 0.38, 0.3], dust: 1, eye: 0.4, bloom: 0.5, sat: 1.1, sparkA: [1, 0.3, 0.22], sparkB: [0.25, 1, 0.75] });
  rig('movie', { mist: 0.05, keyD: [-0.95, 0.22, 0.1], keyC: [1.7, 0.98, 0.48], fillC: [0.022, 0.03, 0.05], rimC: [1.2, 0.66, 0.28], rim2C: [0.09, 0.12, 0.22], sky: [0.012, 0.012, 0.016], bgA: [0.034, 0.02, 0.013], bgB: [0.004, 0.003, 0.004], haze: [0.21, 0.115, 0.048], haze2: [0, 0, 0], beam: [-0.34, 0.3, 1.8, 0], dustA: [1, 0.8, 0.5], dustB: [1, 0.7, 0.4], dust: 1, vig: 0.75, flicker: 0.1 });
  rig('sleep', { mist: 0.2, keyD: [-0.35, 0.9, 0.25], keyC: [0.2, 0.29, 0.47], fillC: [0.018, 0.028, 0.052], rimC: [0.26, 0.48, 0.98], rim2C: [0.05, 0.08, 0.16], sky: [0.012, 0.018, 0.032], bgA: [0.016, 0.026, 0.058], bgB: [0.002, 0.003, 0.008], haze: [0.02, 0.045, 0.1], haze2: [0, 0, 0], dust: 0.35, eye: 0, lids: 1, sat: 0.92, fog: 1 });
  rig('lost', { mist: 0, keyC: [0, 0, 0], fillC: [0.002, 0.003, 0.006], rimC: [0.022, 0.04, 0.075], rim2C: [0.02, 0.01, 0.005], sky: [0, 0, 0], ground: [0, 0, 0], bgA: [0.01, 0.014, 0.022], bgB: [0.002, 0.003, 0.005], haze: [0.004, 0.008, 0.014], haze2: [0, 0, 0], eye: 1.5, eyeLit: 0, dust: 0.12, lids: 0.12 });
  rig('talk', { keyC: [1.2, 0.7, 0.34], bgA: [0.012, 0.02, 0.036], bgB: [0.002, 0.003, 0.006], haze: [0.01, 0.026, 0.05], haze2: [0.03, 0.012, 0.004], dust: 0.5, bloom: 0.5, cutoff: 0.5 });
  rig('points', { keyC: [2.3, 1.25, 0.55], fillC: [0.1, 0.2, 0.42], rimC: [0.5, 1.0, 1.9], rim2C: [1.7, 0.72, 0.22], bgA: [0.01, 0.016, 0.028], bgB: [0, 0, 0], haze: [0.01, 0.026, 0.05], haze2: [0.03, 0.012, 0.004], dust: 0.3, bloom: 0.55, eye: 0.5, sat: 1.12 });
  const SCENES = ['home', 'focus', 'gaming', 'movie', 'sleep'];

  /* ---------- talking to the app ---------- */

  const post = (message) => {
    const text = JSON.stringify(message);
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(text);
    else if (window.parent !== window) window.parent.postMessage(text, window.location.origin);
  };
  const told = {};
  const tell = (type, key, value) => {
    if (told[type] === value) return;
    told[type] = value;
    post({ type, [key]: value });
  };

  /* What the app last sent. `top`, `hi` and `low` say where the screen leaves room for the lion. */
  const state = { view: 'a', live: true, talking: false, scene: null, hour: 12, shape: null, running: true, still: false, top: 60, hi: 130, low: 480 };
  let stage = null;
  let S = null;

  /* ---------- camera: put the lion where this screen has room for it ---------- */

  function frame(jump) {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const { view, top, hi, low } = state;
    let yaw = 0.17;
    let pitch = 0;
    let ppu;
    let ox;
    let mid;
    if (view === 'b') {
      ppu = clamp((low - hi) / 1.1, W / 1.34, W / 1.17);
      mid = hi + 0.55 * ppu;
      ox = W - 16 - 0.585 * ppu;
      yaw = -1.0;
      pitch = 0.02;
      S.biasTo = [0, 0];
    } else if (view === 'c') {
      ppu = Math.min(W / 1.1, (low - hi) / 1.17);
      mid = (low + hi) / 2;
      ox = W * 0.54;
      yaw = -0.3;
      S.biasTo = [-0.1, 0];
    } else {
      ppu = Math.min(W / 1.0, (low - top) / 1.2);
      mid = (low + top) / 2 - 4;
      ox = W * 0.492;
      S.biasTo = [0.1, 0];
    }
    ppu = Math.max(ppu, 80); // never upside down on a tiny window
    if (state.scene === 'sleep') S.biasTo = [S.biasTo[0], 0.15];
    const oy = mid - 0.055 * ppu;
    const cam = { yaw, pitch, w: W / ppu, h: H / ppu, x: (ox - W / 2) / W, y: (H / 2 - oy) / H };
    S.camTo = { ...S.camTo, ...cam };
    if (jump) Object.assign(S.cam, cam);
    S.ring = { x: 0, y: (H / 2 - mid) / H, r: S.morphTo ? 0.37 : Math.min(0.295, ((mid - top) * 0.78) / W) };
    tell('mid', 'y', Math.round(mid));
  }

  /* ---------- light: decided in one place ---------- */

  function light(speed) {
    let mood = 'night';
    if (!state.live) mood = 'lost';
    else if (state.talking) mood = 'talk';
    else if (SCENES.includes(state.scene)) mood = state.scene;
    else if (state.view === 'b') mood = sunRig(state.hour);
    else if (state.view === 'c') mood = 'points';
    stage.setRig(mood, speed || (state.live ? 2.0 : 5));
    const sunny = typeof mood === 'object' && mood.ink < 0.5;
    if (typeof mood === 'object') {
      S.rigTo.dust = sunny ? 0.16 : 0.55;
      S.rigTo.grain = sunny ? 0.018 : 0.034;
    }
    tell('day', 'day', sunny); // a bright sky needs dark text
  }

  /* ---------- the lion's hairs: a ring for your voice, or a number ---------- */

  const drawNumber = (text) =>
    stage.drawShape((x, w, h) => {
      x.font = '400 296px "Host Grotesk", sans-serif';
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillText(text, w / 2, h / 2 + 8, w - 10);
    });

  let shapeTimer = 0;
  function particles(before) {
    clearTimeout(shapeTimer);
    if (state.talking) {
      S.morphTo = 0;
      if (!before.shape) S.morph = 0;
      S.disTo = 1;
      return;
    }
    S.levelTo = 0;
    if (!state.shape) {
      S.disTo = 0;
      return;
    }
    const form = () => {
      drawNumber(state.shape);
      S.morphTo = 1;
      S.disTo = 1;
      frame(false);
    };
    if (before.shape && before.shape !== state.shape) {
      S.disTo = 0.5; // let go of the old number first
      shapeTimer = setTimeout(form, 380);
    } else {
      if (!before.talking) S.morph = 1;
      form();
    }
  }

  /* ---------- what the app may ask for ---------- */

  function apply(before, jump) {
    const changed = (key) => jump || before[key] !== state[key];
    S.still = state.still;
    if (changed('view')) {
      S.pointsTo = state.view === 'c' ? 1 : 0;
      if (jump) S.points = S.pointsTo;
    }
    if (changed('talking') || changed('shape')) particles(before);
    frame(jump);
    if (['view', 'live', 'talking', 'scene', 'hour'].some(changed)) {
      light(jump ? 60 : changed('talking') ? 4 : changed('hour') ? 7 : 0);
    }
    if (jump) return;
    if (changed('running')) run();
    else if (['view', 'live', 'talking', 'scene', 'shape', 'still'].some(changed)) wakeUp();
    else if (resting) wakeUp(3); // the sun moved a little: long enough to draw that
  }

  function run() {
    restTimers.forEach(clearTimeout);
    resting = false;
    if (state.running) {
      wakeUp();
      stage.start();
    } else stage.stop();
  }

  window.NexusLion = {
    set(next) {
      const before = { ...state };
      for (const key of Object.keys(state)) if (next[key] !== undefined) state[key] = next[key];
      if (S) apply(before, false);
    },
    level(value) {
      if (S && state.talking) S.levelTo = clamp(value, 0, 0.95);
    },
  };

  /* ---------- the lion follows your finger ---------- */

  let press = null;
  let sun = null;
  let idleTimer = 0;
  let restTimers = [];
  let resting = false;
  /*
   * Nobody is touching the screen: draw less and less, then hold still. A phone that lies on the
   * table with Home open got 41 °C warm before this. A touch, or news from the app, wakes it.
   */
  function wakeUp(forSeconds = 60) {
    if (!S || !state.running) return;
    S.eco = 0;
    if (resting) stage.start();
    resting = false;
    restTimers.forEach(clearTimeout);
    const later = (seconds, act) => setTimeout(() => state.talking || act(), seconds * 1000);
    restTimers = [
      later(7, () => (S.eco = 2)),
      later(20, () => (S.eco = 3)),
      later(forSeconds, () => {
        resting = true;
        stage.stop();
      }),
    ];
  }
  const H0 = 5.4; // the sun can be dragged from dawn
  const H1 = 20; // until night
  canvas.addEventListener('pointerdown', (e) => {
    press = { d: 0, x: e.clientX, y: e.clientY };
    if (state.view === 'b') sun = { x: e.clientX, hour: clamp(state.hour, H0, H1) };
    wakeUp();
  });
  addEventListener(
    'pointermove',
    (e) => {
      if (!S) return;
      const x = e.clientX / window.innerWidth;
      const y = e.clientY / window.innerHeight;
      const eye = 0.5 - S.cam.y;
      S.touch = [x, y];
      S.pushTo = e.pointerType === 'mouse' ? 0.45 : 1;
      S.lookTo =
        state.view === 'b'
          ? [clamp(-1.5 + x * 1.6, -1.5, 0.4), clamp((eye - y) * 1.6, -1, 1)]
          : [clamp((x - 0.5) * 2.1, -1.25, 1.25), clamp((eye - y) * 2.0, -1, 1)];
      if (press) {
        press.d += Math.hypot(e.clientX - press.x, e.clientY - press.y);
        press.x = e.clientX;
        press.y = e.clientY;
        if (press.d > 46 && state.view !== 'b') S.calmTo = 1; // stroked: it closes its eyes
      }
      if (sun) {
        const hour = clamp(sun.hour - ((e.clientX - sun.x) / window.innerWidth) * (H1 - H0), H0, H1);
        post({ type: 'hour', hour: Math.round(hour * 100) / 100 });
      }
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        S.lookTo = [0, 0];
        S.pushTo = 0;
      }, 2600);
      wakeUp();
    },
    { passive: true },
  );
  for (const type of ['pointerup', 'pointercancel']) {
    addEventListener(type, () => {
      press = null;
      sun = null;
      if (S) {
        S.calmTo = 0;
        S.pushTo = 0;
      }
    });
  }

  /* ---------- a phone that can't keep up gets the still picture instead ---------- */

  let ticks = 0;
  let since = 0;
  let slowChecks = 0;
  function watchSpeed(seconds) {
    ticks += 1;
    if (seconds - since < 3) return;
    const fps = ticks / (seconds - since);
    const measured = since > 0 && seconds - since < 6; // a longer gap means it was paused
    since = seconds;
    ticks = 0;
    if (!measured || document.hidden) return;
    slowChecks = fps < 18 ? slowChecks + 1 : 0;
    if (slowChecks >= 3) tell('slow', 'fps', Math.round(fps));
  }

  /* ---------- start ---------- */

  const bytesOf = (base64) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

  async function start() {
    post({ type: 'hello' });
    const holder = $('lion');
    const image = await createImageBitmap(new Blob([bytesOf(holder.textContent.trim())], { type: 'image/webp' }), {
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
    });
    holder.remove(); // 3 MB of text that is not needed any more
    await document.fonts.load('400 100px "Host Grotesk"', '0123456789%').catch(() => {});
    stage = await window.NexusStage.create(canvas, { image, meta: JSON.parse($('meta').textContent) });
    image.close();
    S = stage.S;
    S.onStep = watchSpeed;
    apply({ ...state, shape: null, talking: false }, true);
    await stage.settle();
    S.wake = state.still ? 1 : 0;
    addEventListener('resize', () => {
      frame(true);
      wakeUp();
    });
    run();
    post({ type: 'ready' });
  }

  canvas.addEventListener('webglcontextlost', () => post({ type: 'failed', reason: 'The phone took the graphics back' }));
  start().catch((error) => post({ type: 'failed', reason: String(error && error.message) }));
})();
