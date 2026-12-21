// Streams satellite imagery tiles onto the globe when zoomed in.
// Imagery: Esri World Imagery (attribution required), fallback EOX Sentinel-2 cloudless.
import * as THREE from 'three';

const D2R = Math.PI / 180;
// blankTile=false: where Esri has no imagery that close, answer 404 instead of a grey "Map data not yet
// available" picture, so the sharpest level that does exist can be shown.
const SOURCES = [
  { url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}?blankTile=false`, max: 19 },
  { url: (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/${z}/${y}/${x}.jpg`, max: 15 }
];

const tileLon = (x, z) => x / 2 ** z * 360 - 180;
const tileLat = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) / D2R;
const lon2x = (lon, z) => (lon + 180) / 360 * 2 ** z;
const lat2y = (lat, z) => { const r = Math.max(-85.05, Math.min(85.05, lat)) * D2R; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };

export function createTiles({ scene, camera, renderer, uniforms, maxCache = 160, tilePx = 256 }) {
  const group = new THREE.Group(); scene.add(group);
  const cache = new Map(); // key -> {mesh, tex, state, used}
  const texLoader = new THREE.TextureLoader(); texLoader.setCrossOrigin('anonymous');
  const aniso = renderer.capabilities.getMaxAnisotropy();
  let src = 0, fails = 0, oks = 0;
  const zoomU = { value: 0 }; // continuous tile zoom level, drives how the night side is drawn

  const mat = tex => new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, night: uniforms.night, sun: uniforms.sun, fade: { value: 0 }, zl: zoomU },
    transparent: true, depthTest: false, depthWrite: false,
    vertexShader: `attribute vec2 uv1; varying vec2 vUv; varying vec2 vG; varying vec3 vN; varying vec3 vW;
      void main(){ vUv = uv; vG = uv1; vW = (modelMatrix * vec4(position, 1.)).xyz; vN = normalize(vW);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); } // position is relative to the tile's centre, see patch()`,
    fragmentShader: `uniform sampler2D map, night; uniform vec3 sun; uniform float fade, zl;
      varying vec2 vUv; varying vec2 vG; varying vec3 vN; varying vec3 vW;
      void main(){
        if (dot(normalize(vW), cameraPosition) < 1.0) discard; // beyond the horizon
        vec3 N = normalize(vN), L = normalize(sun);
        float d = dot(N, L), lit = smoothstep(-0.06, 0.10, d);
        vec3 dc = texture2D(map, vUv).rgb;
        vec3 sunCol = mix(vec3(1., 0.72, 0.5), vec3(1., 0.98, 0.95), smoothstep(0., 0.18, d));
        float close = smoothstep(4.5, 9.5, zl);
        vec3 dayCol = dc * sunCol * (mix(0.06, 0.6, close) + 1.1 * max(d, 0.));
        // Night side up close: the city-lights map is only 4K, so at street level it is a smeared
        // orange blob over a black ground. Fade it out as you zoom in and show the imagery itself
        // under cool moonlight instead, so the map stays readable at any hour.
        vec3 lights = pow(texture2D(night, vG).rgb, vec3(1.6)) * vec3(1.7, 1.25, 0.8) * 2.2 * (1. - close);
        float lum = dot(dc, vec3(0.299, 0.587, 0.114));
        vec3 moon = mix(vec3(lum), dc, 0.55) * vec3(0.62, 0.72, 0.95) * mix(0.03, 0.75, close);
        vec3 col = mix(lights + moon, dayCol, lit);
        gl_FragColor = vec4(col, fade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });

  // Vertices are stored relative to the tile's centre. Absolute coordinates on a unit globe only resolve about
  // 0.4 m in 32-bit floats, which bends and shakes the picture when the camera is a few hundred metres up.
  function patch(z, x, y, O) {
    const S = z < 5 ? 32 : z < 9 ? 16 : 8, pos = [], uv = [], uv1 = [], idx = [];
    const n = 2 ** z, my0 = y, my1 = y + 1;
    for (let j = 0; j <= S; j++) {
      const lat = tileLat(my0 + (my1 - my0) * j / S, z);
      for (let i = 0; i <= S; i++) {
        const lon = tileLon(x + i / S, z);
        const cl = Math.cos(lat * D2R);
        pos.push(cl * Math.cos(lon * D2R) - O.x, Math.sin(lat * D2R) - O.y, -cl * Math.sin(lon * D2R) - O.z);
        uv.push(i / S, 1 - j / S);
        uv1.push((lon + 180) / 360, (lat + 90) / 180);
      }
    }
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
      const a = j * (S + 1) + i, b = a + 1, c = a + S + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1, 2));
    g.setIndex(idx);
    return g;
  }

  const dirOf = (z, x, y) => { const la = tileLat(y + 0.5, z) * D2R, lo = tileLon(x + 0.5, z) * D2R; return new THREE.Vector3(Math.cos(la) * Math.cos(lo), Math.sin(la), -Math.cos(la) * Math.sin(lo)); };
  function want(z, x, y) {
    const k = `${z}/${x}/${y}`, now = performance.now();
    let t = cache.get(k);
    if (t && t.state === 'error' && now - t.used0 > 20000) { cache.delete(k); t = null; } // maybe it was only the network
    if (t) { t.used = now; return t; }
    t = { k, z, x, y, used: now, used0: now, state: 'loading', mesh: null };
    cache.set(k, t);
    texLoader.load(SOURCES[src].url(z, x, y), tex => {
      oks++;
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = aniso; tex.generateMipmaps = true;
      if (cache.get(k) !== t) { tex.dispose(); return; }
      const O = dirOf(z, x, y);
      t.mesh = new THREE.Mesh(patch(z, x, y, O), mat(tex)); t.mesh.position.copy(O);
      t.mesh.renderOrder = z; t.mesh.visible = false;
      group.add(t.mesh); t.state = 'ready';
    }, undefined, () => {
      t.state = 'error'; fails++;
      if (fails > 6 && oks === 0 && src < SOURCES.length - 1) { src++; fails = 0; clear(); }
    });
    return t;
  }
  // a tile, or the closest coarser one that exists
  function best(z, x, y) { let t = want(z, x, y); while (t.state === 'error' && z > 2) { z--; x >>= 1; y >>= 1; t = want(z, x, y); } return t; }
  function drop(t) { if (t.mesh) { group.remove(t.mesh); t.mesh.geometry.dispose(); t.mesh.material.uniforms.map.value.dispose(); t.mesh.material.dispose(); } cache.delete(t.k); }
  function clear() { [...cache.values()].forEach(drop); }

  let last = 0, active = new Set(), level = 0, prevLog = null, skipped = false, pinned = new Set(), pinnedAt = 0;
  const tmp = new THREE.Vector3();
  const zoomFor = (lat, upp, px) => Math.log2(2 * Math.PI * Math.max(0.2, Math.cos(lat * D2R)) / (px * upp));
  const uppFor = (alt, H) => 2 * alt * Math.tan(camera.fov * D2R / 2) / H; // earth radii per css px straight below
  // Tiles of one level that touch the screen, nearest first. sees(dir, margin) decides whether one is in view.
  function around(z, lat, lon, upp, W, H, sees) {
    const n = 2 ** z, size = 2 * Math.PI * Math.max(0.2, Math.cos(lat * D2R)) / n / upp; // css px per tile
    const fx = lon2x(lon, z), fy = lat2y(lat, z), r = Math.min(8, Math.ceil(Math.hypot(W, H) / 2 / size * 1.3) + 1), out = [];
    for (let y = Math.floor(fy) - r; y <= fy + r; y++) for (let x = Math.floor(fx) - r; x <= fx + r; x++) {
      if (y < 0 || y >= n || (n < 2 * r + 1 && (x < 0 || x >= n))) continue;
      const xx = (x % n + n) % n;
      if (sees(dirOf(z, xx, y), size, z)) out.push([z, xx, y, Math.hypot(x + 0.5 - fx, y + 0.5 - fy)]);
    }
    return out.sort((a, b) => a[3] - b[3]);
  }
  const levels = z => [...new Set([Math.max(2, z - 5), Math.max(2, z - 2), z])]; // coarse first: something is always there to look at
  const clampZ = z => Math.max(2, Math.min(SOURCES[src].max, Math.ceil(z)));
  // Load where the camera is about to land, so it is already sharp on arrival.
  function prefetch(lat, lon, alt, W, H) {
    if (alt > 1.2) return;
    const upp = uppFor(alt, H), z = clampZ(zoomFor(lat, upp, tilePx)); pinned = new Set(); pinnedAt = performance.now();
    const w = Math.cos(lat * D2R);
    for (const lz of levels(z)) for (const [a, x, y] of around(lz, lat, lon, upp, W, H, (d, size) => {
      const dx = (Math.atan2(-d.z, d.x) - lon * D2R) * w / upp, dy = (Math.asin(d.y) - lat * D2R) / upp;
      return Math.abs(dx) < W / 2 + size * 0.6 && Math.abs(dy) < H / 2 + size * 0.6;
    })) pinned.add(want(a, x, y).k);
  }
  function update(now, W, H) {
    const dist = camera.position.length(), alt = dist - 1;
    let pending = skipped; // sharper tiles held back during a fast zoom count as still to come
    for (const k of active) { const t = cache.get(k); if (t?.state === 'loading' || (t?.mesh && t.mesh.material.uniforms.fade.value < 1)) { pending = true; break; } } // not there, or still fading in
    for (const t of cache.values()) if (t.mesh) {
      const on = active.has(t.k), f = t.mesh.material.uniforms.fade;
      if (on) t.left = t.idle = 0;
      else { if (!t.left) t.left = now; if (pending || !t.idle) t.idle = now; } // left: out of use since; idle: nothing left to wait for since
      // the old picture stays until the new one is fully there, so zooming never shows a blurrier layer in between
      const keep = on || (now - t.left < 15000 && now - t.idle < 500); // 500: a level that turns out not to exist gets its stand-in a moment later
      f.value = keep ? Math.min(1, f.value + 0.08) : Math.max(0, f.value - 0.05);
      t.mesh.visible = f.value > 0.01;
    }
    if (now - last < 150) return level;
    const L = Math.log(alt), rush = prevLog != null && Math.abs(L - prevLog) / Math.max(1, now - last) > 0.0018; // racing through zoom levels
    prevLog = L; last = now;
    if (alt > 1.2) { active = new Set(); level = 0; prune(now); return 0; }
    const dir = tmp.copy(camera.position).normalize();
    const lat = Math.asin(dir.y) / D2R, lon = Math.atan2(-dir.z, dir.x) / D2R, upp = uppFor(alt, H);
    zoomU.value = zoomFor(lat, upp, 320);
    const z = clampZ(zoomFor(lat, upp, tilePx)); level = z;
    const reach = Math.min(Math.PI / 2, Math.acos(1 / dist) + 0.05), v = new THREE.Vector3(), set = new Set();
    const sees = (d, size, lz) => {
      if (d.angleTo(dir) > reach + 2 * Math.PI / 2 ** lz) return false;
      v.copy(d).project(camera); const m = size * 0.75;
      return Math.abs(v.x) * W / 2 < W / 2 + m && Math.abs(v.y) * H / 2 < H / 2 + m;
    };
    skipped = false;
    for (const lz of levels(z)) for (const [a, x, y] of around(lz, lat, lon, upp, W, H, sees)) {
      if (rush && lz > Math.max(2, z - 5) && !cache.has(`${a}/${x}/${y}`)) { skipped = true; continue; } // passing through: do not download every level
      set.add(best(a, x, y).k);
    }
    active = set;
    prune(now);
    return z;
  }
  function prune(now) {
    if (now - pinnedAt > 8000) pinned.clear();
    if (cache.size < maxCache) return;
    [...cache.values()].filter(t => !active.has(t.k) && !pinned.has(t.k) && !(t.mesh?.visible && cache.size < maxCache * 1.5)).sort((a, b) => a.used - b.used).slice(0, cache.size - Math.round(maxCache * 0.75)).forEach(drop);
  }
  return { update, prefetch, get source() { return src; } };
}
