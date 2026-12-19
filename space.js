// Live space layers: ISS, satellites (CelesTrak + satellite.js), NOAA aurora forecast, live clouds.
import * as THREE from 'three';

const R_KM = 6371;
const sat = () => window.satellite;
const cacheGet = (k, maxAgeMs) => { try { const o = JSON.parse(localStorage.getItem(k)); if (o && Date.now() - o.t < maxAgeMs) return o.d; } catch (e) {} return null; };
const cachePut = (k, d) => { try { localStorage.setItem(k, JSON.stringify({ t: Date.now(), d })); } catch (e) {} };
async function getJSON(url, key, maxAge) {
  const c = key && cacheGet(key, maxAge); if (c) return c;
  const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) throw new Error(r.status);
  const d = await r.json(); if (key) cachePut(key, d); return d;
}
// ECEF km -> scene frame (+x lon 0, +y north, -z lon 90E), earth radius = 1
const ecef2v = (p, out) => out.set(p.x / R_KM, p.z / R_KM, -p.y / R_KM);

export function createSpace({ scene, camera, sunDir, cloudUniforms, mkLabel }) {
  const state = { iss: true, sats: false, aurora: true, clouds: true };
  const issGroup = new THREE.Group(), satGroup = new THREE.Group(); scene.add(issGroup, satGroup);

  // ---- ISS ----
  let issRec = null;
  const dot = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fff'); g.addColorStop(0.25, '#fff'); g.addColorStop(0.45, 'rgba(120,220,255,.6)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const issSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, depthWrite: false, toneMapped: false, sizeAttenuation: false }));
  issSprite.scale.setScalar(0.035); issGroup.add(issSprite);
  const orbit = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: 0x8fdcff, dashSize: 0.02, gapSize: 0.012, transparent: true, opacity: 0.8, toneMapped: false }));
  issGroup.add(orbit);
  const issLbl = mkLabel('ISS 국제우주정거장');
  let issInfo = '';
  async function loadISS() {
    try {
      const d = await getJSON('https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=json', 'pg-iss', 6 * 3600e3);
      issRec = sat().json2satrec(d[0]);
    } catch (e) {
      try { // fallback: plain position feed
        const r = await (await fetch('https://api.wheretheiss.at/v1/satellites/25544')).json();
        issRec = null; issFallback = r;
      } catch (e2) {}
    }
    buildOrbit();
  }
  let issFallback = null;
  function propagate(rec, date, out) {
    const pv = sat().propagate(rec, date); if (!pv || !pv.position) return null;
    const g = sat().gstime(date), e = sat().eciToEcf(pv.position, g);
    return ecef2v(e, out);
  }
  function buildOrbit() {
    if (!issRec) return;
    const pts = [], now = Date.now();
    for (let m = -45; m <= 95; m += 1) { const v = propagate(issRec, new Date(now + m * 60e3), new THREE.Vector3()); if (v) pts.push(v); }
    orbit.geometry.dispose(); orbit.geometry = new THREE.BufferGeometry().setFromPoints(pts); orbit.computeLineDistances();
    orbit.userData.t = now;
  }

  // ---- satellites ----
  const GROUPS = [['starlink', 0xffffff], ['gps-ops', 0xffc46b], ['weather', 0x7cf2a0], ['stations', 0x8fdcff]];
  let sats = [], satPts = null, satLoading = false;
  async function loadSats() {
    if (satLoading || sats.length) return; satLoading = true;
    const all = [];
    for (const [g, col] of GROUPS) {
      try {
        const d = await getJSON(`https://celestrak.org/NORAD/elements/gp.php?GROUP=${g}&FORMAT=json`, 'pg-sat-' + g, 12 * 3600e3);
        for (const o of d) { try { all.push({ rec: sat().json2satrec(o), col: new THREE.Color(col) }); } catch (e) {} }
      } catch (e) {}
    }
    sats = all; satLoading = false;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(sats.length * 3), 3));
    const cols = new Float32Array(sats.length * 3); sats.forEach((s, i) => s.col.toArray(cols, i * 3));
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    satPts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false, toneMapped: false }));
    satGroup.add(satPts);
    stepSats(true);
    return sats.length;
  }
  let satCursor = 0; const tv = new THREE.Vector3();
  function stepSats(all) { // spread the work over frames
    if (!satPts) return;
    const pos = satPts.geometry.attributes.position, date = new Date(), n = sats.length;
    const chunk = all ? n : Math.max(300, Math.ceil(n / 6));
    for (let k = 0; k < chunk && n; k++) {
      const i = satCursor = (satCursor + 1) % n;
      const v = propagate(sats[i].rec, date, tv);
      if (v) pos.setXYZ(i, v.x, v.y, v.z); else pos.setXYZ(i, 0, 0, 0);
    }
    pos.needsUpdate = true;
  }

  // ---- aurora (NOAA SWPC OVATION, 30-90 min forecast) ----
  const auroraCanvas = document.createElement('canvas'); auroraCanvas.width = 360; auroraCanvas.height = 181;
  const auroraTex = new THREE.CanvasTexture(auroraCanvas); auroraTex.colorSpace = THREE.NoColorSpace; auroraTex.wrapS = THREE.RepeatWrapping;
  const auroraMat = new THREE.ShaderMaterial({
    uniforms: { map: { value: auroraTex }, sun: { value: sunDir }, t: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `varying vec2 vUv; varying vec3 vN; void main(){ vUv = uv; vN = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
    fragmentShader: `uniform sampler2D map; uniform vec3 sun; uniform float t; varying vec2 vUv; varying vec3 vN;
      void main(){
        float p = texture2D(map, vUv).r;
        float dark = 1. - smoothstep(-0.12, 0.08, dot(vN, normalize(sun)));
        float shimmer = 0.75 + 0.25 * sin(vUv.x * 180. + t * 1.3) * sin(vUv.y * 90. - t * 0.7);
        vec3 c = mix(vec3(0.1, 1., 0.45), vec3(0.8, 0.25, 0.9), smoothstep(0.55, 1., p));
        gl_FragColor = vec4(c * smoothstep(0.08, 0.6, p) * 1.3 * shimmer * (0.15 + 0.85 * dark), 1.);
      }`
  });
  const aurora = new THREE.Mesh(new THREE.SphereGeometry(1.018, 180, 90), auroraMat); aurora.renderOrder = 55; aurora.visible = false; scene.add(aurora);
  let auroraTime = '', auroraLoaded = false;
  async function loadAurora() {
    try {
      const d = await getJSON('https://services.swpc.noaa.gov/json/ovation_aurora_latest.json', 'pg-aurora', 20 * 60e3);
      const x = auroraCanvas.getContext('2d'), img = x.createImageData(360, 181);
      for (const [lon, lat, v] of d.coordinates) {
        const px = Math.round(((lon + 180) % 360 + 360) % 360), py = Math.round(90 - lat); // canvas row 0 = north
        if (px < 0 || px >= 360 || py < 0 || py > 180) continue;
        const i = (py * 360 + px) * 4, val = Math.min(255, v * 2.55 * 2.2);
        img.data[i] = img.data[i + 1] = img.data[i + 2] = val; img.data[i + 3] = 255;
      }
      x.putImageData(img, 0, 0); x.filter = 'blur(1px)'; x.drawImage(auroraCanvas, 0, 0); x.filter = 'none';
      auroraTex.needsUpdate = true; aurora.visible = state.aurora;
      auroraTime = d['Forecast Time'] || ''; auroraLoaded = true;
    } catch (e) {}
  }

  // ---- live clouds (matteason/live-cloud-maps, CC0, refreshed every 3 h from EUMETSAT/NOAA imagery) ----
  let liveClouds = null, staticClouds = null;
  function loadClouds() {
    const l = new THREE.TextureLoader(); l.setCrossOrigin('anonymous');
    const hour = Math.floor(Date.now() / 3600e3); // cache-bust per hour
    l.load(`https://clouds.matteason.co.uk/images/4096x2048/clouds-alpha.png?h=${hour}`, t => {
      t.colorSpace = THREE.NoColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4;
      liveClouds = t; applyClouds();
    }, undefined, () => {});
  }
  function applyClouds() {
    if (!staticClouds) staticClouds = cloudUniforms.tex.value;
    const live = state.clouds && liveClouds;
    cloudUniforms.tex.value = live ? liveClouds : staticClouds;
    cloudUniforms.chan.value.set(live ? 0 : 1, 0, 0, live ? 1 : 0);
    cloudUniforms.live.value = live ? 1 : 0;
    cloudUniforms.onChange?.();
  }

  // ---- per-frame ----
  let tIss = 0, tAur = 0, liveMode = true;
  const tmp = new THREE.Vector3();
  function frame(dt, now, placeLabel, isNow) {
    liveMode = isNow;
    auroraMat.uniforms.t.value = now / 1000;
    aurora.visible = state.aurora && isNow && auroraLoaded;
    issGroup.visible = state.iss && isNow;
    satGroup.visible = state.sats && isNow;
    if (issGroup.visible) {
      const d = new Date();
      let v = null;
      if (issRec) v = propagate(issRec, d, tmp);
      else if (issFallback) { const la = issFallback.latitude * Math.PI / 180, lo = issFallback.longitude * Math.PI / 180, r = 1 + issFallback.altitude / R_KM; v = tmp.set(r * Math.cos(la) * Math.cos(lo), r * Math.sin(la), -r * Math.cos(la) * Math.sin(lo)); }
      if (v) { issSprite.position.copy(v); issSprite.visible = true; } else issSprite.visible = false;
      if (issRec && Date.now() - (orbit.userData.t || 0) > 5 * 60e3) buildOrbit();
      placeLabel(issLbl, issSprite, issSprite.visible);
      if (v) { const alt = (v.length() - 1) * R_KM, lat = Math.asin(v.y / v.length()) * 180 / Math.PI, lon = Math.atan2(-v.z, v.x) * 180 / Math.PI; issInfo = `ISS 고도 ${alt.toFixed(0)}km · ${Math.abs(lat).toFixed(1)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(1)}°${lon >= 0 ? 'E' : 'W'}`; }
    } else placeLabel(issLbl, issSprite, false);
    if (satGroup.visible) stepSats(false);
    tAur += dt; if (tAur > 15 * 60) { tAur = 0; loadAurora(); loadClouds(); }
  }

  function set(k, on) {
    state[k] = on;
    if (k === 'sats' && on) loadSats();
    if (k === 'clouds') applyClouds();
  }
  loadISS(); loadAurora(); loadClouds();
  return { frame, set, state, get info() { return { iss: issInfo, sats: sats.length, aurora: auroraTime, clouds: !!liveClouds }; } };
}
