import * as THREE from 'three';
import { createTiles } from './tiles.js?v=12';
import { createSpace } from './space.js';

const $ = id => document.getElementById(id);
// iOS Safari page zoom (pinch / double tap outside the globe) blows the whole UI up; block it.
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
document.addEventListener('dblclick', e => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', e => { if (e.touches.length > 1 || (typeof e.scale === 'number' && e.scale !== 1)) e.preventDefault(); }, { passive: false });
const D2R = Math.PI / 180, R2D = 180 / Math.PI;
const norm = a => ((a % 360) + 360) % 360;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const M = window.Motion;
const spring = (from, to, onUpdate, opts = {}) => M.animate(from, to, { type: 'spring', stiffness: 380, damping: 36, ...opts, onUpdate });

// ---------- icons (Lucide, ISC) ----------
const ICONS = {
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  pause: '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',
  sparkles: '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/>',
  download: '<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  'trash-2': '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>'
};
const icon = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;
document.querySelectorAll('[data-i]').forEach(e => { e.innerHTML = icon(e.dataset.i) + e.innerHTML; });

// ---------- astronomy (earth-fixed frame: +x = lon 0, +y = north pole, -z = lon 90E) ----------
const ll2v = (lat, lon, r = 1) => new THREE.Vector3(
  r * Math.cos(lat * D2R) * Math.cos(lon * D2R), r * Math.sin(lat * D2R), -r * Math.cos(lat * D2R) * Math.sin(lon * D2R));
const days = ms => ms / 86400000 + 2440587.5 - 2451545.0;
const gmst = n => norm(280.46061837 + 360.98564736629 * n);
function ecl2v(lam, bet, n) {
  const e = (23.439 - 0.0000004 * n) * D2R, l = lam * D2R, b = bet * D2R;
  const x = Math.cos(b) * Math.cos(l), y = Math.cos(b) * Math.sin(l), z = Math.sin(b);
  const ye = y * Math.cos(e) - z * Math.sin(e), ze = y * Math.sin(e) + z * Math.cos(e);
  const ra = Math.atan2(ye, x) * R2D, dec = Math.asin(ze) * R2D, lon = norm(ra - gmst(n) + 180) - 180;
  return { v: ll2v(dec, lon), lat: dec, lon };
}
function sunPos(n) {
  const L = norm(280.460 + 0.9856474 * n), g = norm(357.528 + 0.9856003 * n) * D2R;
  return ecl2v(L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g), 0, n);
}
function moonPos(n) {
  const L = 218.316 + 13.176396 * n, Mm = (134.963 + 13.064993 * n) * D2R, F = (93.272 + 13.229350 * n) * D2R;
  return ecl2v(L + 6.289 * Math.sin(Mm), 5.128 * Math.sin(F), n);
}
// JPL approximate orbital elements (J2000) and rates per century
const EL = {
  '수성': [0.38709927,0.20563593,7.00497902,252.25032350,77.45779628,48.33076593, 0.00000037,0.00001906,-0.00594749,149472.67411175,0.16047689,-0.12534081],
  '금성': [0.72333566,0.00677672,3.39467605,181.97909950,131.60246718,76.67984255, 0.00000390,-0.00004107,-0.00078890,58517.81538729,0.00268329,-0.27769418],
  E: [1.00000261,0.01671123,-0.00001531,100.46457166,102.93768193,0, 0.00000562,-0.00004392,-0.01294668,35999.37244981,0.32327364,0],
  '화성': [1.52371034,0.09339410,1.84969142,-4.55343205,-23.94362959,49.55953891, 0.00001847,0.00007882,-0.00813131,19140.30268499,0.44441088,-0.29257343],
  '목성': [5.20288700,0.04838624,1.30439695,34.39644051,14.72847983,100.47390909, -0.00011607,-0.00013253,-0.00183714,3034.74612775,0.21252668,0.20469106],
  '토성': [9.53667594,0.05386179,2.48599187,49.95424423,92.59887831,113.66242448, -0.00125060,-0.00050991,0.00193609,1222.49362201,-0.41897216,-0.28867794]
};
function helio(k, T) {
  const p = EL[k], a = p[0] + p[6] * T, e = p[1] + p[7] * T, I = (p[2] + p[8] * T) * D2R,
    L = p[3] + p[9] * T, wb = p[4] + p[10] * T, O = p[5] + p[11] * T;
  const w = (wb - O) * D2R, Ma = norm(L - wb) * D2R, Om = O * D2R;
  let E = Ma; for (let i = 0; i < 8; i++) E -= (E - e * Math.sin(E) - Ma) / (1 - e * Math.cos(E));
  const xp = a * (Math.cos(E) - e), yp = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const cw = Math.cos(w), sw = Math.sin(w), cO = Math.cos(Om), sO = Math.sin(Om), cI = Math.cos(I), sI = Math.sin(I);
  return [(cw * cO - sw * sO * cI) * xp + (-sw * cO - cw * sO * cI) * yp, (cw * sO + sw * cO * cI) * xp + (-sw * sO + cw * cO * cI) * yp, sw * sI * xp + cw * sI * yp];
}
function planetPos(k, n) {
  const T = n / 36525, p = helio(k, T), e = helio('E', T), x = p[0] - e[0], y = p[1] - e[1], z = p[2] - e[2];
  return ecl2v(Math.atan2(y, x) * R2D, Math.atan2(z, Math.hypot(x, y)) * R2D, n).v;
}

// ---------- renderer & globe ----------
const canvas = $('c');
// Phones get a lighter memory budget. If the last launch never got past its first seconds
// (Safari kills the tab when it runs out of memory), open in safe mode with low-res textures.
const MOBILE = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
const LS = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} } };
const QS = new URLSearchParams(location.search);
if (QS.has('full')) LS.set('pg-safe', null);
const CRASHED = LS.get('pg-boot') === '1' && !QS.has('full');
if (CRASHED || QS.has('safe')) LS.set('pg-safe', '1');
const SAFE = LS.get('pg-safe') === '1';
LS.set('pg-boot', '1');
setTimeout(() => LS.set('pg-boot', null), 10000);
// leaving on purpose (switching apps, closing the tab) is not a crash
addEventListener('pagehide', () => LS.set('pg-boot', null));
document.addEventListener('visibilitychange', () => { if (document.hidden) LS.set('pg-boot', null); });
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
const DPR = Math.min(devicePixelRatio || 1, SAFE ? 1.5 : MOBILE ? 2 : 3);
renderer.setPixelRatio(DPR);
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.3;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 1000);
// ---------- Maps-style globe gestures: the spot under your finger stays under your finger ----------
const MIN_ALT = 0.00002, MAX_ALT = 8;
const controls = { enabled: true, update() {} };

const nav = (() => {
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), sph = new THREE.Sphere(new THREE.Vector3(), 1), hitV = new THREE.Vector3();
  const pts = new Map();
  const LO = Math.log(MIN_ALT), HI = Math.log(MAX_ALT);
  let anchor = null, lastGap = 0, lastAng = 0, vel = null, vAvg = null, zoomVel = 0, lastT = 0, moved = false, dirty = false;
  let rawLog = null;            // unclamped log-altitude while a gesture stretches past the limits
  let twoTap = null, tapTimer = 0, lastTap = null, dragZoom = null, down = null, anim = null;
  function hit(x, y) { // point on the unit sphere under a screen point (closest silhouette point if off-globe)
    ndc.set(x / innerWidth * 2 - 1, -y / innerHeight * 2 + 1); ray.setFromCamera(ndc, camera);
    if (ray.ray.intersectSphere(sph, hitV)) return hitV.clone().normalize();
    const t = -ray.ray.origin.dot(ray.ray.direction);
    return ray.ray.origin.clone().addScaledVector(ray.ray.direction, t).normalize();
  }
  const onGlobe = (x, y) => { ndc.set(x / innerWidth * 2 - 1, -y / innerHeight * 2 + 1); ray.setFromCamera(ndc, camera); return !!ray.ray.intersectSphere(sph, hitV); };
  const rot = q => { camera.position.applyQuaternion(q); camera.quaternion.premultiply(q); };
  const keep = (P, x, y) => { const now = hit(x, y); const q = new THREE.Quaternion().setFromUnitVectors(now, P); rot(q); return q; };
  const alt = () => camera.position.length() - 1;
  // Closest zoom is a plain stop: springing back there read as "the zoom dropped by itself". Only the far limit
  // is a rubber band: the globe follows the fingers at a quarter of the speed, then springs back.
  const band = L => L < LO ? LO : L > HI ? HI + (L - HI) * 0.25 / (1 + (L - HI) * 0.5) : L;
  const unband = L => { const b = Math.min(L - HI, 0.49); return b > 0 ? HI + b / (0.25 - 0.5 * b) : L; }; // grabbing it mid-stretch must not jump
  const setLog = L => { rawLog = Math.max(LO, L); camera.position.setLength(1 + Math.exp(band(L))); };
  const setAltHard = a => { rawLog = null; camera.position.setLength(1 + Math.max(MIN_ALT, Math.min(MAX_ALT, a))); };
  const mid = () => { const v = [...pts.values()]; return v.length === 2 ? { x: (v[0].x + v[1].x) / 2, y: (v[0].y + v[1].y) / 2, g: Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y), a: Math.atan2(v[1].y - v[0].y, v[1].x - v[0].x) } : { ...v[0], g: 0, a: 0 }; };
  function regrip() { const m = mid(); anchor = hit(m.x, m.y); lastGap = m.g; lastAng = m.a; }
  function stopAll() { vel = null; vAvg = null; zoomVel = 0; anim?.stop(); anim = null; if (flight) flight = null; }
  // zoom by a factor while the point under (x, y) stays put
  function zoomAt(x, y, factor, dur = 0.42) {
    const P = hit(x, y), a0 = Math.log(alt()), a1 = Math.max(LO, Math.min(HI, a0 + Math.log(factor)));
    anim?.stop();
    anim = M.animate(0, 1, { duration: dur, ease: [0.2, 0.8, 0.2, 1], onUpdate: k => { setLog(a0 + (a1 - a0) * k); keep(P, x, y); }, onComplete: () => { anim = null; rawLog = null; } });
  }
  function settle() { // spring back inside the limits after a stretch
    if (rawLog == null) return;
    const from = band(rawLog), to = Math.max(LO, Math.min(HI, from)); rawLog = null;
    if (Math.abs(to - from) < 1e-4) return;
    anim = M.animate(from, to, { type: 'spring', stiffness: 260, damping: 30, onUpdate: L => camera.position.setLength(1 + Math.exp(L)), onComplete: () => { anim = null; } });
  }
  canvas.addEventListener('pointerdown', e => {
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
    stopAll();
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size > 2) return;
    rawLog = unband(Math.max(LO, Math.log(alt())));
    regrip(); lastT = performance.now(); moved = false; dirty = false;
    twoTap = pts.size === 2 ? { t: performance.now() } : null;
    if (pts.size === 1) {
      down = { x: e.clientX, y: e.clientY, t: performance.now() };
      // second touch of a double tap that keeps holding: drag up/down to zoom (one-handed, like Maps)
      if (lastTap && performance.now() - lastTap.t < 350 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
        clearTimeout(tapTimer); dragZoom = { x: lastTap.x, y: lastTap.y, y0: e.clientY, L0: rawLog, P: hit(lastTap.x, lastTap.y), used: false };
      } else dragZoom = null;
    } else { down = null; dragZoom = null; }
  });
  canvas.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); dirty = true;
  });
  function gesture(dt) { // runs once per frame with the latest finger positions
    if (!dirty || pts.size > 2) return; dirty = false;
    const m = mid(); lastT = performance.now();
    if (dragZoom) {
      const dy = m.y - dragZoom.y0;
      if (Math.abs(dy) > 4) dragZoom.used = moved = true;
      if (dragZoom.used) { setLog(dragZoom.L0 - dy / 110); keep(dragZoom.P, dragZoom.x, dragZoom.y); }
      return;
    }
    if (!anchor) return;
    if (pts.size === 2 && lastGap > 0 && m.g > 0) {
      const r = lastGap / m.g;
      if (Math.abs(r - 1) > 1e-4) { setLog((rawLog ?? Math.log(alt())) + Math.log(r)); zoomVel = zoomVel * 0.6 + 0.4 * Math.log(r) / dt; moved = true; }
      let da = m.a - lastAng; da = Math.atan2(Math.sin(da), Math.cos(da));
      if (Math.abs(da) > 1e-4) { rot(new THREE.Quaternion().setFromAxisAngle(anchor, da)); moved = true; } // twist
      lastGap = m.g; lastAng = m.a;
    }
    if (down && Math.hypot(m.x - down.x, m.y - down.y) > 6) moved = true;
    const q = keep(anchor, m.x, m.y);
    const ang = 2 * Math.acos(Math.min(1, Math.abs(q.w)));
    if (ang > 1e-7) {
      const axis = new THREE.Vector3(q.x, q.y, q.z).normalize().multiplyScalar(Math.sign(q.w) || 1), w = ang / dt;
      vAvg = vAvg ? vAvg.multiplyScalar(0.5).add(axis.multiplyScalar(w * 0.5)) : axis.multiplyScalar(w);
      vel = { axis: vAvg.clone().normalize(), w: vAvg.length() };
    }
  }
  const up = e => {
    if (!pts.has(e.pointerId)) return;
    const wasTwo = pts.size === 2, p0 = pts.get(e.pointerId);
    pts.delete(e.pointerId);
    if (wasTwo && twoTap && !moved && performance.now() - twoTap.t < 300) { // two-finger tap: zoom out around the fingers
      const o = [...pts.values()][0] || p0; zoomAt((o.x + p0.x) / 2, (o.y + p0.y) / 2, 2.6); haptic();
    }
    if (pts.size) { regrip(); vel = null; vAvg = null; zoomVel = 0; down = null; return; } // lifting one finger never jumps
    anchor = null;
    if (dragZoom) { const used = dragZoom.used; dragZoom = null; lastTap = null; if (!used) { zoomAt(e.clientX, e.clientY, 0.4); haptic(); } settle(); return; }
    if (performance.now() - lastT > 80) { vel = null; zoomVel = 0; }
    if (vel && vel.w > 25) vel.w = 25;
    if (!wasTwo) zoomVel = 0;
    if (rawLog != null && rawLog > HI) { zoomVel = 0; settle(); } else rawLog = null;
    // taps
    if (down && !moved && performance.now() - down.t < 450 && !wasTwo) {
      const x = e.clientX, y = e.clientY;
      if (api.onPinTap?.(x, y)) { lastTap = null; return; }
      if (lastTap && performance.now() - lastTap.t < 350 && Math.hypot(x - lastTap.x, y - lastTap.y) < 40) { clearTimeout(tapTimer); lastTap = null; zoomAt(x, y, 0.4); haptic(); return; }
      lastTap = { x, y, t: performance.now() };
      clearTimeout(tapTimer); tapTimer = setTimeout(() => { lastTap = null; api.onTap?.(x, y, onGlobe(x, y)); }, 350);
    }
    down = null;
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', e => {
    e.preventDefault(); stopAll();
    const P = hit(e.clientX, e.clientY);
    setAltHard(alt() * Math.exp(e.deltaY * 0.0015)); keep(P, e.clientX, e.clientY);
  }, { passive: false });
  // heading: angle between screen-up and north at the view centre
  function heading() {
    const f = camera.getWorldDirection(new THREE.Vector3()), upv = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const north = new THREE.Vector3(0, 1, 0).projectOnPlane(f); if (north.lengthSq() < 1e-6) return 0; north.normalize();
    return Math.atan2(new THREE.Vector3().crossVectors(upv, north).dot(f), upv.dot(north));
  }
  function northUp() {
    stopAll(); const h0 = heading(), f = camera.getWorldDirection(new THREE.Vector3()).negate();
    let prev = 0;
    anim = M.animate(0, 1, { duration: 0.5, ease: [0.2, 0.8, 0.2, 1], onUpdate: k => { const a = -h0 * k; rot(new THREE.Quaternion().setFromAxisAngle(f, a - prev)); prev = a; }, onComplete: () => { anim = null; } });
  }
  const api = {
    heading, northUp, zoomAt,
    frame(dt) { // inertia (glide), like Maps
      if (pts.size) { gesture(Math.max(dt, 1 / 120)); return; }
      if (flight || anim) return;
      if (vel && vel.w > 0.0005) { rot(new THREE.Quaternion().setFromAxisAngle(vel.axis, vel.w * dt)); vel.w *= Math.exp(-dt * 4.5); } else vel = null;
      if (Math.abs(zoomVel) > 0.02) { setAltHard(alt() * Math.exp(zoomVel * dt)); zoomVel *= Math.exp(-dt * 6); } else zoomVel = 0;
    }
  };
  return api;
})();
// light haptic tick on iPhone (Safari 18 fires one when a switch control toggles); silent elsewhere
const haptic = (() => {
  const l = document.createElement('label'), i = document.createElement('input');
  i.type = 'checkbox'; i.setAttribute('switch', ''); l.appendChild(i);
  l.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none;left:-9px;top:-9px';
  document.body.appendChild(l);
  return () => { try { l.click(); } catch (e) {} };
})();

{ const n0 = days(Date.now()), s0 = sunPos(n0); camera.position.copy(ll2v(Math.max(-35, Math.min(35, s0.lat + 15)), s0.lon - 55, innerWidth < innerHeight ? 4.8 : 3.4)); camera.lookAt(0, 0, 0); }

THREE.DefaultLoadingManager.onProgress = (u, a, b) => { const el = $('load'); if (el && el.style.opacity !== '0') el.textContent = `지구를 불러오는 중 ${Math.round(a / b * 100)}%`; };
const loader = new THREE.TextureLoader();
const aniso = renderer.capabilities.getMaxAnisotropy();
// After the GPU has the pixels, let go of the decoded image so the tab doesn't hold every texture twice.
const freeAfterUpload = t => { if (!MOBILE) return; t.onUpdate = () => { const im = t.image; if (im && im.width) t.image = { width: im.width, height: im.height }; t.onUpdate = null; }; };
const tex = (url, srgb = true, red = false) => new Promise(res => loader.load(url, t => {
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = aniso; t.wrapS = THREE.RepeatWrapping;
  if (red) t.format = THREE.RedFormat; // grayscale maps: 1 byte per texel instead of 4
  freeAfterUpload(t); res(t);
}, undefined, () => res(null)));
const px1 = rgba => { const t = new THREE.DataTexture(new Uint8Array(rgba), 1, 1); t.needsUpdate = true; return t; };

const sunDir = new THREE.Vector3(1, 0, 0);
const cloudOff = { value: 0 };
const cloudU = { tex: { value: null }, chan: { value: new THREE.Vector4(1, 0, 0, 0) }, live: { value: 0 } };
const visitTex = new THREE.CanvasTexture(document.createElement('canvas'));
const earthMat = new THREE.ShaderMaterial({
  uniforms: { day: { value: px1([20, 40, 80, 255]) }, night: { value: px1([0, 0, 0, 255]) }, spec: { value: px1([0, 0, 0, 255]) },
    nrm: { value: px1([128, 128, 255, 255]) }, clouds: cloudU.tex, cch: cloudU.chan, clive: cloudU.live, visit: { value: px1([0, 0, 0, 255]) },
    cOff: cloudOff, sun: { value: sunDir } },
  vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vW;
    void main(){ vUv=uv; vN=normalize(position); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform sampler2D day, night, spec, nrm, clouds, visit; uniform float cOff, clive; uniform vec4 cch; uniform vec3 sun;
    varying vec2 vUv; varying vec3 vN; varying vec3 vW;
    void main(){
      vec3 N0 = normalize(vN), L = normalize(sun), V = normalize(cameraPosition - vW);
      vec3 T = normalize(vec3(-N0.z, 0., N0.x) + 1e-5), B = cross(N0, T);
      vec3 tn = texture2D(nrm, vUv).xyz * 2. - 1.;
      vec3 N = normalize(T * tn.x * 0.9 + B * tn.y * 0.9 + N0 * tn.z);
      float d0 = dot(N0, L), d = dot(N, L);
      float lit = smoothstep(-0.06, 0.10, d0);
      vec3 dc = texture2D(day, vUv).rgb, nc = texture2D(night, vUv).rgb;
      float water = texture2D(spec, vUv).r;
      float cs = dot(texture2D(clouds, vUv + vec2(cOff * (1. - clive), 0.) - vec2(L.x, L.y) * 0.0015), cch);
      vec2 vis = texture2D(visit, vUv).rg;
      vec3 H = normalize(L + V);
      float ndh = max(dot(N0, H), 0.);
      float fres = 0.04 + 0.96 * pow(1. - max(dot(N0, V), 0.), 5.);
      float specT = (pow(ndh, 1400.) * 1.3 + pow(ndh, 90.) * 0.12 + pow(ndh, 12.) * 0.04) * water * (1. - cs * 0.8) * lit;
      vec3 sunCol = mix(vec3(1., 0.72, 0.5), vec3(1., 0.98, 0.95), smoothstep(0., 0.18, d0));
      dc = mix(dc, dc * vec3(1.25, 1.05, 0.75) + vec3(0.07, 0.04, 0.), vis.r * 0.6);
      vec3 dayCol = dc * sunCol * (0.02 + 1.15 * max(mix(d0, d, 0.6 * (1. - water)), 0.)) * (1. - cs * 0.45);
      dayCol += sunCol * specT + vec3(0.25, 0.45, 0.8) * fres * water * 0.25 * lit;
      vec3 lights = pow(nc, vec3(1.6)) * vec3(1.7, 1.25, 0.8) * 2.2 * (1. - cs * 0.6);
      vec3 col = mix(lights + dc * 0.012, dayCol, lit);
      col += vec3(1., 0.72, 0.3) * vis.g * (0.55 + 0.45 * lit);
      float rim = pow(1. - max(dot(N0, V), 0.), 2.5);
      col = mix(col, vec3(0.35, 0.6, 1.) * (0.08 + 1.1 * smoothstep(-0.25, 0.5, d0)), rim * 0.55);
      gl_FragColor = vec4(col, 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
});
const earth = new THREE.Mesh(new THREE.SphereGeometry(1, 160, 80), earthMat);
scene.add(earth);

cloudU.tex.value = px1([0, 0, 0, 0]);
const cloudMat = new THREE.ShaderMaterial({
  uniforms: { clouds: cloudU.tex, cch: cloudU.chan, clive: cloudU.live, cOff: cloudOff, sun: { value: sunDir }, cfade: { value: 1 } }, transparent: true, depthWrite: false,
  vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vW; void main(){ vUv=uv; vN=normalize(position); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform sampler2D clouds; uniform float cOff, cfade, clive; uniform vec4 cch; uniform vec3 sun; varying vec2 vUv; varying vec3 vN; varying vec3 vW;
    void main(){ float a = dot(texture2D(clouds, vUv + vec2(cOff * (1. - clive), 0.)), cch);
      float d = dot(vN, normalize(sun)), l = smoothstep(-0.12, 0.25, d);
      vec3 sc = mix(vec3(1., 0.75, 0.55), vec3(1.), smoothstep(0., 0.18, d));
      vec3 c = sc * (0.03 + 1.05 * max(d, 0.) + 0.08 * l);
      float edge = smoothstep(0., 0.35, dot(vN, normalize(cameraPosition - vW)));
      gl_FragColor = vec4(c, a * (0.06 + 0.94 * l) * mix(0.6, 1., edge) * 0.95 * cfade);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
});
const cloudMesh = new THREE.Mesh(new THREE.SphereGeometry(1.006, 160, 80), cloudMat); cloudMesh.renderOrder = 50; scene.add(cloudMesh);

scene.add(new THREE.Mesh(new THREE.SphereGeometry(1.04, 128, 64), new THREE.ShaderMaterial({
  uniforms: { sun: { value: sunDir } }, side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  vertexShader: `varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform vec3 sun; varying vec3 vW;
    void main(){ vec3 dir = normalize(vW - cameraPosition); float t = -dot(cameraPosition, dir);
      vec3 P = cameraPosition + dir * t; float h = length(P);
      float g = exp(-max(h - 1., 0.) / 0.011) * smoothstep(1.04, 1.02, h);
      float d = dot(normalize(P), normalize(sun)), l = smoothstep(-0.12, 0.25, d);
      vec3 c = mix(vec3(1., 0.55, 0.3), vec3(0.32, 0.6, 1.), smoothstep(-0.08, 0.12, d));
      gl_FragColor = vec4(c * g * 1.4 * l, 1.); }`
})));

// 8K Milky Way (Solar System Scope, CC BY 4.0, from ESO/NASA data); low-res cube map shows first
scene.background = new THREE.CubeTextureLoader().setPath('tex/sky/').load(['px.jpg', 'nx.jpg', 'py.jpg', 'ny.jpg', 'pz.jpg', 'nz.jpg'], t => { t.colorSpace = THREE.SRGBColorSpace; });
scene.backgroundIntensity = 0.8;
// Drawn on our own sphere: three.js would convert an equirect scene.background into a cube render
// target of 6 x 4096² faces with mipmaps (~0.5 GB of GPU memory), which crashed iPhone Safari.
// The sky is always magnified on screen, so it needs no mipmaps either.
const skyMat = new THREE.ShaderMaterial({ toneMapped: false, // three.js never tone-maps an sRGB background either
  uniforms: { map: { value: null }, gain: { value: 1.05 } }, depthTest: false, depthWrite: false, side: THREE.BackSide,
  vertexShader: `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position.z = gl_Position.w * 0.99999; }`,
  fragmentShader: `uniform sampler2D map; uniform float gain; varying vec3 vD;
    void main(){ vec3 d = normalize(vD); vec2 uv = vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1., 1.)) * 0.31830989 + 0.5);
      gl_FragColor = vec4(texture2D(map, uv).rgb * gain, 1.);
      #include <colorspace_fragment>
    }`
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 64, 32), skyMat);
sky.renderOrder = -1000; sky.frustumCulled = false; sky.visible = false; sky.onBeforeRender = () => sky.position.copy(camera.position);
scene.add(sky);
new THREE.TextureLoader().load(SAFE ? 'tex/sky4k.jpg' : 'tex/sky8k.jpg', t => {
  t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping;
  freeAfterUpload(t); skyMat.uniforms.map.value = t; sky.visible = true;
  const cube = scene.background; scene.background = null; setTimeout(() => cube?.dispose?.(), 500);
});

function glowTex(inner, outer) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d'), g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, inner); g.addColorStop(0.18, inner); g.addColorStop(0.3, outer); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const spr = (map, s) => { const o = new THREE.Sprite(new THREE.SpriteMaterial({ map, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); o.scale.setScalar(s); scene.add(o); return o; };
function sunTex() { // radial profile of a bright star through a good lens: tiny core, smooth veiling glare
  const N = 512, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d'), img = x.createImageData(N, N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const r = Math.hypot(i - N / 2 + 0.5, j - N / 2 + 0.5) / (N / 2);
    const core = r < 0.035 ? 1 : Math.exp(-(((r - 0.035) / 0.012) ** 2));
    const v = Math.min(1, core + 0.55 * Math.exp(-r / 0.05) + 0.22 * Math.exp(-r / 0.16) + 0.06 * Math.exp(-r / 0.45)) * Math.max(0, 1 - r ** 4);
    const k = (j * N + i) * 4;
    img.data[k] = 255; img.data[k + 1] = 255 * (0.97 - 0.07 * (1 - core) * Math.min(1, r * 4)); img.data[k + 2] = 255 * (0.92 - 0.2 * (1 - core) * Math.min(1, r * 4)); img.data[k + 3] = 255 * v;
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const sun = spr(sunTex(), 70);
const glare = spr(glowTex('rgba(255,236,205,.22)', 'rgba(255,190,130,.05)'), 110); // soft scatter near the limb
glare.material.opacity = 0;

const light = new THREE.DirectionalLight(0xffffff, 3.2); scene.add(light);
scene.add(new THREE.AmbientLight(0x223344, 0.04));
const moon = new THREE.Mesh(new THREE.SphereGeometry(0.273, 64, 32), new THREE.MeshLambertMaterial({ color: 0xbbbbbb }));
scene.add(moon);
const mkLabel = t => { const e = document.createElement('div'); e.className = 'lbl'; e.textContent = t; $('labels').appendChild(e); return e; };
const planets = Object.keys(EL).filter(k => k !== 'E').map(k => ({ k, s: spr(glowTex('#ffffff', 'rgba(255,230,200,.25)'), 4), el: mkLabel(k) }));
const moonLbl = mkLabel('달'), sunLbl = mkLabel('태양');

if (new URLSearchParams(location.search).has('debug')) Object.assign(window, { __cam: camera, __sun: sunDir, __scene: scene, __earth: earthMat, __nav: nav, __pins: () => clusters.map(c => [Math.round(c.hx), Math.round(c.hy), c.items.length]) });
const tiles = createTiles({ scene, camera, renderer, maxCache: SAFE ? 60 : MOBILE ? 140 : 220, tilePx: SAFE ? 400 : 256, uniforms: { night: earthMat.uniforms.night, sun: earthMat.uniforms.sun } });

// ---------- time ----------
let offsetMs = 0, timeAnim = null, photoTime = null; // photoTime: the photo whose moment is shown
function skyState(ms) {
  const n = days(ms);
  return { sun: sunPos(n).v, moon: moonPos(n).v, pl: planets.map(p => planetPos(p.k, n)), bg: -gmst(n) * D2R };
}
const qa = new THREE.Quaternion(), qb = new THREE.Quaternion();
const slerpV = (a, b, k) => { qa.setFromUnitVectors(a, b); qb.identity().slerp(qa, k); return a.clone().applyQuaternion(qb); };
let skyFrom = null, skyK = 1;
function applySky(st) {
  sunDir.copy(st.sun);
  sun.position.copy(st.sun).multiplyScalar(300); glare.position.copy(sun.position);
  light.position.copy(st.sun).multiplyScalar(10);
  moon.position.copy(st.moon).multiplyScalar(60.3);
  planets.forEach((p, i) => p.s.position.copy(st.pl[i]).multiplyScalar(350));
  scene.backgroundRotation.set(0, st.bg, 0);
}
let shown = null;
function skyFrame(dt) {
  const target = skyState(Date.now() + offsetMs);
  if (skyFrom && skyK < 1) {
    skyK = Math.min(1, skyK + dt / 1.3);
    const k = skyK < .5 ? 4 * skyK ** 3 : 1 - (-2 * skyK + 2) ** 3 / 2;
    let d = target.bg - skyFrom.bg; d = Math.atan2(Math.sin(d), Math.cos(d));
    shown = { sun: slerpV(skyFrom.sun, target.sun, k), moon: slerpV(skyFrom.moon, target.moon, k), pl: target.pl.map((v, i) => slerpV(skyFrom.pl[i], v, k)), bg: skyFrom.bg + d * k };
  } else shown = target;
  applySky(shown);
}
const fmtLL = (la, lo) => `${Math.abs(la).toFixed(1)}°${la >= 0 ? 'N' : 'S'} ${Math.abs(lo).toFixed(1)}°${lo >= 0 ? 'E' : 'W'}`;
const fmtLocal = (utc, offMin, opts) => new Intl.DateTimeFormat('ko-KR', { timeZone: 'UTC', ...opts }).format(new Date(utc + offMin * 60000));
function updateClock() {
  const ms = Date.now() + offsetMs;
  if (photoTime) {
    $('clockT').textContent = shortWhen(photoTime);
    $('clockS').textContent = `촬영 순간의 햇빛 · 현지 시각`;
  } else {
    $('clockT').textContent = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
    $('clockS').textContent = '지금 이 순간의 낮과 밤';
  }
  $('nowBtn').classList.toggle('on', !!photoTime);
}
function setTime(targetOffset, p) {
  photoTime = p || null;
  if (shown) { skyFrom = shown; skyK = 0; }
  offsetMs = targetOffset;
  updateClock();
}
$('nowBtn').onclick = () => setTime(0, null);

// ---------- photos ----------
let photos = []; // {id, lat, lon, utc, off, name, thumb, url?, sample?, country?, a2?}
const KEY = 'photo-globe-v1';
// Larger copies live in their own database, so the photo list's database never needs a version upgrade
// (an upgrade hangs while an older tab of the app is still open).
const openDb = (name, make) => { let p = null; return () => p || (p = new Promise((res, rej) => {
  const r = indexedDB.open(name, 1), t = setTimeout(() => rej(new Error('timeout')), 8000);
  r.onupgradeneeded = () => make(r.result);
  r.onsuccess = () => { clearTimeout(t); res(r.result); }; r.onerror = () => { clearTimeout(t); rej(r.error); };
}).catch(e => { p = null; throw e; })); }; // a failed open is retried next time
const listDb = openDb('photo-globe', db => db.createObjectStore('photos', { keyPath: 'id' }));
const bigDb = openDb('photo-globe-big', db => db.createObjectStore('big'));
const done = tx => new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = tx.onabort = () => rej(tx.error); });
const ask1 = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
// Writes only what changed: added photos are put, removed ones deleted. Nothing else is touched, so a
// failed read at start-up can never end in a shorter list being saved over the real one.
let storeBroken = false;
async function save({ add = [], remove = [] }) {
  try {
    const tx = (await listDb()).transaction('photos', 'readwrite'), st = tx.objectStore('photos');
    for (const { id, lat, lon, utc, off, name, thumb } of add) st.put({ id, lat, lon, utc, off, name, thumb });
    for (const id of remove) st.delete(id);
    await done(tx);
  } catch (e) { return false; }
  if (add.length) navigator.storage?.persist?.().catch(() => {});
  if (remove.length) try { const tx = (await bigDb()).transaction('big', 'readwrite'); for (const id of remove) tx.objectStore('big').delete(id); } catch (e) {}
  return true;
}
const SAVE_FAIL = '사진을 폰에 저장하지 못했어요. 저장 공간을 확인해 주세요. 지금은 보이지만 앱을 닫으면 사라져요.';
async function saveBig(id, blob) { try { const tx = (await bigDb()).transaction('big', 'readwrite'); tx.objectStore('big').put(blob, id); await done(tx); } catch (e) {} } // nice to have
async function loadBig(id) { try { return await ask1((await bigDb()).transaction('big').objectStore('big').get(id)) || null; } catch (e) { return null; } }
async function restore() {
  const fix = p => ({ ...p, id: p.id ?? newId(), utc: p.utc ?? p.date ?? 0, off: p.off ?? Math.round(p.lon / 15) * 60 });
  let out = [];
  try { out = await ask1((await listDb()).transaction('photos').objectStore('photos').getAll()); } catch (e) { storeBroken = true; }
  if (!out.length) { // list from the very first version: move it over, and drop the old copy only once that worked
    try { out = JSON.parse(localStorage.getItem(KEY) || '[]').map(fix); if (out.length && await save({ add: out })) localStorage.removeItem(KEY); } catch (e) {}
  }
  return out.map(fix);
}
const newId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);

// ---------- is this photo already on the globe? ----------
// Same spot and same second is not enough (bursts, photos without a date), so the pictures are compared too.
async function gray(src) {
  const c = document.createElement('canvas'); c.width = c.height = 16; const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(await loadImg(src), 0, 0, 16, 16); const d = x.getImageData(0, 0, 16, 16).data, g = [];
  for (let i = 0; i < d.length; i += 4) g.push(d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11); return g;
}
async function looksSame(a, b) {
  if (a === b) return true;
  try { const [p, q] = await Promise.all([gray(a), gray(b)]); return p.reduce((s, v, i) => s + Math.abs(v - q[i]), 0) / p.length < 6; } catch (e) { return false; }
}
async function alreadyHave(list, p, utcs) {
  for (const q of list) if (Math.abs(q.lat - p.lat) < 2e-4 && Math.abs(q.lon - p.lon) < 2e-4 && utcs.some(u => Math.abs(q.utc - u) <= 1000) && await looksSame(q.thumb, p.thumb)) return true;
  return false;
}
const SAMPLES = [ // name, lat, lon, local time, utc offset (h), colours
  ['서울 남산', 37.5512, 126.9882, '2024-04-06T18:55', 9, '#ff7a59', '#7b2ff7'],
  ['서울 경복궁', 37.5796, 126.977, '2024-04-07T10:20', 9, '#f6d365', '#fda085'],
  ['서울 한강', 37.5283, 126.9326, '2024-04-07T19:40', 9, '#4facfe', '#00f2fe'],
  ['부산 해운대', 35.1587, 129.1604, '2024-04-09T06:10', 9, '#43e97b', '#38f9d7'],
  ['도쿄 시부야', 35.6595, 139.7005, '2024-05-02T21:15', 9, '#fa709a', '#fee140'],
  ['파리 에펠탑', 48.8584, 2.2945, '2023-07-14T22:40', 2, '#2bc0e4', '#3a3f9e'],
  ['파리 루브르', 48.8606, 2.3376, '2023-07-15T11:00', 2, '#a18cd1', '#fbc2eb'],
  ['뉴욕 타임스스퀘어', 40.758, -73.9855, '2024-12-31T23:59', -5, '#f7971e', '#c2185b'],
  ['시드니 오페라하우스', -33.8568, 151.2153, '2024-01-01T00:00', 11, '#00b09b', '#1a237e'],
  ['레이캬비크', 64.1466, -21.9426, '2023-06-21T23:50', 0, '#ffb347', '#4568dc'],
  ['케이프타운 테이블마운틴', -33.9628, 18.4098, '2024-03-10T08:00', 2, '#e65c00', '#f9d423']
];
function sampleThumb(label, a, b) {
  const c = document.createElement('canvas'); c.width = c.height = 240;
  const x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 240, 240);
  g.addColorStop(0, a); g.addColorStop(1, b); x.fillStyle = g; x.fillRect(0, 0, 240, 240);
  x.fillStyle = 'rgba(255,255,255,.95)'; x.font = '700 34px -apple-system,"Apple SD Gothic Neo",sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  label.split(' ').forEach((w, i, all) => x.fillText(w, 120, 120 + (i - (all.length - 1) / 2) * 40));
  return c.toDataURL('image/jpeg', 0.85);
}
const samplePhotos = () => SAMPLES.map(([name, lat, lon, t, o, a, b]) => ({
  id: 's' + name, lat, lon, off: o * 60, utc: Date.parse(t + ':00Z') - o * 3600000, name, thumb: sampleThumb(name, a, b), sample: true }));
const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });

// EXIF time -> UTC (GPS time is UTC; else DateTimeOriginal + OffsetTimeOriginal; else estimated from longitude)
function exifTime(d, lon, fallback) {
  const num = s => s.split(/[: T]/).map(Number);
  let off = null;
  const ot = d.OffsetTimeOriginal || d.OffsetTime;
  if (typeof ot === 'string' && /^[+-]\d\d:\d\d$/.test(ot)) off = (ot[0] === '-' ? -1 : 1) * (+ot.slice(1, 3) * 60 + +ot.slice(4, 6));
  let local = null;
  if (typeof d.DateTimeOriginal === 'string') { const [Y, Mo, Da, h, mi, s] = num(d.DateTimeOriginal); local = Date.UTC(Y, Mo - 1, Da, h, mi, s || 0); }
  if (typeof d.GPSDateStamp === 'string' && Array.isArray(d.GPSTimeStamp)) {
    const [Y, Mo, Da] = d.GPSDateStamp.split(':').map(Number), [h, mi, s] = d.GPSTimeStamp;
    const utc = Date.UTC(Y, Mo - 1, Da, h, mi, Math.floor(s || 0));
    if (off == null) off = local != null ? Math.round((local - utc) / 900000) * 15 : Math.round(lon / 15) * 60;
    return { utc, off, alt: local != null ? local - off * 60000 : utc };
  }
  if (off == null) off = Math.round(lon / 15) * 60;
  if (local != null) return { utc: local - off * 60000, off };
  return { utc: fallback, off };
}

async function makeThumb(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImg(url);
    const S = 240, r = Math.min(1, S / Math.min(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * r); c.height = Math.round(img.height * r);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    // a 1600 px copy is kept so the photo is still sharp after the app is reopened
    const big = () => {
      const rb = Math.min(1, 1600 / Math.max(img.width, img.height)), cb = document.createElement('canvas');
      cb.width = Math.round(img.width * rb); cb.height = Math.round(img.height * rb); cb.getContext('2d').drawImage(img, 0, 0, cb.width, cb.height);
      return new Promise(res => cb.toBlob(b => { cb.width = cb.height = 0; res(b); }, 'image/jpeg', 0.82));
    };
    return { url, thumb: c.toDataURL('image/jpeg', 0.72), big };
  } catch (e) {
    try { // stored as data, not as a blob: link, which would be dead after reopening
      const tb = await exifr.thumbnail(file);
      if (tb) { const thumb = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(new Blob([tb], { type: 'image/jpeg' })); }); return { url: thumb, thumb }; }
    } catch (e2) {}
    return { url, thumb: sampleThumb('사진', '#334', '#667') };
  }
}

async function addFiles(all) {
  const isText = f => /\.(txt|json)$/i.test(f.name) || f.type.startsWith('text/');
  for (const f of all) if (isText(f)) await importText(f);
  const files = all.filter(f => !isText(f));
  if (!files.length) return;
  toast(`사진 ${files.length}장에서 위치를 읽는 중…`);
  const before = photos.filter(p => !p.sample), ok = [];
  let miss = 0, dup = 0, idx = 0, saved = true;
  for (const f of files) {
    idx++; if (files.length > 3 && idx % 2 === 0) toast(`사진 읽는 중 ${idx}/${files.length}`);
    let d = null;
    try { d = await exifr.parse(f, { tiff: true, exif: true, gps: true, reviveValues: false, pick: ['GPSLatitude', 'GPSLatitudeRef', 'GPSLongitude', 'GPSLongitudeRef', 'GPSDateStamp', 'GPSTimeStamp', 'DateTimeOriginal', 'OffsetTimeOriginal', 'OffsetTime'] }); } catch (err) {}
    let lat = NaN, lon = NaN;
    try { const g = await exifr.gps(f); if (g) { lat = g.latitude; lon = g.longitude; } } catch (err) {}
    if (!isFinite(lat) || !isFinite(lon) || (lat === 0 && lon === 0)) { miss++; continue; }
    let { utc, off, alt } = exifTime(d || {}, lon, f.lastModified);
    if (!isFinite(utc)) utc = f.lastModified;
    const { url, thumb, big } = await makeThumb(f);
    const p = { id: newId(), lat, lon, utc, off, name: f.name, thumb, url };
    if (await alreadyHave(before, p, [utc, alt ?? utc])) { dup++; URL.revokeObjectURL(url); continue; }
    ok.push(p);
    // saved one by one, so an interrupted import keeps everything read so far
    if (await save({ add: [p] })) { const b = await big?.(); if (b) await saveBig(p.id, b); } else saved = false;
  }
  if (ok.length) {
    photos = photos.filter(p => !p.sample).concat(ok).sort((a, b) => a.utc - b.utc);
    tagCountries(); refreshUI();
    showCard(ok.reduce((a, b) => (b.utc > a.utc ? b : a)), true);
  }
  const say = [ok.length && `<b>${ok.length}장</b>을 지구에 올렸어요.`, dup && `${dup}장은 이미 있어서 건너뛰었어요.`].filter(Boolean).join(' ');
  if (!saved) toast(SAVE_FAIL, 0);
  else if (!miss) toast(say, 4000);
  else {
    toast(`${say ? say + '<br>' : ''}<b>${miss}장</b>은 위치가 빠진 채로 들어왔어요. 사진 선택 창 위쪽 <b>옵션</b>에서 <b>위치</b>를 켜고 다시 골라 주세요. 위치 서비스를 끄고 찍었거나 메신저로 받은 사진은 원래 위치가 없어요.`, 0);
    if (!ok.length) setSheet(1);
  }
}
let importing = Promise.resolve(); // one import at a time: a second pick waits, so it can see what the first one added
for (const id of ['file', 'sfile']) $(id).addEventListener('change', e => { const all = [...e.target.files]; e.target.value = ''; importing = importing.then(() => addFiles(all)).catch(() => toast('파일을 읽다가 문제가 생겼어요. 다시 골라 주세요.', 5000)); });

// ---------- import from the Shortcuts app: lines of  lat|lon|ISO date|base64 JPEG ----------
async function importText(f) {
  toast('파일을 읽는 중…');
  const text = await f.text();
  const before = photos.filter(p => !p.sample), lines = new Set(), ok = []; let bad = 0, dup = 0;
  for (const line of text.split(/\r?\n/)) {
    const f = line.split('|').map(x => x.trim());
    if (f.length < 4) { if (line.trim()) bad++; continue; }
    const lat = parseFloat(f[0].replace(',', '.')), lon = parseFloat(f[1].replace(',', '.')), iso = f[2], b64 = f[3].replace(/\s+/g, '');
    if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0) || b64.length < 40 || !/^[A-Za-z0-9+/=]+$/.test(b64)) { bad++; continue; }
    const t = Date.parse(iso), utc = isFinite(t) ? t : 0;
    // backups carry the real local offset; the Shortcuts date only has the phone's zone, so estimate it from longitude
    const om = (f[4] || '').match(/^off=(-?\d+)$/), off = om ? +om[1] : Math.round(lon / 15) * 60;
    const thumb = 'data:image/jpeg;base64,' + b64, key = [lat, lon, utc, b64].join();
    const p = { id: newId(), lat, lon, utc, off, name: iso ? '사진첩 ' + iso.slice(0, 10) : '사진첩 사진', thumb };
    if (lines.has(key) || await alreadyHave(before, p, [utc])) { dup++; continue; } lines.add(key);
    ok.push(p);
  }
  if (!ok.length) {
    toast(dup ? `이 파일의 사진 ${dup}장은 모두 이미 지구에 있어요.` : `가져올 사진을 찾지 못했어요. 단축어의 <b>텍스트</b> 단계가 위도|경도|날짜|Base64 순서인지 확인해 주세요.${bad ? ` 위치 없는 항목 ${bad}개는 건너뛰었어요.` : ''}`, dup ? 4000 : 0);
    return;
  }
  photos = photos.filter(p => !p.sample).concat(ok).sort((a, b) => a.utc - b.utc);
  tagCountries(); refreshUI();
  if (!await save({ add: ok })) toast(SAVE_FAIL, 0);
  else toast(`<b>${ok.length}장</b>을 가져왔어요.${dup ? ` 이미 있는 ${dup}장은 건너뛰었어요.` : ''}${bad ? ` 위치 없는 ${bad}장은 건너뛰었어요.` : ''} ▶를 누르면 날짜순으로 따라가요.`, 7000);
  setSheet(0); showCard(ok.reduce((a, b) => (b.utc > a.utc ? b : a)), true);
}

// ---------- countries (feature 5) ----------
let countries = null;
async function loadCountries() {
  try {
    const r = await fetch('data/countries.json'); countries = await r.json();
    for (const c of countries) {
      let a = 180, b = 90, x = -180, y = -90;
      for (const poly of c.p) for (let i = 0; i < poly[0].length; i += 2) { const lo = poly[0][i], la = poly[0][i + 1]; a = Math.min(a, lo); x = Math.max(x, lo); b = Math.min(b, la); y = Math.max(y, la); }
      c.bb = [a, b, x, y];
    }
    tagCountries(); refreshUI();
  } catch (e) { countries = null; }
}
function inRing(r, lo, la) {
  let ins = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
    if ((yi > la) !== (yj > la) && lo < (xj - xi) * (la - yi) / (yj - yi) + xi) ins = !ins;
  }
  return ins;
}
const koName = (() => { let dn = null; try { dn = new Intl.DisplayNames(['ko'], { type: 'region' }); } catch (e) {} return c => { try { return (c.a && dn?.of(c.a)) || c.n; } catch (e) { return c.n; } }; })();
function countryAt(lat, lon) {
  if (!countries) return null;
  for (const c of countries) {
    const [a, b, x, y] = c.bb; if (lon < a || lon > x || lat < b || lat > y) continue;
    for (const poly of c.p) if (inRing(poly[0], lon, lat) && !poly.slice(1).some(h => inRing(h, lon, lat))) return c;
  }
  // nearest within ~30 km for coastal photos
  let best = null, bd = 0.3;
  for (const c of countries) {
    const [a, b, x, y] = c.bb; if (lon < a - bd || lon > x + bd || lat < b - bd || lat > y + bd) continue;
    for (const poly of c.p) { const r = poly[0]; for (let i = 0; i < r.length; i += 2) { const dd = Math.hypot(r[i] - lon, r[i + 1] - lat); if (dd < bd) { bd = dd; best = c; } } }
  }
  return best;
}
function tagCountries() {
  if (!countries) return;
  for (const p of photos) if (p.country === undefined || p.country === null) { const c = countryAt(p.lat, p.lon); p.country = c ? koName(c) : null; p.cref = c; }
  paintVisited();
}
function paintVisited() {
  const W = MOBILE ? 2048 : 4096, H = W / 2, cv = visitTex.image;
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d'); x.clearRect(0, 0, W, H);
  const mineOnly = photos.some(p => !p.sample);
  const seen = new Set(photos.filter(p => (mineOnly ? !p.sample : true) && p.cref).map(p => p.cref));
  const path = c => { x.beginPath(); for (const poly of c.p) for (const r of poly) { for (let i = 0; i < r.length; i += 2) { const X = (r[i] + 180) / 360 * W, Y = (90 - r[i + 1]) / 180 * H; i ? x.lineTo(X, Y) : x.moveTo(X, Y); } x.closePath(); } };
  for (const c of seen) { path(c); x.fillStyle = '#f00'; x.fill('evenodd'); }
  x.globalCompositeOperation = 'lighter'; x.lineWidth = W / 1024; x.strokeStyle = '#0f0';
  for (const c of seen) { path(c); x.stroke(); }
  x.globalCompositeOperation = 'source-over';
  visitTex.colorSpace = THREE.NoColorSpace; visitTex.needsUpdate = true;
  earthMat.uniforms.visit.value = visitTex;
}

// ---------- UI refresh ----------
function refreshUI() {
  const mine = photos.filter(p => !p.sample);
  const names = [...new Set((mine.length ? mine : photos).map(p => p.country).filter(Boolean))];
  $('sum').textContent = storeBroken && !mine.length ? '목록을 읽지 못했어요' : mine.length ? `내 사진 ${mine.length}장` : `샘플 핀 ${photos.length}개`;
  $('sub').textContent = `${mine.length ? '' : '샘플 · '}가본 나라 ${names.length}개국${countries ? '' : ' (계산 중)'}`;
  $('chips').innerHTML = names.length ? names.map(n => `<span class="chip">${esc(n)}</span>`).join('') : '<span class="chip none">아직 없어요</span>';
  $('grid').innerHTML = photos.map((p, i) => `<button data-k="${i}" aria-label="${esc(p.name)}"><img src="${p.thumb}" alt="" loading="lazy" decoding="async"></button>`).join('');
  $('help').style.display = mine.length ? 'none' : '';
  $('gridH').textContent = mine.length ? '사진' : '샘플';
  $('backup').hidden = $('clear').hidden = !mine.length; // nothing to back up or erase yet
  pinCache.forEach(t => t.dispose()); pinCache.clear();
}
$('grid').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { setSheet(0); showCard(photos[+b.dataset.k], true); } });

function toast(html, ms) {
  const t = $('toast'); t.innerHTML = html; t.classList.add('on');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), ms || 12000);
}
$('toast').addEventListener('click', () => $('toast').classList.remove('on'));

// ---------- bottom sheet with detents (Apple Maps style) ----------
const sheet = $('sheet');
let sheetY = 0, sheetAnim = null, detent = 0;
const sheetRange = () => sheet.offsetHeight - 84; // collapsed shows grab + row
const detentY = d => d === 0 ? sheetRange() : d === 1 ? Math.max(0, sheetRange() - Math.round(innerHeight * 0.36)) : 0; // collapsed, medium, full
const setY = y => { sheetY = y; sheet.style.transform = `translateY(${y}px)`; $('more').style.opacity = Math.max(0, Math.min(1, (sheetRange() - y) / 90)); placeCard(); };
function setSheet(d, v = 0) {
  detent = d; sheetAnim?.stop();
  sheetAnim = spring(sheetY, detentY(d), setY, { velocity: v });
}
{
  let start = null;
  const R = () => sheetRange();
  const rubber = y => y < 0 ? -Math.sqrt(-y) * 2 : y > R() ? R() + Math.sqrt(y - R()) * 2 : y;
  const begin = (y0) => { start = { y: y0, s: sheetY, last: y0, lt: performance.now(), v: 0, moved: false }; sheetAnim?.stop(); };
  const drag = y => {
    const now = performance.now(); start.v = start.v * 0.4 + 0.6 * (y - start.last) / Math.max(1, now - start.lt) * 1000; start.last = y; start.lt = now;
    if (Math.abs(y - start.y) > 6) start.moved = true;
    setY(rubber(start.s + y - start.y));
  };
  const end = () => {
    const st = start; start = null; if (!st) return;
    if (!st.moved) { setSheet(detent === 0 ? 1 : 0); haptic(); return; }
    const proj = sheetY + st.v * 0.18;
    let best = 0, bd = 1e9; for (const d of [0, 1, 2]) { const dd = Math.abs(detentY(d) - proj); if (dd < bd) { bd = dd; best = d; } }
    if (best !== detent) haptic();
    setSheet(best, st.v);
  };
  for (const el of [$('grab'), $('row')]) {
    el.addEventListener('pointerdown', e => { if (e.target.closest('button,label')) return; begin(e.clientY); el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', e => start && drag(e.clientY));
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  }
  // inside the list: pull down at the top (or push up before full height) moves the sheet, like Maps
  const more = $('more'); let ty = null, owning = false;
  more.addEventListener('touchstart', e => { ty = e.touches[0].clientY; owning = false; }, { passive: true });
  more.addEventListener('touchmove', e => {
    if (ty == null) return; const y = e.touches[0].clientY, dy = y - ty;
    if (!owning && Math.abs(dy) > 4 && ((more.scrollTop <= 0 && dy > 0) || (detent !== 2 && dy < 0))) { owning = true; begin(y); }
    if (owning) { e.preventDefault(); drag(y); }
  }, { passive: false });
  more.addEventListener('touchend', () => { if (owning) end(); ty = null; owning = false; });
  addEventListener('resize', () => setY(detentY(detent)));
}

// ---------- photo card ----------
let current = null;
function placeCard() {
  const c = $('card'); if (!c.classList.contains('on')) return;
  c.classList.toggle('away', sheetRange() - sheetY > 60); // sheet pulled up: one thing at a time
  const top = sheet.getBoundingClientRect().top;
  c.style.top = (top - c.offsetHeight - 10) + 'px';
}
const pYear = p => Number(fmtLocal(p.utc, p.off, { year: 'numeric' }).replace(/\D/g, ''));
const pDate = (p, numeric) => {
  const thisYear = pYear(p) === new Date().getFullYear(), wd = fmtLocal(p.utc, p.off, { weekday: 'short' });
  if (numeric && !thisYear) return fmtLocal(p.utc, p.off, { year: 'numeric', month: 'numeric', day: 'numeric' });
  return fmtLocal(p.utc, p.off, { ...(thisYear ? {} : { year: 'numeric' }), month: 'long', day: 'numeric' }) + ` (${wd})`;
};
const pTime = p => fmtLocal(p.utc, p.off, { hour: 'numeric', minute: '2-digit' });
const shortWhen = p => `${pDate(p, true)} ${pTime(p)}`;
function photoLine(p) {
  const when = p.sample && false ? '' : fmtLocal(p.utc, p.off, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  // title = when (what you remember a photo by), subtitle = where + position in the timeline
  const i = photos.indexOf(p) + 1, place = p.sample ? p.name + ' (샘플)' : (p.country || fmtLL(p.lat, p.lon));
  return { title: pDate(p), sub: `${pTime(p)} · ${place} · ${i}/${photos.length}`, when };
}
function showCard(p, fly) {
  if (!p) return;
  current = p;
  const l = photoLine(p);
  $('cimg').src = p.thumb; $('ctitle').textContent = l.title; $('csub').textContent = l.sub;
  const c = $('card'); const was = c.classList.contains('on'); c.classList.add('on'); placeCard();
  if (!was && !matchMedia('(prefers-reduced-motion: reduce)').matches) spring(0.6, 1, v => { c.style.opacity = v; c.style.scale = 0.9 + 0.1 * v; }, { stiffness: 500, damping: 30 });
  setTime(p.utc - Date.now(), p); // feature 1: sunlight at the moment of the photo
  if (fly) flyTo(p);
}
function hideCard() { $('card').classList.remove('on'); current = null; }
const step = d => { if (!current) return; const i = photos.indexOf(current); showCard(photos[(i + d + photos.length) % photos.length], true); };
$('cclose').onclick = () => { hideCard(); stopPlay(); setTime(0, null); };
let cardFrom = null, cardSwiped = false;
$('card').addEventListener('pointerdown', e => { cardFrom = { x: e.clientX, y: e.clientY }; cardSwiped = false; });
$('card').addEventListener('pointerup', e => {
  if (!cardFrom) return; const dx = e.clientX - cardFrom.x, dy = e.clientY - cardFrom.y; cardFrom = null;
  if (Math.abs(dx) > 40 && Math.abs(dx) > 1.5 * Math.abs(dy)) { cardSwiped = true; stopPlay(); step(dx < 0 ? 1 : -1); haptic(); }
});
$('card').addEventListener('pointercancel', () => { cardFrom = null; });
$('copen').onclick = () => { if (!cardSwiped) openViewer(photos.indexOf(current)); };

// ---------- fly (feature 3: from space down to the place) ----------
let flight = null;
// Where the app opens: over the area holding most of the photos, just wide enough to tell its pins apart.
function homeView() {
  const vs = photos.filter(p => !p.sample).map(p => p._v || (p._v = ll2v(p.lat, p.lon))); if (!vs.length) return;
  const near = Math.cos(0.01); // ~60 km
  let best = null, most = 0;
  for (const a of vs) { let n = 0; for (const b of vs) if (a.dot(b) > near) n++; if (n > most) { most = n; best = a; } }
  let group = vs.filter(v => v.dot(best) > near), mid = null;
  for (let i = 0; i < 2; i++) { // twice: the first pass drops the few stragglers that would widen the view
    mid = group.reduce((s, v) => s.add(v), new THREE.Vector3()).normalize();
    group.sort((a, b) => b.dot(mid) - a.dot(mid)); if (!i) group = group.slice(0, Math.ceil(group.length * 0.85));
  }
  const spread = mid.distanceTo(group[group.length - 1]), side = Math.tan(camera.fov * D2R / 2) * Math.min(1, camera.aspect);
  camera.position.copy(mid).multiplyScalar(1 + Math.max(NEAR_ALT * 2, Math.min(0.1, spread * 1.3 / side))); camera.up.set(0, 1, 0); camera.lookAt(0, 0, 0);
}
const NEAR_ALT = 0.0003; // ~2 km up: the streets around the photo fill the screen
function flyTo(p, opt = {}) {
  const from = camera.position.clone(), a0 = Math.max(MIN_ALT, from.length() - 1);
  const toDir = ll2v(p.lat, p.lon).normalize(), fromDir = from.clone().normalize(), ang = fromDir.angleTo(toDir);
  const a1 = opt.alt ?? Math.min(NEAR_ALT, a0); // already closer than that? stay as close as the user chose
  const peak = Math.max(a0, a1, Math.min(2.6, ang * 1.4)); // rise only as far as the trip needs
  const l0 = Math.log(a0), l1 = Math.log(a1), lp = Math.log(peak), up = lp - l0, down = lp - l1;
  // turn while high up: skim neither the take-off nor the landing sideways
  const w0 = 0.25 * Math.min(1, up / 3), w1 = 1 - 0.42 * Math.min(1, down / 3);
  const q = new THREE.Quaternion().setFromUnitVectors(fromDir, toDir);
  flight = { fromDir, q, l0, l1, bump: lp - Math.max(l0, l1), roll: nav.heading(), w0, w1, t: 0, dur: opt.dur ?? (0.9 + 0.2 * (up + down) + Math.min(1, ang * 0.5)), done: opt.done };
  tiles.prefetch(p.lat, p.lon, a1, innerWidth, innerHeight);
  controls.enabled = false;
}
const ease3 = t => t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
function flyFrame(dt) {
  if (!flight) return;
  const f = flight; f.t = Math.min(1, f.t + dt / f.dur);
  const k = ease3(f.t), turn = ease3(Math.max(0, Math.min(1, (f.t - f.w0) / (f.w1 - f.w0))));
  const qq = new THREE.Quaternion().slerp(f.q, turn);
  const alt = Math.exp(f.l0 + (f.l1 - f.l0) * k + f.bump * Math.sin(Math.PI * f.t)); // even zoom speed at every height
  camera.position.copy(f.fromDir).applyQuaternion(qq).multiplyScalar(1 + alt);
  camera.lookAt(0, 0, 0); if (f.t < 1) camera.rotateZ(f.roll * (1 - k)); // ease back to north-up instead of snapping
  if (f.t >= 1) { flight = null; controls.enabled = true; controls.update(); f.done?.(); }
}

// ---------- playback (feature 2) ----------
let playing = false, playIdx = 0, playTimer = 0;
const pathMat = new THREE.MeshBasicMaterial({ color: 0xffc46b, toneMapped: false, transparent: true });
const pathGlowMat = new THREE.MeshBasicMaterial({ color: 0xff9a3c, transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
const pathLine = new THREE.Group(); scene.add(pathLine);
const pathCore = new THREE.Mesh(new THREE.BufferGeometry(), pathMat), pathGlow = new THREE.Mesh(new THREE.BufferGeometry(), pathGlowMat);
pathLine.add(pathCore, pathGlow); pathCore.renderOrder = 60; pathGlow.renderOrder = 61;
pathLine.setDraw = n => { const c = n * 8 * 6; pathCore.geometry.setDrawRange(0, c); pathGlow.geometry.setDrawRange(0, c); };
let playList = [];
function buildPath(list) {
  const pts = [], idx = [0];
  for (let i = 1; i < list.length; i++) {
    const a = ll2v(list[i - 1].lat, list[i - 1].lon), b = ll2v(list[i].lat, list[i].lon), ang = a.angleTo(b);
    const n = Math.max(2, Math.ceil(ang * 80));
    for (let j = pts.length ? 1 : 0; j <= n; j++) {
      const t = j / n, v = a.clone();
      if (ang > 1e-4) { const sn = Math.sin(ang); v.multiplyScalar(Math.sin((1 - t) * ang) / sn).add(b.clone().multiplyScalar(Math.sin(t * ang) / sn)); }
      pts.push(v.multiplyScalar(1.006 + Math.sin(Math.PI * t) * Math.min(0.3, ang * 0.15)));
    }
    idx.push(pts.length - 1);
  }
  pathCore.geometry.dispose(); pathGlow.geometry.dispose();
  if (pts.length < 2) { pathCore.geometry = new THREE.BufferGeometry(); pathGlow.geometry = new THREE.BufferGeometry(); return idx; }
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const seg = pts.length - 1;
  pathCore.geometry = new THREE.TubeGeometry(curve, seg, 0.0016, 8, false);
  pathGlow.geometry = new THREE.TubeGeometry(curve, seg, 0.0045, 8, false);
  pathLine.setDraw(0);
  return idx;
}
let pathIdx = [];
function startPlay() {
  const mine = photos.filter(p => !p.sample);
  playList = (mine.length ? mine : photos).slice().sort((a, b) => a.utc - b.utc);
  if (playList.length < 1) return;
  pathIdx = buildPath(playList); pathLine.visible = true;
  playing = true; playIdx = 0; playTimer = 0; setSheet(0);
  $('play').innerHTML = icon('pause'); $('play').setAttribute('aria-label', '재생 멈춤');
  playStep();
}
function playStep() {
  const p = playList[playIdx]; if (!p) { stopPlay(true); return; }
  showCard(p, false);
  const from = pathIdx[Math.max(0, playIdx - 1)] || 0, to = pathIdx[playIdx] || 0;
  flyTo(p, { alt: 0.75, done: () => spring(from, to, v => pathLine.setDraw(Math.round(v)), { type: 'tween', duration: 0.8 }) });
  playTimer = 0;
}
function stopPlay(finished) {
  if (!playing) return;
  playing = false;
  $('play').innerHTML = icon('play'); $('play').setAttribute('aria-label', '날짜순 재생');
  if (finished) toast('여행 경로를 끝까지 봤어요. 카드를 닫으면 지금 시각으로 돌아가요.', 4000);
}
$('play').onclick = () => { haptic(); playing ? stopPlay() : startPlay(); };
const confirmAsk = (text, action) => new Promise(res => {
  const d = $('ask'); $('askT').textContent = text; $('askY').textContent = action; d.returnValue = '';
  d.addEventListener('close', () => res(d.returnValue === 'yes'), { once: true }); d.showModal();
});
$('ask').addEventListener('click', e => { if (e.target === $('ask')) $('ask').close(); }); // tap outside = cancel
$('clear').onclick = async () => {
  const mine = photos.filter(p => !p.sample); if (!mine.length) return;
  if (!await confirmAsk(`지구에 올린 사진 ${mine.length}장을 모두 뺄까요? 되돌릴 수 없어요. 사진첩의 원본은 그대로 있어요.`, `${mine.length}장 모두 지우기`)) return;
  if (!await save({ remove: mine.map(p => p.id) })) { toast('지우지 못했어요. 잠시 뒤 다시 해 주세요.', 4000); return; }
  mine.forEach(p => p.url && URL.revokeObjectURL(p.url));
  photos = samplePhotos(); tagCountries(); refreshUI(); hideCard(); stopPlay(); pathLine.visible = false; setTime(0, null);
  toast('내 사진을 모두 뺐어요.', 3000);
};
$('backup').onclick = async () => {
  const own = photos.filter(p => !p.sample), mine = own.filter(p => /^data:image\/[a-z]+;base64,/.test(p.thumb));
  if (!mine.length) return;
  // same line format as the Shortcuts file, so one importer reads both
  const text = mine.map(p => `${p.lat}|${p.lon}|${new Date(p.utc || 0).toISOString()}|${p.thumb.split(',')[1]}|off=${p.off}`).join('\n') + '\n';
  const d = new Date(), name = `photo-globe-백업-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.txt`;
  const file = new File([text], name, { type: 'text/plain' });
  try { if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
};

// ---------- viewer: swipe between, pull down to close, pinch / double-tap to zoom (Photos style) ----------
let vi = -1, vx = 0, vAnim = null;
const strip = $('strip');
let zs = 1, zx = 0, zy = 0; // zoom of the current photo
const curImg = () => strip.children[1]?.firstElementChild;
const applyZoom = () => { const im = curImg(); if (im) im.style.transform = `translate(${zx}px,${zy}px) scale(${zs})`; };
function clampPan(s, x, y) { const im = curImg(); if (!im) return [x, y]; const w = im.offsetWidth * s, h = im.offsetHeight * s; const mx = Math.max(0, (w - innerWidth) / 2), my = Math.max(0, (h - innerHeight) / 2); return [Math.max(-mx, Math.min(mx, x)), Math.max(-my, Math.min(my, y))]; }
function zoomTo(s, x, y) { const from = [zs, zx, zy]; [x, y] = clampPan(s, x, y); vAnim?.stop(); vAnim = M.animate(0, 1, { type: 'spring', stiffness: 380, damping: 34, onUpdate: k => { zs = from[0] + (s - from[0]) * k; zx = from[1] + (x - from[1]) * k; zy = from[2] + (y - from[2]) * k; applyZoom(); } }); }
function renderStrip() {
  strip.innerHTML = [-1, 0, 1].map(d => { const p = photos[(vi + d + photos.length) % photos.length]; return `<figure><img src="${p.url || p.thumb}" alt=""></figure>`; }).join('');
  zs = 1; zx = zy = 0; setVX(0);
  const p = photos[vi], l = photoLine(p);
  $('vtitle').textContent = l.title; $('vsub').textContent = l.sub;
  $('vdel').hidden = !!p.sample;
  [-1, 0, 1].forEach(async (d, j) => { // swap in the stored 1600 px copy when the original is gone
    const q = photos[(vi + d + photos.length) % photos.length]; if (q.url || q.sample) return;
    const b = await loadBig(q.id); if (!b) return; q.url = URL.createObjectURL(b);
    const img = strip.children[j]?.querySelector('img'); if (img && photos[(vi + d + photos.length) % photos.length] === q) img.src = q.url;
  });
}
const setVX = (x, y = 0, s = 1) => { vx = x; strip.style.transform = `translate(${x - innerWidth}px,${y}px) scale(${s})`; };
function openViewer(i) {
  if (i < 0) return; vi = i; $('viewer').classList.add('on'); renderStrip();
  spring(0, 1, v => { $('viewer').style.opacity = v; }, { stiffness: 420, damping: 40 });
}
function closeViewer() { spring(1, 0, v => { $('viewer').style.opacity = v; if (v <= 0.02) $('viewer').classList.remove('on'); }, { stiffness: 420, damping: 40 }); }
{
  const v = $('viewer'), P = new Map();
  let s = null, pin = null, lastTap = 0;
  v.addEventListener('pointerdown', e => {
    if (e.target.closest("button")) return; try { v.setPointerCapture(e.pointerId); } catch (err) {}
    P.set(e.pointerId, { x: e.clientX, y: e.clientY }); vAnim?.stop();
    if (P.size === 2) { const [a, b] = [...P.values()]; pin = { g: Math.hypot(a.x - b.x, a.y - b.y), s0: zs, x0: zx, y0: zy, cx: (a.x + b.x) / 2 - innerWidth / 2, cy: (a.y + b.y) / 2 - innerHeight / 2 }; s = null; return; }
    s = { x: e.clientX, y: e.clientY, t: performance.now(), ax: null, zx, zy };
  });
  v.addEventListener('pointermove', e => {
    if (!P.has(e.pointerId)) return; P.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pin && P.size === 2) {
      const [a, b] = [...P.values()], g = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2 - innerWidth / 2, cy = (a.y + b.y) / 2 - innerHeight / 2;
      let ns = pin.s0 * g / pin.g; ns = ns < 1 ? 1 - (1 - ns) * 0.4 : ns > 5 ? 5 + (ns - 5) * 0.3 : ns; // rubber band at both ends
      const k = ns / pin.s0; zs = ns; zx = cx - (pin.cx - pin.x0) * k; zy = cy - (pin.cy - pin.y0) * k; applyZoom(); return;
    }
    if (!s) return; const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (zs > 1.01) { zx = s.zx + dx; zy = s.zy + dy; applyZoom(); return; } // pan a zoomed photo
    if (!s.ax && Math.hypot(dx, dy) > 8) s.ax = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    if (s.ax === 'x') setVX(dx);
    if (s.ax === 'y' && dy > 0) { setVX(0, dy, 1 - Math.min(0.3, dy / 1200)); v.style.background = `rgba(0,0,0,${1 - Math.min(0.7, dy / 400)})`; }
  });
  const end = e => {
    if (!P.has(e.pointerId)) return; P.delete(e.pointerId);
    if (pin) { if (P.size < 2) { pin = null; const ns = Math.max(1, Math.min(5, zs)); zoomTo(ns, ns === 1 ? 0 : zx, ns === 1 ? 0 : zy); } s = null; return; }
    if (!s) return; const dx = e.clientX - s.x, dy = e.clientY - s.y, dt = performance.now() - s.t, ax = s.ax, st = s; s = null;
    v.style.background = '';
    if (Math.hypot(dx, dy) < 8 && dt < 300) { // double tap toggles zoom at the finger
      const now = performance.now();
      if (now - lastTap < 300) { lastTap = 0; if (zs > 1.01) zoomTo(1, 0, 0); else { const cx = e.clientX - innerWidth / 2, cy = e.clientY - innerHeight / 2; zoomTo(2.5, -cx * 1.5, -cy * 1.5); } }
      else lastTap = now;
      return;
    }
    if (zs > 1.01) { const [x, y] = clampPan(zs, zx, zy); if (x !== zx || y !== zy) zoomTo(zs, x, y); return; }
    if (ax === 'x') {
      const dir = (dx < -innerWidth / 4 || (dx < -30 && dt < 250)) ? 1 : (dx > innerWidth / 4 || (dx > 30 && dt < 250)) ? -1 : 0;
      vAnim = spring(vx, -dir * innerWidth, x => setVX(x), { stiffness: 320, damping: 34, onComplete: () => { if (dir) { vi = (vi + dir + photos.length) % photos.length; renderStrip(); haptic(); } } });
    } else if (ax === 'y') {
      if (dy > 120 || (dy > 40 && dt < 250)) closeViewer(); else spring(dy, 0, y => setVX(0, y), { stiffness: 400, damping: 34 });
    }
  };
  v.addEventListener('pointerup', end); v.addEventListener('pointercancel', end);
}
$('vclose').onclick = closeViewer;
$('vdel').onclick = async () => {
  const p = photos[vi]; if (!p || p.sample) return;
  if (!await confirmAsk('이 사진을 지구에서 뺄까요? 사진첩의 원본은 그대로 있어요.', '이 사진 빼기')) return;
  if (!await save({ remove: [p.id] })) { $('vsub').textContent = '지우지 못했어요. 잠시 뒤 다시 해 주세요.'; return; }
  if (p.url) URL.revokeObjectURL(p.url);
  stopPlay(); pathLine.visible = false; if (current === p || photoTime === p) { hideCard(); setTime(0, null); }
  photos = photos.filter(q => q !== p);
  const left = photos.length; if (!left) photos = samplePhotos();
  tagCountries(); refreshUI();
  if (left) { vi = Math.min(vi, left - 1); renderStrip(); } else closeViewer();
};
$('vgo').onclick = () => { closeViewer(); showCard(photos[vi], true); };
addEventListener('keydown', e => {
  if (!$('viewer').classList.contains('on')) return;
  if (e.key === 'Escape') closeViewer();
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { vi = (vi + (e.key === 'ArrowRight' ? 1 : -1) + photos.length) % photos.length; renderStrip(); }
});

// ---------- pins with clustering (feature 4), drawn in a screen-space layer ----------
const ui = new THREE.Scene(), glassScene = new THREE.Scene();
const oc = new THREE.OrthographicCamera(0, 1, 0, 1, -10, 10);
const pinGeo = new THREE.PlaneGeometry(1, 1);
const pinPool = [], pinCache = new Map();
// A map pin standing on the ground: glossy photo head with a bevelled rim, a tapered stem whose tip
// sits exactly on the spot, a soft drop shadow and a contact shadow where it meets the ground.
const PIN = { W: 192, H: 240, cx: 96, cy: 82, R: 70, tipY: 214 };
function pinTexture(p, count, sel) {
  const key = p.id + '|' + count + '|' + (sel ? 1 : 0);
  if (pinCache.has(key)) return pinCache.get(key);
  const { W, H, cx, cy, R, tipY } = PIN, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  const rim = sel ? ['#ffd27a', '#f29a1f'] : ['#ffffff', '#d9dde3'];
  const body = () => { // teardrop: head circle flowing into the stem
    const a = Math.asin(Math.min(0.999, R * 0.42 / R)); x.beginPath();
    x.arc(cx, cy, R, Math.PI / 2 + a, Math.PI / 2 - a);
    x.quadraticCurveTo(cx + R * 0.16, cy + R + 18, cx + 4, tipY - 6); x.quadraticCurveTo(cx, tipY + 1, cx - 4, tipY - 6);
    x.quadraticCurveTo(cx - R * 0.16, cy + R + 18, cx + Math.cos(Math.PI / 2 + a) * R, cy + Math.sin(Math.PI / 2 + a) * R); x.closePath();
  };
  const draw = img => {
    x.clearRect(0, 0, W, H);
    // contact shadow on the ground
    x.save(); x.translate(cx, tipY); x.scale(1, 0.34);
    let g = x.createRadialGradient(0, 0, 0, 0, 0, 30); g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, 30, 0, Math.PI * 2); x.fill(); x.restore();
    // body with drop shadow
    x.save(); x.shadowColor = 'rgba(0,0,0,.5)'; x.shadowBlur = 16; x.shadowOffsetY = 7;
    g = x.createLinearGradient(0, cy - R, 0, tipY); g.addColorStop(0, rim[0]); g.addColorStop(1, rim[1]);
    x.fillStyle = g; body(); x.fill(); x.restore();
    // stem shading: darker on the right so it reads as round
    x.save(); body(); x.clip(); g = x.createLinearGradient(cx - 14, 0, cx + 14, 0); g.addColorStop(0, 'rgba(255,255,255,.25)'); g.addColorStop(1, 'rgba(0,0,0,.18)');
    x.fillStyle = g; x.fillRect(cx - 20, cy + R * 0.6, 40, tipY); x.restore();
    // photo, inset with a thin inner shadow
    const r = R - 8;
    x.save(); x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.clip();
    if (img) { const k = Math.max(2 * r / img.width, 2 * r / img.height); x.drawImage(img, cx - img.width * k / 2, cy - img.height * k / 2, img.width * k, img.height * k); }
    else { x.fillStyle = '#2a2f38'; x.fillRect(cx - r, cy - r, 2 * r, 2 * r); }
    g = x.createRadialGradient(cx, cy, r * 0.75, cx, cy, r); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.35)'); x.fillStyle = g; x.fillRect(cx - r, cy - r, 2 * r, 2 * r);
    // glossy highlight across the top like a glass dome
    g = x.createLinearGradient(0, cy - r, 0, cy + r * 0.1); g.addColorStop(0, 'rgba(255,255,255,.38)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.beginPath(); x.ellipse(cx, cy - r * 0.42, r * 0.82, r * 0.5, 0, 0, Math.PI * 2); x.fill();
    x.restore();
    // crisp highlight on the rim's upper edge
    x.strokeStyle = 'rgba(255,255,255,.9)'; x.lineWidth = 2; x.beginPath(); x.arc(cx, cy, R - 1, Math.PI * 1.15, Math.PI * 1.85); x.stroke();
    if (count > 1) {
      const txt = count > 999 ? '999+' : String(count);
      x.font = '700 36px -apple-system,sans-serif'; const w = Math.max(50, x.measureText(txt).width + 24);
      const bx = Math.min(W - w - 3, cx + R * 0.5), by = 3;
      x.save(); x.shadowColor = 'rgba(0,0,0,.35)'; x.shadowBlur = 6; x.shadowOffsetY = 2;
      x.fillStyle = '#ffb547'; x.beginPath(); x.roundRect(bx, by, w, 46, 23); x.fill(); x.restore();
      x.strokeStyle = 'rgba(255,255,255,.95)'; x.lineWidth = 3; x.beginPath(); x.roundRect(bx, by, w, 46, 23); x.stroke();
      x.fillStyle = '#1d1406'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, bx + w / 2, by + 25);
    }
    t.needsUpdate = true;
  };
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  draw(null);
  loadImg(p.thumb).then(draw).catch(() => {});
  if (pinCache.size > 150) { const [k, v] = pinCache.entries().next().value; v.dispose(); pinCache.delete(k); }
  pinCache.set(key, t); return t;
}
let clusters = [];
const tmpV = new THREE.Vector3(), tmpN = new THREE.Vector3();
function updatePins() {
  const W = innerWidth, H = innerHeight, cam = camera.position, size = 54, gap = 46;
  const vis = [];
  for (const p of photos) {
    const v = p._v || (p._v = ll2v(p.lat, p.lon));
    // behind the horizon? A point on the unit sphere is visible when v·cam > 1. (A fixed margin like 1.001
    // hid every pin once the camera came lower than ~6 km, because then even the spot right below is < 1.001.)
    if (v.dot(cam) <= 1 + Math.min(1e-3, (cam.length() - 1) * 0.05)) continue;
    tmpV.copy(v).project(camera);
    if (tmpV.z > 1 || tmpV.z < -1) continue;
    const face = v.dot(tmpN.copy(cam).sub(v).normalize()); // 1 = seen from straight above, 0 = on the horizon
    vis.push({ p, face, x: (tmpV.x + 1) / 2 * W, y: (1 - tmpV.y) / 2 * H });
  }
  const alt = Math.max(1e-5, cam.length() - 1), upp = 2 * alt * Math.tan(camera.fov * D2R / 2) / H;
  const cell = 2 ** Math.ceil(Math.log2(Math.max(1e-6, gap * upp * R2D))); // degrees; only changes at zoom steps
  const groups = new Map();
  for (const o of vis) {
    const k = Math.floor(o.p.lat / cell) + ':' + Math.floor(o.p.lon / cell);
    let g = groups.get(k); if (!g) groups.set(k, g = { x: 0, y: 0, face: 0, items: [], rep: null });
    g.x += o.x; g.y += o.y; g.face += o.face; g.items.push(o.p);
    if (!g.rep || o.p === current || (g.rep !== current && o.p.utc > g.rep.utc)) g.rep = o.p;
  }
  const keys = [...groups.keys()].sort();
  let cl = keys.map(k => { const g = groups.get(k); return { x: g.x / g.items.length, y: g.y / g.items.length, face: g.face / g.items.length, rep: g.rep, items: g.items }; });
  // neighbouring cells can still land on top of each other: fold those together (order is fixed, so it does not flicker)
  for (let i = 0; i < cl.length; i++) for (let j = i + 1; j < cl.length; j++) {
    const A = cl[i], B = cl[j]; if (!B || Math.hypot(A.x - B.x, A.y - B.y) > gap) continue;
    const n = A.items.length + B.items.length;
    A.x = (A.x * A.items.length + B.x * B.items.length) / n; A.y = (A.y * A.items.length + B.y * B.items.length) / n;
    if (B.rep === current || (A.rep !== current && B.rep.utc > A.rep.utc)) A.rep = B.rep;
    A.face = (A.face * A.items.length + B.face * B.items.length) / n;
    A.items = A.items.concat(B.items); cl.splice(j, 1); j = i;
  }
  clusters = cl.sort((a, b) => a.y - b.y);
  clusters.forEach((c, i) => {
    let m = pinPool[i];
    if (!m) { m = new THREE.Mesh(pinGeo, new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, toneMapped: false, side: THREE.DoubleSide })); pinPool.push(m); ui.add(m); }
    m.visible = true;
    const sel = c.items.includes(current);
    m.material.map = pinTexture(c.rep, c.items.length, sel); m.material.needsUpdate = m.material.map !== m.userData.map; m.userData.map = m.material.map;
    const pop = pinPop && c.items.includes(pinPop.p) ? Math.max(0, 1 - (performance.now() - pinPop.t) / 260) : 0;
    // pins near the limb shrink and fade a little, so they sit on a sphere instead of a sticker sheet
    const depth = 0.72 + 0.28 * Math.sqrt(Math.max(0, c.face));
    const k = size / (2 * PIN.R) * (sel ? 1.18 : 1) * (1 + 0.18 * Math.sin(pop * Math.PI)) * depth; // css px per canvas px
    m.position.set(c.x, c.y - (PIN.tipY - PIN.H / 2) * k, 0); m.scale.set(PIN.W * k, -PIN.H * k, 1);
    m.material.opacity = Math.min(1, 0.35 + c.face * 4);
    c.hx = c.x; c.hy = c.y - (PIN.tipY - PIN.cy) * k; c.hr = PIN.R * k; // head, for tapping
    m.renderOrder = sel ? 2 : 1;
  });
  for (let i = clusters.length; i < pinPool.length; i++) pinPool[i].visible = false;
}

// ---------- liquid glass (shader adapted from liquidGL by NaughtyDuk, MIT) ----------
let fbTex = null, glassOK = !SAFE;
if (SAFE) document.body.classList.add('cssglass');
const glassEls = ['top', 'compass', 'toast', 'card', 'sheet'].map(id => $(id));
const glassMat = () => new THREE.ShaderMaterial({
  transparent: true, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
  uniforms: { tex: { value: null }, buf: { value: new THREE.Vector2() }, dpr: { value: DPR }, size: { value: new THREE.Vector2() }, m: { value: 24 }, rad: { value: 26 }, alpha: { value: 1 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
  fragmentShader: `precision highp float;
    uniform sampler2D tex; uniform vec2 buf, size; uniform float dpr, m, rad, alpha; varying vec2 vUv;
    float sdBox(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
    void main(){
      vec2 full = size + 2. * m;
      vec2 p = (vec2(vUv.x, vUv.y) - .5) * full;           // css px, y down
      vec2 b = size * .5; float r = min(rad, min(b.x, b.y));
      float d = sdBox(p, b, r);
      if (d > 0.) {                                         // soft drop shadow
        float ds = sdBox(p - vec2(0., 6.), b, r);
        gl_FragColor = vec4(0., 0., 0., 0.22 * alpha * exp(-max(ds, 0.) / 9.) * smoothstep(0., 1.5, d)); return;
      }
      float inside = -d;
      float bevel = min(min(b.x, b.y), 22.);
      float e = 1. - smoothstep(0., bevel, inside);          // 1 at the rim
      vec2 h = vec2(.5, 0.);
      vec2 n = normalize(vec2(sdBox(p + h.xy, b, r) - sdBox(p - h.xy, b, r), sdBox(p + h.yx, b, r) - sdBox(p - h.yx, b, r)) + 1e-6);
      vec2 off = n * (pow(e, 2.) * 9. + pow(e, 8.) * 16.);   // refraction toward the rim (liquidGL style bevel)
      vec2 fc = gl_FragCoord.xy, ob = vec2(off.x, -off.y) * dpr;
      vec3 acc = vec3(0.);
      float br = 7. * dpr;                                   // light frost so text stays readable
      for (int i = 0; i < 14; i++) {
        float fi = float(i), rr = sqrt((fi + .5) / 14.) * br, an = fi * 2.39996;
        acc += texture2D(tex, (fc + ob + vec2(cos(an), sin(an)) * rr) / buf).rgb;
      }
      vec3 col = acc / 14.;
      col.r = mix(col.r, texture2D(tex, (fc + ob * 1.25) / buf).r, e * .6);   // chromatic edge
      col.b = mix(col.b, texture2D(tex, (fc + ob * .75) / buf).b, e * .6);
      float l = dot(col, vec3(.299, .587, .114));
      col = mix(vec3(l), col, 1.35);                         // vibrancy
      col = mix(col, col * .55, smoothstep(.35, .8, l));     // adapt: darker over bright imagery so white text stays readable
      col = col * .78 + vec3(.035, .04, .05);                // dark tint for legibility
      float rimL = 1. - smoothstep(0., 1.4, inside);
      float lit = dot(n, normalize(vec2(-.45, -.9)));
      col += rimL * (.16 + .6 * max(lit, 0.) + .22 * max(-lit, 0.));
      col += smoothstep(bevel, 0., inside) * .045 * (1. + max(lit, 0.));
      col += (1. - smoothstep(0., size.y * .5, p.y + b.y)) * .03; // top sheen
      gl_FragColor = vec4(col, alpha * smoothstep(.5, -.5, d));
    }`
});
const glassMeshes = glassEls.map(el => { const g = new THREE.Mesh(pinGeo, glassMat()); glassScene.add(g); return { el, g }; });
function updateGlass() {
  for (const { el, g } of glassMeshes) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || el.offsetParent === null && cs.position !== 'fixed') { g.visible = false; continue; }
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) { g.visible = false; continue; }
    g.visible = true;
    const u = g.material.uniforms, m = u.m.value;
    u.size.value.set(r.width, r.height); u.rad.value = parseFloat(cs.borderTopLeftRadius) || 0; u.alpha.value = +cs.opacity;
    u.tex.value = fbTex; u.buf.value.set(canvas.width, canvas.height);
    g.position.set(r.left + r.width / 2, r.top + r.height / 2, 0); g.scale.set(r.width + 2 * m, r.height + 2 * m, 1);
  }
}

// ---------- globe taps ----------
nav.onPinTap = (x, y) => {
  const hit = clusters.slice().reverse().find(c => Math.hypot(c.hx - x, c.hy - y) < c.hr + 8 || Math.hypot(c.x - x, c.y - y) < 14);
  if (!hit) return false;
  haptic(); pinPop = { p: hit.rep, t: performance.now() };
  // a group: go straight to where its photos come apart, instead of a bit closer per tap
  const mid = hit.items.reduce((v, p) => v.add(p._v || ll2v(p.lat, p.lon)), new THREE.Vector3()).normalize();
  const fit = Math.max(...hit.items.map(p => mid.angleTo(p._v || ll2v(p.lat, p.lon)))) * 5;
  if (hit.items.length > 1 && fit > MIN_ALT * 4 && camera.position.length() - 1 > fit * 1.3) flyTo({ lat: Math.asin(mid.y) * R2D, lon: Math.atan2(-mid.z, mid.x) * R2D }, { alt: Math.min(fit, 0.9) });
  else showCard(hit.items.includes(current) ? current : hit.rep, true);
  return true;
};
nav.onTap = () => { // tapping empty space deselects, like Maps
  if (current && !playing) { hideCard(); setTime(0, null); }
};
let pinPop = null;
$('compass').onclick = () => { nav.northUp(); haptic(); };

// ---------- labels for sky bodies ----------
function place(el, obj) {
  tmpV.copy(obj.position).project(camera);
  const o = camera.position, d = obj.position.clone().sub(o).normalize(), b = o.dot(d), disc = b * b - (o.lengthSq() - 1.04);
  const hidden = disc > 0 && -b - Math.sqrt(disc) > 0;
  const x = (tmpV.x + 1) / 2 * innerWidth, y = (1 - tmpV.y) / 2 * innerHeight;
  const vis = !hidden && tmpV.z < 1 && x > 0 && x < innerWidth && y > 0 && y < innerHeight && !glassEls.some(g => { const r = g.getBoundingClientRect(); return r.width && x > r.left && x < r.right && y > r.top - 20 && y < r.bottom; });
  el.style.display = vis ? '' : 'none';
  if (vis) el.style.transform = `translate(${x}px,${y}px) translate(-50%,-160%)`;
}

const placeLabel = (el, obj, show) => { if (!show) { el.style.display = 'none'; return; } place(el, obj); };
let space = null;
function bindSpaceUI() {
  const map = { iss: 'tIss', sats: 'tSats', aurora: 'tAur', clouds: 'tCloud' };
  for (const [k, id] of Object.entries(map)) {
    const b = $(id); b.setAttribute('aria-pressed', space.state[k]);
    b.onclick = () => { const on = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', on); space.set(k, on); if (k === 'sats' && on) toast('인공위성 궤도 정보를 받는 중이에요. 수천 개라 몇 초 걸릴 수 있어요.', 3000); };
  }
  setInterval(() => {
    const i = space.info;
    $('spaceInfo').textContent = [i.iss, i.sats ? `위성 ${i.sats.toLocaleString()}개` : '', i.aurora ? '오로라 예보 ' + new Date(i.aurora).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' }) + ' 기준' : '', i.clouds ? '실시간 구름 적용' : ''].filter(Boolean).join(' · ') + (photoTime ? ' (사진 시각을 보는 중이라 실시간 정보는 숨김)' : '');
  }, 2000);
}

// ---------- loop ----------
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w < h ? 52 : 40; camera.updateProjectionMatrix();
  oc.right = w; oc.bottom = h; oc.updateProjectionMatrix();
  fbTex?.dispose(); fbTex = new THREE.FramebufferTexture(canvas.width, canvas.height);
  setY(detentY(detent));
}
addEventListener('resize', resize);

let last = performance.now(), clockT = 0;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (playing && !flight) { playTimer += dt; if (playTimer > 2.6) { playIdx++; playStep(); } }
  skyFrame(dt);
  clockT += dt; if (clockT > 20) { clockT = 0; updateClock(); }
  flyFrame(dt);
  const dist = camera.position.length();
  const alt = dist - 1;
  camera.near = Math.max(alt * 0.25, 2e-6); camera.far = 1200; camera.updateProjectionMatrix();
  cloudMat.uniforms.cfade.value = THREE.MathUtils.smoothstep(alt, 0.08, 0.5); cloudMesh.visible = alt > 0.08;
  { const k = THREE.MathUtils.smoothstep(alt, 0.05, 0.3); pathMat.opacity = k; pathGlowMat.opacity = 0.28 * k; } // up close the route line would be a wall across the view
  const lvl = tiles.update(now, innerWidth, innerHeight);
  $('attr').style.display = lvl ? '' : 'none';
  nav.frame(dt);
  { const h = nav.heading(), cp = $('compass'); const on = Math.abs(h) > 0.05 && camera.position.length() < 6; if (cp.classList.contains('on') !== on) cp.classList.toggle('on', on); if (on) cp.firstElementChild.style.transform = `rotate(${h}rad)`; }
  { // warm forward scatter when the sun sits on the earth's limb (sunrise seen from orbit)
    const toSun = sun.position.clone().sub(camera.position).normalize(), toC = camera.position.clone().negate().normalize();
    const a = Math.acos(Math.min(1, toSun.dot(toC))), er = Math.asin(Math.min(1, 1 / camera.position.length()));
    const near = Math.exp(-(((a - er) / 0.08) ** 2));
    glare.material.opacity = a < er - 0.01 ? 0 : 0.9 * near;
    sun.material.opacity = THREE.MathUtils.smoothstep(a - er, -0.004, 0.004);
  }
  space?.frame(dt, now, placeLabel, !photoTime);
  cloudOff.value = (cloudOff.value + dt * 0.00012) % 1;
  updatePins();
  planets.forEach(p => place(p.el, p.s)); place(moonLbl, moon); place(sunLbl, sun);

  renderer.autoClear = true; renderer.render(scene, camera);
  renderer.autoClear = false; renderer.render(ui, oc);
  if (glassOK) {
    try { renderer.copyFramebufferToTexture(fbTex); updateGlass(); renderer.render(glassScene, oc); }
    catch (e) { glassOK = false; document.body.classList.add('cssglass'); }
  }
  requestAnimationFrame(frame);
}

const TEX = SAFE ? 'tex/lo/' : 'tex/';
if (SAFE) { const b = $('fullq'); b.hidden = false; b.onclick = () => { LS.set('pg-safe', null); location.replace(location.pathname); }; }
canvas.addEventListener('webglcontextlost', e => {
  e.preventDefault(); LS.set('pg-safe', '1');
  const el = $('load'); el.style.opacity = 1; el.style.pointerEvents = 'auto'; el.innerHTML = '그래픽 메모리가 부족해 화면이 멈췄어요.<br><button class="wide" onclick="location.reload()">가벼운 모드로 다시 열기</button>';
});
(async () => {
  resize(); setY(sheetRange()); updateClock();
  photos = await restore(); if (!photos.length) photos = samplePhotos();
  photos.sort((a, b) => a.utc - b.utc);
  refreshUI(); homeView();
  requestAnimationFrame(frame);
  const [day, night, mt, sp, nm, cl] = await Promise.all([tex(TEX + 'day.jpg'), tex(TEX + 'night.jpg'), tex('tex/moon.jpg'), tex('tex/spec.jpg', false, true), tex('tex/normal.jpg', false), tex(TEX + 'clouds.jpg', false, true)]);
  const U = earthMat.uniforms;
  if (day) U.day.value = day; if (night) U.night.value = night; if (sp) U.spec.value = sp; if (nm) U.nrm.value = nm;
  if (cl && !cloudU.live.value) cloudU.tex.value = cl;
  space = createSpace({ scene, camera, sunDir, cloudUniforms: cloudU, mkLabel });
  bindSpaceUI();
  if (mt) { moon.material.map = mt; moon.material.color.set(0xffffff); moon.material.needsUpdate = true; }
  $('load').style.opacity = 0;
  if (storeBroken) toast('저장된 사진 목록을 읽지 못해 샘플을 보여 주고 있어요. 목록은 지워지지 않았으니 <b>새로고침</b>해 보세요.', 60000);
  else if (SAFE) toast('지난번에 화면이 갑자기 닫혀서 <b>가벼운 모드</b>로 열었어요. <b>설정과 백업</b>에서 고화질로 되돌릴 수 있어요.', 7000);
  else if (!photos.some(p => !p.sample)) toast('지금 보이는 핀은 <b>샘플</b>이에요. 핀을 누르면 그 사진을 찍은 순간의 햇빛으로 지구가 바뀌어요. 아래 <b>+</b>로 내 사진을 올려 보세요.', 9000);
  loadCountries();
})();
