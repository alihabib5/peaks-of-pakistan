// Shared 3D terrain engine. One WebGL renderer per page, drawn on demand. Light and shade: sky.ts, bake.ts and ground.ts.
// Terrain models are 16-bit heights packed in lossless WebP: height (m) = (R*256 + G) / 4.
// The mesh carries the shape. Slope, shading and cast shadow come from textures at the full
// resolution of the elevation data, and the shader in ground.ts adds rock, scree, ice, snow and forest on top.
import * as T from 'three';
import type { Peak, TerrainMeta } from '../lib/peaks';
import { terrain } from './stage';
import { lightAt } from '../lib/daylight';
import { groundOf, NEVER } from '../lib/ground';
import { gradeAt, type RGB } from '../lib/sky';
import { shoreMap, stillLakes, waterOf, type Water } from '../lib/water';
import { VERT, FRAG, noiseTile, cellTile, skyTexture, paintSky } from './ground';
import { createBaker } from './bake';
import { createAir } from './air';
import { createMirror } from './mirror';

export type Mode = 'home' | 'peak' | 'guide';
export interface Tag { label: string; la?: number; lo?: number; href?: string; html?: string; i?: number; onClick?: () => void; km?: number; show?: [number, number] }
/** The part of the stage that cards and panels leave open, in pixels from its top left corner. */
export interface Room { left: number; right: number; top: number; bottom: number }
export interface GuideHooks {
  route: [number, number, number, number][];
  km: number;
  cams: [number, number, number, number?][]; // heading, distance, height, aim above the marker; the overview first, then one per stop
  stops: { k: number }[];
  prog: { k: number; s: number };
  look?: [number, number, number]; // what the opening view looks at
  scale?: number; // size of the trail and marker
  air?: boolean; // a flight over the land: the line and marker are not drawn
  guess?: number; // km from which the line is an estimate, not a mapped trail
  room?: (s: number) => Room | null; // open part of the picture at a place between two stops; null on wide screens
}
export interface Settings { season: string; weather: string; tod: number }

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
// K2 is seen from the north-west: its south face has holes in the source elevation data.
const TURN: Record<string, number> = { k2: -2.5 };
const LOW = ['makra', 'miranjani', 'mushkpuri', 'ganga-choti', 'pir-chinasi', 'musa-ka-musalla', 'tilla-jogian'];

const SKY_POWER = 0.45; // light of the sky against the sun
const NO_MIRROR = -99; // no lake to reflect in
const DRIFT_MS = 6000; // how long particles move after a touch or a scroll
const SLOW_FRAME = 1 / 31; // seconds between pictures while snow falls on a page left alone: 30 a second
const DRY = new T.DataTexture(new Uint8Array([0]), 1, 1, T.RedFormat);
DRY.needsUpdate = true;
const VALLEY_SIDE = 0.27; // slope (rise over run) from which ground counts as the side of a valley

/** Turns a grid of 0 (here) and big numbers into the distance to the nearest 0, in two sweeps. */
function spread(d: Float32Array, w: number, h: number, side: number) {
  const slant = side * Math.SQRT2;
  const sweep = (i: number, j: number, s: number) => {
    const q = i * w + j, up = i - s >= 0 && i - s < h, back = j - s >= 0 && j - s < w, on = j + s >= 0 && j + s < w;
    let m = d[q];
    if (back) m = Math.min(m, d[q - s] + side);
    if (up) { m = Math.min(m, d[q - s * w] + side); if (back) m = Math.min(m, d[q - s * w - s] + slant); if (on) m = Math.min(m, d[q - s * w + s] + slant); }
    d[q] = m;
  };
  for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) sweep(i, j, 1);
  for (let i = h - 1; i >= 0; i--) for (let j = w - 1; j >= 0; j--) sweep(i, j, -1);
}

interface Heights { h: Float32Array; w: number; H: number }

export function createEngine(TERRAIN: Record<string, TerrainMeta>, BY: Record<string, Peak>, settings: Settings = { season: 'summer', weather: 'clear', tod: 8 }) {
  const cv = document.createElement('canvas');
  const R = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, powerPreference: 'high-performance' });
  cv.setAttribute('aria-hidden', 'true');
  R.setPixelRatio(Math.min(devicePixelRatio, innerWidth < 700 ? 1.5 : 2));
  const S = new T.Scene();
  const cam = new T.PerspectiveCamera(38, 1, 0.05, 80);
  const small = innerWidth < 700 || (navigator.maxTouchPoints > 0 && Math.min(screen.width, screen.height) < 700);
  const U = {
    noi: { value: noiseTile() }, cells: { value: cellTile(small ? 2 : 8) }, surf: { value: null as T.Texture | null }, shd: { value: null as T.Texture | null }, uvT: { value: new T.Vector4() }, hs: { value: new T.Vector2() }, kpu: { value: 2 },
    open: { value: null as T.Texture | null }, land: { value: null as T.Texture | null }, wet: { value: DRY as T.Texture }, mir: { value: null as T.Texture | null }, env: { value: skyTexture() },
    sun: { value: new T.Vector3() }, sunC: { value: new T.Color() }, glow: { value: new T.Color() }, fogC: { value: new T.Color() },
    gLo: { value: new T.Vector3(1, 1, 1) }, gHi: { value: new T.Vector3(1, 1, 1) }, gSat: { value: 1 }, res: { value: new T.Vector2(1, 1) }, mirY: { value: NO_MIRROR }, silt: { value: 0 }, tm: { value: 0 },
    fog: { value: 0.02 }, snow: { value: 4500 }, green: { value: 1 }, aut: { value: 0 }, pi: { value: 0 }, drawn: { value: 1 },
    rockA: { value: new T.Color() }, rockB: { value: new T.Color() }, dip: { value: new T.Vector3() }, layers: { value: 1 }, ice: { value: NEVER }, farm: { value: 0 },
  };
  // The shape alone goes first, without colour, so that slopes hidden behind others are never shaded.
  const shape = new T.ShaderMaterial({ vertexShader: VERT, fragmentShader: 'void main(){}', uniforms: U, colorWrite: false });
  const terr = new T.ShaderMaterial({
    uniforms: U, vertexShader: VERT, fragmentShader: FRAG, defines: { OCT: small ? 4 : 6 },
    transparent: true, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, // the edges fade into the sky
  });
  const baker = createBaker(R, small), air = createAir(U, small), mirror = createMirror(R, U);
  S.add(air.group);

  let cur: any = null, ctl: any = null, host: HTMLElement | null = null, dirty = true, mode: Mode | '' = '';
  let tags: { el: HTMLElement; p: T.Vector3; i?: number; show?: [number, number] }[] = [];
  let guide: GuideHooks | null = null, line: any = null, ball: any = null, curve: any = null;
  let onCurve: (km: number) => number; // place along the curve, 0 to 1, for a distance along the route
  const cache: Record<string, Promise<Heights>> = {};

  function img(k: string): Promise<Heights> {
    return (cache[k] ??= (async () => {
      const i = await createImageBitmap(await terrain(k), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const c = document.createElement('canvas');
      c.width = i.width; c.height = i.height;
      const x = c.getContext('2d', { willReadFrequently: true })!;
      x.drawImage(i, 0, 0);
      const d = x.getImageData(0, 0, i.width, i.height).data, h = new Float32Array(i.width * i.height);
      for (let j = 0; j < h.length; j++) h[j] = (d[j * 4] * 256 + d[j * 4 + 1]) / 4;
      return { h, w: i.width, H: i.height };
    })());
  }

  /** step: mesh points per data point (1 = every point). The textures always use every point. */
  function build(k: string, g: Heights, step = 1, water: Water | null = null) {
    const W = g.w, H = g.H, b = TERRAIN[k].b, n = W * H;
    const km = (b[2] - b[0]) * 111.32 * Math.cos(((b[1] + b[3]) / 2) * Math.PI / 180), s = 12 / km;
    const lakes = water && !water.silt ? stillLakes(g.h, water.shores, W, H, b, (km * 1000) / (W - 1)) : { h: g.h, level: null }, height = lakes.h;
    const ys = s / 1000, dz = 12 * (((b[3] - b[1]) * 111.2) / km);
    let mn = 1e9, hi = 0;
    for (const v of height) { if (v < mn) mn = v; if (v > hi) hi = v; }
    const sx = 12 / (W - 1), sz = dz / (H - 1), at = (i: number, j: number) => height[clamp(i, 0, H - 1) * W + clamp(j, 0, W - 1)];

    // Slope, openness and curvature for every data point.
    const sum = new Float64Array((W + 1) * (H + 1));
    for (let i = 0; i < H; i++) for (let j = 0, r = 0; j < W; j++) { r += height[i * W + j] - mn; sum[(i + 1) * (W + 1) + j + 1] = sum[i * (W + 1) + j + 1] + r; }
    const mean = (i: number, j: number, r: number) => {
      const a = Math.max(0, i - r), c = Math.min(H, i + r + 1), d = Math.max(0, j - r), e = Math.min(W, j + r + 1);
      return (sum[c * (W + 1) + e] - sum[a * (W + 1) + e] - sum[c * (W + 1) + d] + sum[a * (W + 1) + d]) / ((c - a) * (e - d));
    };
    const cell = (km * 1000) / (W - 1), rad = [130, 420, 1300].map((m) => Math.max(2, Math.round(m / cell)));
    const px = new Uint8Array(n * 4);
    for (let i = 0; i < H; i++) for (let j = 0; j < W; j++) {
      const q = i * W + j, h = height[q] - mn;
      const nw = at(i - 1, j - 1), no = at(i - 1, j), ne = at(i - 1, j + 1), we = at(i, j - 1), ea = at(i, j + 1), sw = at(i + 1, j - 1), so = at(i + 1, j), se = at(i + 1, j + 1);
      const nx = -(ne + 2 * ea + se - nw - 2 * we - sw) / (8 * cell), nz = -(sw + 2 * so + se - nw - 2 * no - ne) / (8 * cell), l = Math.hypot(nx, 1, nz);
      let ao = 1, cv = 0;
      for (let r = 0; r < 3; r++) {
        const t = (h - mean(i, j, rad[r])) / (rad[r] * cell);
        if (!r) cv = t;
        ao *= clamp(1 + t * (r ? 1.5 : 1.1), 0.62, 1.12);
      }
      px[q * 4] = ((nx / l) * 0.5 + 0.5) * 255; px[q * 4 + 1] = ((nz / l) * 0.5 + 0.5) * 255;
      px[q * 4 + 2] = clamp(ao / 1.3, 0, 1) * 255; px[q * 4 + 3] = clamp(cv * 2.4 * 0.5 + 0.5, 0, 1) * 255;
    }
    /** How far every point is from a valley side: for the bands on glaciers and river beds. */
    function valleys() {
      const far = new Float32Array(SW * SH), r = rad[0];
      for (let p = 0; p < SH; p++) for (let q = 0; q < SW; q++) {
        const i = p * ss, j = q * ss, dx = mean(i, j + r, r) - mean(i, j - r, r), dy = mean(i + r, j, r) - mean(i - r, j, r);
        far[p * SW + q] = Math.hypot(dx, dy) / (2 * r * cell) > VALLEY_SIDE ? 0 : 1e9;
      }
      spread(far, SW, SH, cell * ss);
      return Uint8Array.from(far, (d) => Math.min(255, d / 8));
    }
    const tex = (d: Uint8Array, w: number, h: number, f: T.PixelFormat) => {
      const t = new T.DataTexture(d as any, w, h, f);
      t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.generateMipmaps = true; t.unpackAlignment = 1;
      t.anisotropy = Math.min(small ? 2 : 8, R.capabilities.getMaxAnisotropy()); t.needsUpdate = true;
      return t;
    };
    const surf = tex(px, W, H, T.RGBAFormat), ss = W > 400 ? 2 : 1, SW = Math.ceil(W / ss), SH = Math.ceil(H / ss);
    const land = tex(valleys(), SW, SH, T.RedFormat), baked = baker.make(height, W, H, cell);
    const shores = water && shoreMap(water.shores, W, H, b, cell), wet = shores && tex(shores, W, H, T.RedFormat);

    // Mesh
    const row = (m: number) => { const o: number[] = []; for (let i = 0; i < m - 1; i += step) o.push(i); o.push(m - 1); return o; };
    const I = row(H), J = row(W), mw = J.length, mh = I.length, pos = new Float32Array(mw * mh * 3);
    for (let i = 0, o = 0; i < mh; i++) for (let j = 0; j < mw; j++) { pos[o++] = -6 + J[j] * sx; pos[o++] = (height[I[i] * W + J[j]] - mn) * ys; pos[o++] = -dz / 2 + I[i] * sz; }
    const ix = new Uint32Array((mw - 1) * (mh - 1) * 6);
    for (let i = 0, o = 0; i < mh - 1; i++) for (let j = 0; j < mw - 1; j++) {
      const a = i * mw + j, c = a + mw;
      // split each cell along the flatter diagonal so ridges stay sharp
      if (Math.abs(pos[a * 3 + 1] - pos[c * 3 + 4]) < Math.abs(pos[a * 3 + 4] - pos[c * 3 + 1])) { ix[o++] = a; ix[o++] = c; ix[o++] = c + 1; ix[o++] = a; ix[o++] = c + 1; ix[o++] = a + 1; }
      else { ix[o++] = a; ix[o++] = c; ix[o++] = a + 1; ix[o++] = a + 1; ix[o++] = c; ix[o++] = c + 1; }
    }
    const ge = new T.BufferGeometry();
    ge.setAttribute('position', new T.BufferAttribute(pos, 3));
    ge.setIndex(new T.BufferAttribute(ix, 1));
    const gr = new T.Group();
    const first = new T.Mesh(ge, shape);
    first.renderOrder = -5;
    gr.add(first, new T.Mesh(ge, terr));
    const Y = (x: number, z: number) => {
      const j = clamp((x + 6) / sx, 0, W - 1.001), i = clamp((z + dz / 2) / sz, 0, H - 1.001), a = i | 0, c = j | 0, f = i - a, e = j - c;
      return (mix(mix(at(a, c), at(a, c + 1), e), mix(at(a + 1, c), at(a + 1, c + 1), e), f) - mn) * ys;
    };
    const ll = (la: number, lo: number) => {
      const x = -6 + ((lo - b[0]) / (b[2] - b[0])) * 12, z = -dz / 2 + ((b[3] - la) / (b[3] - b[1])) * dz;
      return new T.Vector3(x, Y(x, z), z);
    };
    const drop = () => { ge.dispose(); surf.dispose(); land.dispose(); wet?.dispose(); baker.dispose(baked); };
    return { k, W, H, ys, sx, sz, dz, mn, hi, gr, ge, Y, ll, km, cell, surf, land, wet, baked, silt: water?.silt ?? 0, mirY: lakes.level === null ? NO_MIRROR : (lakes.level - mn) * ys, drop };
  }

  /** Point the terrain material at a model. */
  function use(m: any) {
    U.surf.value = m.surf; U.shd.value = m.baked.shadow.texture; U.open.value = m.baked.open.texture; U.land.value = m.land; U.kpu.value = m.km / 12;
    U.wet.value = m.wet ?? DRY; U.silt.value = m.silt; U.mirY.value = m.mirY;
    U.hs.value.set(1 / m.ys, m.mn);
    const id = peakOf(m.k), { rock, dip, layers, ice, farm } = groundOf(id, BY[id]?.g, BY[id]?.e);
    U.rockA.value.set(rock[0]); U.rockB.value.set(rock[1]); U.dip.value.set(...dip); U.layers.value = layers; U.ice.value = ice; U.farm.value = farm;
    U.uvT.value.set(6 + m.sx / 2, m.dz / 2 + m.sz / 2, 1 / (m.W * m.sx), 1 / (m.H * m.sz));
  }

  const peakOf = (k: string) => k.replace(/-trek$/, ''); // a trek model belongs to its peak
  const isLow = (k: string) => LOW.includes(peakOf(k)) || (BY[peakOf(k)]?.e ?? 9e9) < 4300;
  // how much grass and forest shows; the Baltoro is bare rubble and ice
  const GREEN: Record<string, number> = { nanga: 0.6, k2: 0.08, rakaposhi: 0.6, tirich: 0.12, 'mingli-sar': 0.2 };
  const greenOf = (k: string) => (isLow(k) ? (BY[peakOf(k)]?.g === 'South and west' ? 0.35 : 1) : GREEN[peakOf(k)] ?? 0.3);

  function light(): [string, string] {
    const { dir, power, moon, high, night } = lightAt(mode === 'guide' ? settings.tod : 16.3);
    U.sun.value.set(...dir).normalize();
    // from low sun to high sun, or from low sun through dusk into night
    const c = (low: string, day: string, dusk: string, dark: string) => new T.Color(low).lerp(new T.Color(day), high)
      .lerp(new T.Color(dusk), clamp(night * 2, 0, 1)).lerp(new T.Color(dark), clamp(night * 2 - 1, 0, 1));
    U.sunC.value.set(moon ? '#a9c0ee' : '#ff9a55').lerp(new T.Color('#fff3df'), high).multiplyScalar(power);
    const top = c('#5d7fa6', '#5fa3c4', '#33456f', '#0a1530'), hor = c('#ffc496', '#dcebea', '#b98a93', '#263858');
    const wx = mode === 'guide' ? settings.weather : 'clear';
    if (wx !== 'clear') {
      const g = new T.Color(wx === 'haze' ? '#d9d6cc' : '#c3cdd3').lerp(new T.Color('#1d2942'), night);
      top.lerp(g, 0.75); hor.lerp(g, 0.85);
      U.sunC.value.multiplyScalar(wx === 'haze' ? 0.75 : 0.4);
    }
    U.fogC.value.setStyle('#' + hor.getHexString(), T.LinearSRGBColorSpace); // already a display colour: the shader mixes haze last
    U.fog.value = mode === 'home' ? 0.03 : wx === 'clear' ? 0.028 : wx === 'haze' ? 0.11 : 0.16;
    // the same colours as light: what the sky sends down, and how the picture is graded
    const zenith = c('#6f87b0', '#a9c6da', '#7b8bb8', '#465b8c'), rim = c('#c9a08c', '#c4d6dc', '#a08fae', '#465b8c'), cloud = wx === 'clear' ? 0 : wx === 'haze' ? 0.6 : 0.9;
    const rgb = (x: T.Color, by = 1): RGB => [x.r * by, x.g * by, x.b * by], grade = gradeAt(high, night, wx);
    paintSky(U.env.value, { sun: U.sun.value.toArray() as RGB, sunC: rgb(U.sunC.value), zenith: rgb(zenith, SKY_POWER), rim: rgb(rim, SKY_POWER), ground: [0.2, 0.18, 0.15], cloud });
    U.gLo.value.set(...grade.dark); U.gHi.value.set(...grade.bright); U.gSat.value = grade.colour;
    U.glow.value.set(moon ? '#5f78b8' : '#ff9a4d').lerp(new T.Color('#fff0d0'), high).multiplyScalar(power * (1 - cloud * 0.8));
    air.sky.top.value.setStyle('#' + top.getHexString(), T.LinearSRGBColorSpace); // shown as it is, like the haze
    air.sky.night.value = night; air.sky.cover.value = cloud; air.sky.moon.value = moon ? 1 : 0;
    air.dust.shade.value.copy(zenith).multiplyScalar(wx === 'snow' ? 1.6 : 0.5);
    if (host) host.style.background = `linear-gradient(#${top.getHexString()},#${hor.getHexString()} 62%)`;
    const sea = mode === 'guide' ? settings.season : 'summer', k = cur?.k as string | undefined;
    U.aut.value = sea === 'autumn' ? 1 : sea === 'winter' ? 0.6 : 0;
    U.snow.value = sea === 'winter' ? 2350 : k && isLow(k) ? 4600 : 5050;
    U.green.value = k ? greenOf(k) : 1;
    if (mode === 'guide') air.fill(wx === 'snow' ? 'snow' : k && isLow(k) ? 'dust' : 'crystals');
    if (cur) baker.cast(cur.baked, cur.cell, U.sun.value, cur.hi);
    wake();
    return ['#' + top.getHexString(), '#' + hor.getHexString()];
  }

  /** Something changed: draw, and let the particles drift for a while. They rest after that, to save the battery. */
  function wake() { dirty = true; stirred = performance.now(); }

  function addRoute() {
    const RT = guide!.route, sc = guide!.scale ?? 1;
    const rows = RT.filter((_, i) => i % 2 === 0 || i === RT.length - 1);
    const pts = rows.map((r) => {
      const x = -6 + r[1] * cur.sx, z = -cur.dz / 2 + r[0] * cur.sz;
      return new T.Vector3(x, cur.Y(x, z) + 0.018 * sc, z);
    });
    curve = new T.CatmullRomCurve3(pts, false, 'centripetal');
    // The curve is measured along the slope, the route in flat km: look up one from the other.
    const per = 8, lens = (curve.arcLengthDivisions = (pts.length - 1) * per, curve.getLengths()), all = lens[lens.length - 1];
    onCurve = (k) => {
      const i = Math.min(Math.max(rows.findIndex((r) => r[3] >= k), 1), rows.length - 1), a = rows[i - 1][3], b = rows[i][3];
      return mix(lens[(i - 1) * per], lens[i * per], clamp((k - a) / (b - a), 0, 1)) / all;
    };
    const m = new T.ShaderMaterial({
      uniforms: { p: U.pi, d: U.drawn, g: { value: guide!.guess ? onCurve(guide!.guess) : 2 }, n: { value: guide!.km / (0.03 * cur.km * sc) } },
      vertexShader: 'varying float u;void main(){u=uv.x;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position.z-=.0012*gl_Position.w;}',
      // past g the line is an estimate, drawn as dashes
      fragmentShader: 'varying float u;uniform float p,d,g,n;void main(){if(u>d)discard;if(u>g&&fract((u-g)*n)>.55)discard;gl_FragColor=vec4(u<=p?vec3(1.,.42,.05):vec3(1.),1.);}',
    });
    line = new T.Mesh(new T.TubeGeometry(curve, Math.max(700, RT.length * 2), 0.013 * sc, 6), m);
    ball = new T.Mesh(new T.SphereGeometry(0.05 * sc, 20, 14), new T.MeshBasicMaterial({ color: '#ff7a1a', depthTest: false, transparent: true }));
    ball.renderOrder = 6;
    const ring = new T.Mesh(new T.SphereGeometry(0.066 * sc, 20, 14), new T.MeshBasicMaterial({ color: '#fff', depthTest: false, transparent: true }));
    ring.renderOrder = 5;
    ball.add(ring);
    line.visible = ball.visible = !guide!.air; // a flight must not look like a trail
    cur.gr.add(line, ball);
  }

  /* opening of a guide: the camera settles over the mountain while the trail draws itself; scrolling on ends it */
  const OPENING = 2.2, BACK = 1.22; // seconds, and how much further away the camera starts
  const HITCH = 0.5; // seconds: the most that one frame can move it on
  let opening = 1;
  function settle() {
    look.copy(lookW);
    cam.position.copy(want).sub(lookW).multiplyScalar(BACK).add(lookW);
  }
  function drawTrail(dt: number) {
    opening = guide!.prog.s > 0.05 ? 1 : Math.min(1, opening + dt / OPENING);
    U.drawn.value = opening * opening * (3 - 2 * opening);
    dirty = true;
  }

  const tmp = new T.Vector3(), want = new T.Vector3(), look = new T.Vector3(), lookW = new T.Vector3();
  let snap = true;
  function guideCam() {
    const { prog, cams, look: L = [0, 0.9, 0.3], scale: sc = 1 } = guide!;
    const s = prog.s, i = Math.floor(s), f = s - i, u = onCurve(prog.k), pt = curve.getPointAt(u, tmp);
    ball.position.copy(pt);
    U.pi.value = u;
    const a = cams[i], b = cams[Math.min(i + 1, cams.length - 1)];
    const A = (mix(a[0], b[0], f) * Math.PI) / 180, d = mix(a[1], b[1], f), h = mix(a[2], b[2], f), o = clamp(1 - s, 0, 1);
    lookW.set(mix(pt.x, L[0], o), mix(pt.y + 0.12 * sc, L[1], o), mix(pt.z, L[2], o));
    want.set(lookW.x + Math.sin(A) * d, lookW.y + h, lookW.z - Math.cos(A) * d);
    lookW.y += mix(a[3] ?? 0, b[3] ?? 0, f);
    want.y = Math.max(want.y, cur.Y(want.x, want.z) + 0.3 * sc);
  }

  function mkTags(list: Tag[]) {
    tags.forEach((t) => t.el.remove());
    tags = list.map((t) => {
      const el = document.createElement(t.href ? 'a' : t.onClick ? 'button' : 'div');
      el.className = 'tag';
      if (t.href) (el as HTMLAnchorElement).href = t.href;
      if (t.onClick) { (el as HTMLButtonElement).type = 'button'; el.onclick = t.onClick; }
      el.innerHTML = `${t.html ?? `<b>${t.label}</b>`}<i></i>`;
      host!.append(el);
      const p = t.km != null && curve ? curve.getPointAt(onCurve(t.km)).clone() : cur.ll(t.la!, t.lo!);
      return { el, p, i: t.i, show: t.show };
    });
  }

  function placeTags() {
    const w = host!.clientWidth, h = host!.clientHeight, s = guide?.prog.s ?? 0;
    const room = guide?.room?.(s), corner = room ? [room.right - 52, room.top + 60] : [w, 0]; // on phones the Scene button sits in this corner
    for (const t of tags) {
      tmp.copy(t.p).project(cam);
      const x = ((tmp.x + 1) / 2) * w, y = ((1 - tmp.y) / 2) * h;
      t.el.style.transform = `translate(${x - t.el.offsetWidth / 2}px,${y - t.el.offsetHeight}px)`;
      t.el.style.visibility = tmp.z > 1 || x < (room?.left ?? 0) + 30 || x > w - 30 || y < (room ? room.top + t.el.offsetHeight + 2 : 44) || (room && x + t.el.offsetWidth / 2 > corner[0] && y - t.el.offsetHeight < corner[1]) || (t.i != null && Math.abs(t.i + 1 - s) > 1.6) || (t.show && (s < t.show[0] || s > t.show[1])) ? 'hidden' : '';
      if (t.i != null) t.el.classList.toggle('on', Math.round(s) === t.i + 1);
    }
  }

  /** Shift the picture so that the walker stands in the part that cards and panels leave open. */
  function frameWalker(w: number, h: number) {
    const s = guide?.prog.s ?? 0, room = guide?.room?.(s);
    if (!room) { cam.setViewOffset(w, h, w > 900 ? -w * 0.15 : 0, w > 900 ? h * 0.06 : h * 0.1, w, h); return; }
    const x = -room.left / 2;
    let y = h / 2 - (room.top + room.bottom) / 2;
    // the camera looks above the walker at some stops: pull the picture up when the walker would go under a card
    cam.setViewOffset(w, h, x, y, w, h);
    cam.updateMatrixWorld();
    const at = ((1 - tmp.copy(ball.position).project(cam).y) / 2) * h;
    y += clamp(s, 0, 1) * (at - clamp(at, Math.min(room.top + 62, room.bottom - 24), room.bottom - 24));
    cam.setViewOffset(w, h, x, y, w, h);
  }

  function size() {
    if (!host) return;
    const w = host.clientWidth, h = host.clientHeight;
    if (!w) return;
    R.setSize(w, h, false);
    R.getDrawingBufferSize(U.res.value);
    cam.aspect = w / h;
    cam.fov = w < h ? 50 : 38;
    const wide = w > 900;
    if (mode === 'guide') frameWalker(w, h);
    else if (mode === 'home') cam.setViewOffset(w, h, wide ? -w * 0.16 : 0, wide ? -h * 0.2 : h * 0.035, w, h);
    else cam.setViewOffset(w, h, wide ? -w * 0.08 : 0, -h * 0.06, w, h);
    cam.updateProjectionMatrix();
    dirty = true;
  }
  new ResizeObserver(size).observe(document.body);

  let seen = true, ready = false, key = '', stirred = 0, waited = 0;
  const io = new IntersectionObserver((e) => { for (const x of e) if (x.target === host) seen = x.isIntersecting; });

  /** Mount a terrain model into a stage element. */
  async function show(m: Mode, k: string, el: HTMLElement, opt: { focus?: { la: number; lo: number }; tags?: Tag[]; guide?: GuideHooks; look?: { la: number; lo: number } } = {}) {
    const [g, water] = await Promise.all([img(k), lakesOf(k)]);
    ready = false;
    mode = m; key = k; host = el; guide = opt.guide ?? null;
    cur = build(k, g, small || m === 'home' ? 2 : 1, water);
    use(cur);
    S.add(cur.gr);
    air.group.visible = m === 'guide';
    host.prepend(cv);
    io.observe(host);
    snap = true;
    if (m === 'guide') addRoute();
    mkTags(opt.tags ?? []);
    if (m === 'home' && opt.look) { look.copy(cur.ll(opt.look.la, opt.look.lo)); look.y *= 0.6; }
    if (m === 'peak' && opt.focus) {
      const { OrbitControls } = await import('three/addons/controls/OrbitControls.js');
      ctl = new OrbitControls(cam, cv);
      ctl.enableZoom = false; ctl.enablePan = false; ctl.enableDamping = !calm.matches;
      ctl.maxPolarAngle = 1.42; ctl.minPolarAngle = 0.5;
      cv.style.touchAction = 'pan-y';
      const p = cur.ll(opt.focus.la, opt.focus.lo), d = k === 'miranjani' ? 9 : k === 'nanga' ? 12 : 7.6;
      ctl.target.set(p.x, p.y * 0.62, p.z);
      if (k === 'nanga') {
        // frame the summit with Fairy Meadows in front
        const f = cur.ll(35.38685, 74.58416), v = f.clone().sub(p).setY(0).normalize();
        ctl.target.set(mix(p.x, f.x, 0.45), mix(p.y, f.y, 0.6), mix(p.z, f.z, 0.45));
        cam.position.set(ctl.target.x + v.x * d * 0.8, ctl.target.y + d * 0.34, ctl.target.z + v.z * d * 0.8);
      } else {
        const a = TURN[k] ?? -0.445;
        cam.position.set(ctl.target.x + Math.sin(a) * d * 0.975, ctl.target.y + d * 0.17, ctl.target.z + Math.cos(a) * d * 0.975);
      }
      ctl.minDistance = d * 0.45; ctl.maxDistance = d * 1.5;
      ctl.update();
      ctl.addEventListener('change', () => (dirty = true));
    } else cv.style.touchAction = 'auto';
    light();
    size();
    ready = true;
  }

  function spin(c: string) {
    if (!ctl) return;
    const v = cam.position.clone().sub(ctl.target);
    if (c === 'l' || c === 'r') v.applyAxisAngle(new T.Vector3(0, 1, 0), c === 'l' ? -0.35 : 0.35);
    else v.multiplyScalar(c === 'i' ? 0.82 : 1.22).clampLength(ctl.minDistance, ctl.maxDistance);
    cam.position.copy(ctl.target).add(v);
    ctl.update();
    dirty = true;
  }

  /** Move the particles and the ripples. Snow keeps falling; crystals and dust fade away when nobody touches the page. */
  function drift(t: number, dt: number) {
    const snowing = settings.weather === 'snow', d = air.dust, on = !calm.matches && (snowing || t - stirred < DRIFT_MS), goal = on ? (snowing ? 0.9 : 0.4) : calm.matches && snowing ? 0.9 : 0;
    d.look.value.copy(look);
    air.size(U.res.value.y, snowing);
    waited += dt;
    if (!on && d.fade.value === goal) return;
    if (snowing && t - stirred >= DRIFT_MS && waited < SLOW_FRAME) return; // nobody is touching the page: half the frames will do
    d.fade.value = Math.abs(goal - d.fade.value) < 0.01 || calm.matches ? goal : d.fade.value + (goal - d.fade.value) * Math.min(1, waited * 3);
    if (!calm.matches) U.tm.value = d.tm.value += waited;
    waited = 0;
    dirty = true;
  }

  let last = 0;
  R.setAnimationLoop((t) => {
    const passed = (t - last) / 1000, dt = Math.min(0.05, passed);
    last = t;
    if (!cur || !ready || !seen || !host || !host.clientWidth) return;
    if (mode === 'home') {
      const a = (TURN[key] ?? -0.35) + (calm.matches ? 0 : Math.sin(t * 0.00007) * 0.22), w = host.clientWidth > 900, d = w ? 6.6 : 8.5;
      cam.position.set(look.x + Math.sin(a) * d, look.y + (w ? 1.15 : 1.7), look.z + Math.cos(a) * d);
      cam.lookAt(look);
      if (!calm.matches) dirty = true;
      if (dirty) { cam.updateMatrixWorld(); placeTags(); }
    }
    if (mode === 'guide') {
      guideCam();
      if (snap && !calm.matches && guide!.prog.s < 0.02) { opening = 0; snap = false; settle(); }
      const real = Math.min(HITCH, passed); // the opening keeps to the clock, so it is as short on a slow device
      if (opening < 1) drawTrail(real);
      const e = snap || calm.matches ? 1 : 1 - Math.exp(opening < 1 ? -real * 1.8 : -dt * 5);
      if (snap || cam.position.distanceTo(want) > 0.002 || look.distanceTo(lookW) > 0.002) dirty = true;
      cam.position.lerp(want, e); look.lerp(lookW, e); cam.lookAt(look);
      snap = false;
      if (dirty) frameWalker(host.clientWidth, host.clientHeight);
      if (dirty && tags.length) { cam.updateMatrixWorld(); placeTags(); }
      drift(t, dt);
    }
    if (mode === 'peak') { ctl?.update(); if (tags.length) { cam.updateMatrixWorld(); placeTags(); } }
    if (dirty) { dirty = false; mirror.draw(cur, cam); R.render(S, cam); }
  });
  cv.addEventListener('webglcontextlost', (e) => e.preventDefault());
  cv.addEventListener('webglcontextrestored', () => { if (cur) baker.renew(cur.baked, cur.cell); light(); });

  /** The water of a model. A mountain without its lake is better than no mountain, so a failed download only leaves it dry. */
  const lakesOf = (k: string) => waterOf(k).catch((e) => { console.warn('no lakes', k, e); return null; });

  /** Render a still of a peak's model into a card canvas, then restore the live scene. */
  async function thumb(c: HTMLCanvasElement) {
    const k = c.dataset.k!, [g, water] = await Promise.all([img(`card/${k}`), lakesOf(k)]);
    if (R.getContext().isContextLost()) throw new Error('no 3D right now'); // the card keeps its flat picture
    const pc = cur, pm = mode, ph = host, pp = cam.position.clone(), pq = cam.quaternion.clone(), pf = cam.fov;
    const t = build(k, g, 1, water), pa = air.group.visible;
    air.group.visible = false;
    if (pc) pc.gr.visible = false;
    S.add(t.gr);
    cur = t; mode = 'peak'; host = null;
    try { still(c, k, t); } finally {
      S.remove(t.gr);
      t.drop();
      cur = pc; mode = pm; host = ph; air.group.visible = pa;
      if (pc) pc.gr.visible = true;
      cam.position.copy(pp); cam.quaternion.copy(pq); cam.fov = pf;
      size();
      if (pc) { use(pc); light(); }
      dirty = true;
    }
  }

  /** Draw one model, seen from its best side, with its sky into a card. */
  function still(c: HTMLCanvasElement, k: string, t: any) {
    use(t);
    const sky = light();
    const W = (c.width = Math.round(c.clientWidth * Math.min(devicePixelRatio, 2)));
    const H = (c.height = Math.round(c.clientHeight * Math.min(devicePixelRatio, 2)));
    R.setSize(W, H, false);
    cam.aspect = W / H; cam.fov = W < H ? 46 : 34; cam.clearViewOffset(); cam.updateProjectionMatrix();
    const p = t.ll(BY[k].la, BY[k].lo), d = (W < H ? 6.6 : 5.4) + Math.max(0, p.y - 2.4) * 1.3, z = p.z > 1.6 ? -1 : 1; // look in from the side with more terrain
    if (TURN[k]) cam.position.set(p.x + Math.sin(TURN[k]) * d * 0.975, p.y * 0.55 + d * 0.2, p.z + Math.cos(TURN[k]) * d * 0.975);
    else cam.position.set(p.x - d * 0.42, p.y * 0.55 + d * 0.2, p.z + d * 0.88 * z);
    cam.lookAt(p.x, p.y * 0.52, p.z);
    cam.updateMatrixWorld();
    U.mirY.value = NO_MIRROR;
    R.render(S, cam);
    const x = c.getContext('2d')!, gr = x.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, sky[0]); gr.addColorStop(0.62, sky[1]);
    x.fillStyle = gr; x.fillRect(0, 0, W, H);
    x.drawImage(R.domElement, 0, 0, W, H);
  }

  return { show, light, spin, thumb, poke: wake, reframe: size };
}

export type Engine = ReturnType<typeof createEngine>;
