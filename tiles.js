// Streams satellite imagery tiles onto the globe when zoomed in.
// Imagery: Esri World Imagery (attribution required), fallback EOX Sentinel-2 cloudless.
import * as THREE from 'three';

const D2R = Math.PI / 180;
const SOURCES = [
  { url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${y}/${x}`, max: 19 },
  { url: (z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/${z}/${y}/${x}.jpg`, max: 15 }
];

const tileLon = (x, z) => x / 2 ** z * 360 - 180;
const tileLat = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) / D2R;
const lon2x = (lon, z) => (lon + 180) / 360 * 2 ** z;
const lat2y = (lat, z) => { const r = Math.max(-85.05, Math.min(85.05, lat)) * D2R; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };

export function createTiles({ scene, camera, renderer, uniforms }) {
  const group = new THREE.Group(); scene.add(group);
  const cache = new Map(); // key -> {mesh, tex, state, used}
  const texLoader = new THREE.TextureLoader(); texLoader.setCrossOrigin('anonymous');
  const aniso = renderer.capabilities.getMaxAnisotropy();
  let src = 0, fails = 0, oks = 0;

  const mat = tex => new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, night: uniforms.night, sun: uniforms.sun, fade: { value: 0 } },
    transparent: true, depthTest: false, depthWrite: false,
    vertexShader: `attribute vec2 uv1; varying vec2 vUv; varying vec2 vG; varying vec3 vN; varying vec3 vW;
      void main(){ vUv = uv; vG = uv1; vN = normalize(position); vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform sampler2D map, night; uniform vec3 sun; uniform float fade;
      varying vec2 vUv; varying vec2 vG; varying vec3 vN; varying vec3 vW;
      void main(){
        if (dot(normalize(vW), cameraPosition) < 1.0) discard; // beyond the horizon
        vec3 N = normalize(vN), L = normalize(sun);
        float d = dot(N, L), lit = smoothstep(-0.10, 0.12, d);
        vec3 dc = texture2D(map, vUv).rgb;
        vec3 sunCol = mix(vec3(1., 0.55, 0.3), vec3(1., 0.97, 0.92), smoothstep(0., 0.35, d));
        vec3 dayCol = dc * sunCol * (0.06 + 1.1 * max(d, 0.));
        vec3 lights = pow(texture2D(night, vG).rgb, vec3(1.6)) * vec3(1.7, 1.25, 0.8) * 2.2;
        vec3 col = mix(lights + dc * 0.02, dayCol, lit);
        col += vec3(1., 0.42, 0.18) * exp(-pow(d * 7., 2.)) * 0.10;
        gl_FragColor = vec4(col, fade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });

  function patch(z, x, y) {
    const S = z < 5 ? 32 : z < 9 ? 16 : 8, pos = [], uv = [], uv1 = [], idx = [];
    const n = 2 ** z, my0 = y, my1 = y + 1;
    for (let j = 0; j <= S; j++) {
      const lat = tileLat(my0 + (my1 - my0) * j / S, z);
      for (let i = 0; i <= S; i++) {
        const lon = tileLon(x + i / S, z);
        const cl = Math.cos(lat * D2R);
        pos.push(cl * Math.cos(lon * D2R), Math.sin(lat * D2R), -cl * Math.sin(lon * D2R));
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

  function want(z, x, y) {
    const k = `${z}/${x}/${y}`;
    let t = cache.get(k);
    if (t) { t.used = performance.now(); return t; }
    t = { k, z, used: performance.now(), state: 'loading', mesh: null };
    cache.set(k, t);
    const s = SOURCES[src];
    texLoader.load(s.url(z, x, y), tex => {
      oks++;
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = aniso; tex.generateMipmaps = true;
      if (!cache.has(k)) { tex.dispose(); return; }
      t.mesh = new THREE.Mesh(patch(z, x, y), mat(tex));
      t.mesh.renderOrder = z; t.born = performance.now();
      group.add(t.mesh); t.state = 'ready';
    }, undefined, () => {
      t.state = 'error'; fails++;
      if (fails > 6 && oks === 0 && src < SOURCES.length - 1) { src++; fails = 0; clear(); }
    });
    return t;
  }
  function drop(t) { if (t.mesh) { group.remove(t.mesh); t.mesh.geometry.dispose(); t.mesh.material.uniforms.map.value.dispose(); t.mesh.material.dispose(); } cache.delete(t.k); }
  function clear() { [...cache.values()].forEach(drop); }

  let last = 0, active = new Set(), level = 0;
  const tmp = new THREE.Vector3();
  function update(now, H) {
    const dist = camera.position.length(), alt = dist - 1;
    // fade tiles in once loaded
    for (const t of cache.values()) if (t.mesh) {
      const on = active.has(t.k);
      const f = t.mesh.material.uniforms.fade;
      f.value = on ? Math.min(1, f.value + 0.08) : Math.max(0, f.value - 0.05);
      t.mesh.visible = f.value > 0.01;
    }
    if (now - last < 150) return level; last = now;
    if (alt > 0.6) { active = new Set(); level = 0; prune(now); return 0; }
    const dir = tmp.copy(camera.position).normalize();
    const lat = Math.asin(dir.y) / D2R, lon = Math.atan2(-dir.z, dir.x) / D2R;
    const upp = 2 * alt * Math.tan(camera.fov * D2R / 2) / H; // earth radii per css px at nadir
    const max = SOURCES[src].max;
    let z = Math.floor(Math.log2(2 * Math.PI * Math.max(0.2, Math.cos(lat * D2R)) / (320 * upp)));
    z = Math.max(2, Math.min(max, z)); level = z;
    const set = new Set();
    // the chosen level around the view centre, plus coarser parents so nothing is ever blank
    const reach = Math.min(Math.PI / 2, Math.acos(1 / dist) + 0.05); // horizon angle
    for (const [lz, rad] of [[z, 3], [Math.max(2, z - 2), 2], [Math.max(2, z - 4), 2]]) {
      const n = 2 ** lz, cx = Math.floor(lon2x(lon, lz)), cy = Math.floor(lat2y(lat, lz));
      const r = Math.min(rad, n);
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        const yy = cy + dy; if (yy < 0 || yy >= n) continue;
        const xx = ((cx + dx) % n + n) % n;
        const cLat = tileLat(yy + 0.5, lz), cLon = tileLon(xx + 0.5, lz);
        const v = new THREE.Vector3(Math.cos(cLat * D2R) * Math.cos(cLon * D2R), Math.sin(cLat * D2R), -Math.cos(cLat * D2R) * Math.sin(cLon * D2R));
        if (v.angleTo(dir) > reach + 2 * Math.PI / n) continue;
        set.add(want(lz, xx, yy).k);
      }
    }
    active = set;
    prune(now);
    return z;
  }
  function prune(now) {
    if (cache.size < 160) return;
    [...cache.values()].filter(t => !active.has(t.k)).sort((a, b) => a.used - b.used).slice(0, cache.size - 120).forEach(drop);
  }
  return { update, get source() { return src; } };
}
