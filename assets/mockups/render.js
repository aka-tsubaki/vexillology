// Flag mockup renderer (three.js). Loaded by render.html (make-mockups.py) and by the main site's /flag/mockup page;
// either page needs the import map for 'three'. Assets load from beside this file.
// The cloth shapes (shapes/*.json) were frozen in the scratch tuning tools; here they are only redrawn.
// Photos and fabric scans: see README.md.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const W = 720, H = 816;                                   // 2x the ~360px card on the detail page
const SUPERSAMPLE = 2;   // drawn this many times larger; make-mockups.py scales it back to W x H (MSAA alone leaves the print's colour edges jagged)
const SUBDIVIDE = 4;     // the frozen cloth grid is coarse; each cell is split this many ways along a smooth curve so the outline doesn't kink
const FRAME = { indoor: 0.92, wave: 0.78, banner: 0.8 };   // share of the picture the subject may fill
const LIFT = { indoor: 0, wave: 0.1, banner: 0.08 };       // subject raised above centre (share of picture height)
// Where the middle of the flag's design lands, as a share of the way from the framed position to the
// picture's centre: indoor puts it dead centre; wave centres it across only; banner nudges it right part way.
const CENTRE_ON_DESIGN = { indoor: { x: 1, y: 1 }, banner: { x: 0.5, y: 0 }, wave: { x: 1, y: 0, dx: 0.04 } };   // dx: then this far right of centre (share of half the width)
const INDOOR_DOWN_TO = -0.35;                              // indoor picture reaches this far down the pole
// Each frozen cloth's own width : height, measured along the cloth. A flag of other proportions is cut from it, never
// stretched over it (a stretched Hinomaru was an oval): see cut().
const CLOTH = { indoor: 1.511 / 0.902, wave: 1.815 / 1.081, banner: 0.9 / 1.501 };
const BANNER_WIDTH = 0.9;                                  // the frozen banner's, before cutting
const BANNER_GAP = 0.2;                                    // clear space between the banner and its pole
const BACKGROUND = {                                       // photo behind each picture, blur in px at full size
  wave: { src: 'bg/sky-wave.jpg', blur: 3 },
  indoor: { src: 'bg/curtain-indoor.jpg', blur: 0 },
  banner: { src: 'bg/sky-banner.jpg', blur: 3 },
};
// Flag cloth: a polyester plain-weave scan. rep = weave repeats across the flag's width; print = how much
// of the cloth's grain shows through the dye; ns = bump strength.
const FABRIC = { name: 'bi_stretch', rep: 14, print: 0.45, ns: 0.9, sheen: 0.5 };

const here = p => new URL(p, import.meta.url).href;
const json = u => fetch(here(u)).then(r => r.json());
const loadImg = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
const look = await json('look.json');
const shapes = Object.fromEntries(await Promise.all(['indoor', 'wave', 'banner'].map(async k => [k, await json(`shapes/${k}.json`)])));

const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
r.setPixelRatio(SUPERSAMPLE); r.setSize(W, H, false);
r.toneMapping = THREE.NeutralToneMapping;                 // keeps the flag's colours true
r.shadowMap.enabled = true; r.shadowMap.type = THREE.VSMShadowMap;
const envMap = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
const steel = new THREE.MeshPhysicalMaterial({ color: 0x9aa0a6, metalness: 1, roughness: 0.35 });
const white = new THREE.MeshPhysicalMaterial({ color: 0xf2f2f0, roughness: 0.35, clearcoat: 0.5 });

// ---- backgrounds: the photo cover-cropped to the picture, blurred for depth of field --------------
async function photo({ src, blur }) {
  const im = await loadImg(here(src)), c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'), s = Math.max(W / im.width, H / im.height), w = im.width * s, h = im.height * s;
  if (blur) g.filter = `blur(${blur}px)`;
  g.drawImage(im, (W - w) / 2 - blur * 2, (H - h) / 2 - blur * 2, w + blur * 4, h + blur * 4);   // overdraw so blur keeps the edges
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const backgrounds = Object.fromEntries(await Promise.all(Object.entries(BACKGROUND).map(async ([k, b]) => [k, await photo(b)])));

// ---- fabric -------------------------------------------------------------------------------------
const fabricDiff = await loadImg(here(`fabric/${FABRIC.name}_diff.jpg`));
const loadTex = url => new Promise(ok => new THREE.TextureLoader().load(url, t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; ok(t); }));
const [fabricNor, fabricRough] = await Promise.all([loadTex(here(`fabric/${FABRIC.name}_nor_gl.jpg`)), loadTex(here(`fabric/${FABRIC.name}_rough.jpg`))]);

// The flag as dyed cloth: the print, the cloth's grain blended in (soft-light around mid grey, so it adds
// texture without lifting or darkening the colours), and a hem: a shaded band round the edge with stitches.
function printed(src) {
  const w = 2048, h = Math.round(w * src.height / src.width), c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.drawImage(src, 0, 0, w, h);
  const t = document.createElement('canvas'); t.width = t.height = Math.round(w / FABRIC.rep); const tg = t.getContext('2d');
  tg.filter = 'grayscale(1)'; tg.drawImage(fabricDiff, 0, 0, t.width, t.height);
  const px = tg.getImageData(0, 0, t.width, t.height), d = px.data; let sum = 0;
  for (let i = 0; i < d.length; i += 4) sum += d[i];
  const mean = sum / (d.length / 4);
  for (let i = 0; i < d.length; i += 4) d[i] = d[i+1] = d[i+2] = 128 + (d[i] - mean) * 1.8;
  tg.putImageData(px, 0, 0);
  g.save(); g.globalCompositeOperation = 'soft-light'; g.globalAlpha = FABRIC.print; g.fillStyle = g.createPattern(t, 'repeat'); g.fillRect(0, 0, w, h); g.restore();
  const m = Math.min(w, h), band = m * 0.018, stitch = m * 0.026;
  g.fillStyle = 'rgba(0,0,0,0.07)';
  g.fillRect(0, 0, w, band); g.fillRect(0, h - band, w, band); g.fillRect(0, 0, band, h); g.fillRect(w - band, 0, band, h);
  g.setLineDash([m * 0.009, m * 0.006]); g.lineWidth = m * 0.0022;
  g.strokeStyle = 'rgba(0,0,0,0.28)'; g.strokeRect(stitch, stitch, w - 2 * stitch, h - 2 * stitch);
  g.strokeStyle = 'rgba(255,255,255,0.22)'; g.strokeRect(stitch + 1.5, stitch + 1.5, w - 2 * stitch, h - 2 * stitch);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; return tex;
}
function flagMaterial(src, L) {
  const aspect = src.height / src.width, nor = fabricNor.clone(), rough = fabricRough.clone();
  for (const t of [nor, rough]) { t.repeat.set(FABRIC.rep, FABRIC.rep * aspect); t.needsUpdate = true; }
  return new THREE.MeshPhysicalMaterial({ map: printed(src), side: THREE.DoubleSide, normalMap: nor, normalScale: new THREE.Vector2(FABRIC.ns, FABRIC.ns),
    roughnessMap: rough, roughness: 1, sheen: FABRIC.sheen, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xffffff) });
}
// Vertical hanging: transposed, so the hoist's top edge runs along the bar and the canton stays upper left.
function transposed(im) {
  const c = document.createElement('canvas'); c.width = im.height; c.height = im.width;
  const g = c.getContext('2d'); g.setTransform(0, 1, 1, 0, 0, 0); g.drawImage(im, 0, 0); return c;
}

// ---- geometry & framing -------------------------------------------------------------------------
function geometry(shape) {
  const { cols, rows } = shape, g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(shape.positions, 3));
  const uv = [], idx = [], id = (i, j) => j * cols + i;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) uv.push(i / (cols - 1), 1 - j / (rows - 1));
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) idx.push(id(i,j), id(i,j+1), id(i+1,j), id(i+1,j), id(i,j+1), id(i+1,j+1));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
// The part of the frozen cloth that a flag of this width : height takes: a shorter one loses the far end, a longer one the
// lower edge (the banner, hung sideways: the bottom, or its right side, the rest then centred under the arm).
function cut(kind, aspect) {
  const u = Math.min(1, aspect / CLOTH[kind]), v = Math.min(1, CLOTH[kind] / aspect), shape = smooth(shapes[kind], SUBDIVIDE, u, v);
  if (kind === 'banner') for (let i = 0; i < shape.positions.length; i += 3) shape.positions[i] += BANNER_WIDTH * (1 - u) / 2;
  if (kind === 'indoor') {         // turned about the pole until the lowest corner (lower fly, the last point) hangs in front of it, as the uncut cloth's does (asked for)
    const p = shape.positions, n = p.length, c = shape.cam, t = Math.atan2(c[0] - c[3], c[2] - c[5]) - Math.atan2(p[n - 3], p[n - 1]), cos = Math.cos(t), sin = Math.sin(t);
    for (let i = 0; i < n; i += 3) [p[i], p[i + 2]] = [p[i] * cos + p[i + 2] * sin, p[i + 2] * cos - p[i] * sin];
  }
  return { ...shape, u };
}
// The cloth grid refined k times per cell: Catmull-Rom through the frozen points (it passes through them, so the shape keeps),
// over the first `u` of its width and the first `v` of its height.
function smooth(s, k, uMax, vMax) {
  const { cols, rows, positions: p } = s, C = (cols - 1) * k + 1, R = (rows - 1) * k + 1, out = new Float32Array(C * R * 3);
  const at = (i, j, a) => p[(Math.min(rows - 1, Math.max(0, j)) * cols + Math.min(cols - 1, Math.max(0, i))) * 3 + a];
  const cr = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  for (let J = 0; J < R; J++) for (let I = 0; I < C; I++) {
    const x = I / k * uMax, y = J / k * vMax, i = Math.min(cols - 2, Math.floor(x)), j = Math.min(rows - 2, Math.floor(y)), u = x - i, v = y - j;
    for (let a = 0; a < 3; a++) {
      const row = jj => cr(at(i - 1, jj, a), at(i, jj, a), at(i + 1, jj, a), at(i + 2, jj, a), u);
      out[(J * C + I) * 3 + a] = cr(row(j - 1), row(j), row(j + 1), row(j + 2), v);
    }
  }
  return { ...s, cols: C, rows: R, positions: out };
}
// the middle of the design: the cloth vertex at the centre of the grid
function designCentre(shape) {
  const k = (Math.floor(shape.rows / 2) * shape.cols + Math.floor(shape.cols / 2)) * 3;
  return new THREE.Vector3(shape.positions[k], shape.positions[k + 1], shape.positions[k + 2]);
}

// Camera along `dir` (subject -> camera) at the nearest distance where every corner of `box` fits in `fill`.
function fit(cam, box, dir, fill) {
  const centre = box.getCenter(new THREE.Vector3());
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize(), up = new THREE.Vector3().crossVectors(dir, right);
  const tv = Math.tan(cam.fov * Math.PI / 360) * fill, th = tv * cam.aspect;
  let d = 0;
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    const q = new THREE.Vector3(x, y, z).sub(centre), px = q.dot(right), py = q.dot(up), pz = q.dot(dir);
    d = Math.max(d, Math.abs(px) / th + pz, Math.abs(py) / tv + pz);
  }
  cam.position.copy(centre).addScaledVector(dir, d); cam.lookAt(centre); cam.updateProjectionMatrix();
  return { up, right, d };
}
// Slide the camera sideways/up (same direction) so `p` moves the given share of the way to the picture's centre.
function centreOn(cam, p, share, right, up) {
  cam.updateMatrixWorld();
  const ndc = p.clone().project(cam), depth = p.clone().sub(cam.position).dot(cam.getWorldDirection(new THREE.Vector3()));
  const tv = Math.tan(cam.fov * Math.PI / 360) * depth, th = tv * cam.aspect;
  cam.position.addScaledVector(right, (ndc.x * share.x - (share.dx || 0)) * th).addScaledVector(up, ndc.y * share.y * tv);
}

// Shift lens: the wave camera looks up at the flag, which leans the pole. Keep the viewpoint, turn the camera
// level (verticals stay vertical) and slide the picture up so the same point stays at its centre.
function levelCamera(cam) {
  cam.updateMatrixWorld();
  const fwd = cam.getWorldDirection(new THREE.Vector3()), aim = cam.position.clone().add(fwd);
  cam.lookAt(cam.position.clone().add(new THREE.Vector3(fwd.x, 0, fwd.z))); cam.updateMatrixWorld();
  const ndc = aim.project(cam);
  cam.setViewOffset(W, H, -ndc.x * W / 2, -ndc.y * H / 2, W, H);   // ponytail: tilt ~10°, so the frame barely changes
}

function add(scene, geo, mat, x, y, z, rotZ = 0) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.z = rotZ; m.castShadow = true; scene.add(m); return m;
}

function draw(kind, im) {
  const print = kind === 'banner' ? transposed(im) : im, shape = cut(kind, print.width / print.height), geo = geometry(shape), L = look[kind];
  r.toneMappingExposure = L.exposure;
  const scene = new THREE.Scene();
  scene.environment = envMap; scene.environmentIntensity = L.envIntensity; scene.background = backgrounds[kind];
  const key = new THREE.DirectionalLight(0xfff4e8, 1.6), az = L.lightAz * Math.PI / 180, el = L.lightEl * Math.PI / 180;
  key.position.set(Math.sin(az) * Math.cos(el) * 8, Math.sin(el) * 8, Math.cos(az) * Math.cos(el) * 8);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 8; key.shadow.blurSamples = 16;
  Object.assign(key.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 0.5, far: 30 }); scene.add(key);
  const mat = flagMaterial(print, L);
  add(scene, geo, mat, 0, 0, 0);

  const box = (geo.computeBoundingBox(), geo.boundingBox.clone());
  if (kind === 'indoor') {          // floor stand; the picture stops above the base
    const top = 1.2, floor = -1.9;
    add(scene, new THREE.CylinderGeometry(0.02, 0.02, top - floor, 24), steel, 0, (top + floor) / 2, 0);
    add(scene, new THREE.SphereGeometry(0.035, 24, 16), steel, 0, top + 0.04, 0);
    box.expandByPoint(new THREE.Vector3(0, 1.28, 0)).expandByPoint(new THREE.Vector3(0, INDOOR_DOWN_TO, 0));
  } else if (kind === 'wave') {     // tall white pole, plain ball top
    const top = 0.75;
    add(scene, new THREE.CylinderGeometry(0.03, 0.04, 12, 32), white, 0, top - 5.9, 0);
    add(scene, new THREE.SphereGeometry(0.05, 32, 16), white, 0, top + 0.05, 0);
    box.expandByPoint(new THREE.Vector3(0, 0.85, 0));
  } else {                          // pole on the right (wall side), arm reaching left over the banner
    const bw = BANNER_WIDTH * shape.u, top = 1.1, px = bw / 2 + BANNER_GAP, armL = px + bw / 2 + 0.05;
    add(scene, new THREE.CylinderGeometry(0.035, 0.04, 8, 32), steel, px, top - 3.6, -0.03);
    add(scene, new THREE.CylinderGeometry(0.014, 0.014, armL, 16), steel, px - armL / 2, top + 0.015, 0, Math.PI / 2);
    add(scene, new THREE.SphereGeometry(0.045, 24, 16), steel, px, top + 0.42, -0.03);
    box.expandByPoint(new THREE.Vector3(bw / 2 + BANNER_GAP, 1.57, 0));
  }
  const c = shape.cam, cam = new THREE.PerspectiveCamera(c[6], W / H, 0.1, 200);
  const { up, right, d } = fit(cam, box, new THREE.Vector3(c[0] - c[3], c[1] - c[4], c[2] - c[5]).normalize(), FRAME[kind]);
  cam.position.addScaledVector(up, -2 * d * Math.tan(cam.fov * Math.PI / 360) * LIFT[kind]);
  if (CENTRE_ON_DESIGN[kind]) centreOn(cam, designCentre(shape), CENTRE_ON_DESIGN[kind], right, up);
  if (kind === 'wave') levelCamera(cam);
  r.render(scene, cam);
  cam.clearViewOffset();
  mat.map.dispose(); mat.dispose(); geo.dispose();
  return r.domElement.toDataURL('image/png');
}

export const SIZE = [W, H];   // final picture size; what draw() returns is SUPERSAMPLE times larger
// flag image URL -> { indoor, banner, wave } PNG data URLs (used by render.html for make-mockups.py, and by index.html)
export async function renderFlag(url) {
  const im = await loadImg(url);
  return { indoor: draw('indoor', im), banner: draw('banner', im), wave: draw('wave', im) };
}
