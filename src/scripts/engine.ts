// Shared 3D terrain engine. One WebGL renderer per page, drawn on demand.
// Terrain models are 16-bit heights packed in lossless WebP: height (m) = (R*256 + G) / 4.
// The mesh carries the shape. Slope, shading and cast shadow come from textures at the full
// resolution of the elevation data, and the shader adds rock, scree, snow and forest on top.
import * as T from 'three';
import type { Peak, TerrainMeta } from '../lib/peaks';
import { terrain } from './stage';
import { lightAt } from '../lib/daylight';

export type Mode = 'home' | 'peak' | 'guide';
export interface Tag { label: string; la?: number; lo?: number; href?: string; html?: string; i?: number; onClick?: () => void; km?: number; show?: [number, number] }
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
}
export interface Settings { season: string; weather: string; tod: number }

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
// K2 is seen from the north-west: its south face has holes in the source elevation data.
const TURN: Record<string, number> = { k2: -2.5 };
const LOW = ['makra', 'miranjani', 'mushkpuri', 'ganga-choti', 'pir-chinasi', 'musa-ka-musalla', 'tilla-jogian'];

const VERT = `uniform vec4 uvT;varying vec3 vp;varying vec2 vt;varying float vd;
void main(){vp=position;vt=(position.xz+uvT.xy)*uvT.zw;vec4 m=modelViewMatrix*vec4(position,1.);vd=length(m.xyz);gl_Position=projectionMatrix*m;}`;
const FRAG = `precision mediump sampler3D;uniform sampler3D noi;uniform sampler2D surf,shd;uniform vec3 sun,sunC,sky,fogC;uniform vec2 hs;uniform float fog,snow,green,aut,kpu;varying vec3 vp;varying vec2 vt;varying float vd;
// noise value and gradient, from a precomputed tile
vec4 N(vec3 x){vec4 t=texture(noi,x/16.);return vec4(t.x,(t.yzw-.5)*4.);}
void main(){
vec4 S=texture2D(surf,vt,-.8);vec3 n;n.xz=S.xy*2.-1.;n.y=sqrt(max(.02,1.-dot(n.xz,n.xz)));n=normalize(n);
float cv=S.a*2.-1.,st=1.-n.y,hm=vp.y*hs.x+hs.y;vec3 P=vp*kpu;
// fine relief, in km; each octave fades out before it gets smaller than a pixel
float px=length(fwidth(P)),v=0.,rv=0.,am=.34,fr=15.;vec3 g=vec3(0.),rg=vec3(0.),q=P*vec3(1.,.5,1.);q+=(N(P*4.).yzw)*.012;
mat3 M=mat3(.36,.48,-.8,-.8,.6,0.,.48,.64,.6),A=M; // turned at every octave, so no grid shows
for(int i=0;i<OCT;i++){float w=clamp(1.7-px*fr*1.15,0.,1.)*am;vec4 t=N(A*q*fr+float(i)*19.);t.yzw=t.yzw*A;A=M*A;float e=t.x-.5;v+=w*e;g+=w*t.yzw;rv+=w*(.5-2.*abs(e));rg-=w*2.*sign(e)*t.yzw;am*=.85;fr*=2.15;}
float big=N(P*.9+5.).x,mid=N(P*2.6+11.).x,hh=hm+(mid-.5)*300.+v*260.;
// ground cover
float fn=.5+v*1.7;float cliff=smoothstep(fn-.3,fn+.3,mix(-.35,1.35,smoothstep(.1,.34,st+cv*.05))),north=-n.z;
vec3 rock=mix(vec3(.235,.21,.19),vec3(.2,.198,.2),smoothstep(.3,.7,big));rock=mix(rock,vec3(.31,.265,.22),smoothstep(.55,.85,mid)*.5);
rock=mix(rock,vec3(.29,.225,.145),smoothstep(3900.,2700.,hm)*.75);rock*=.8+.75*rv+.08*sin(hm*.05+big*9.+mid*6.);
vec3 scree=vec3(.37,.33,.285)*(.95+.7*v),dry=vec3(.46,.36,.245)*(.95+.7*v);
float tl=smoothstep(3300.,2950.,hh-north*180.+cv*120.),can=smoothstep(-.06,.1,v);
vec3 forest=mix(vec3(.045,.095,.05),mix(vec3(.12,.2,.09),vec3(.42,.27,.08),aut),can),mead=mix(vec3(.2,.26,.085),vec3(.42,.31,.12),aut)*(.95+.7*v);
float wood=tl*smoothstep(.34,.6,mid+north*.22-cv*.15+(3000.-hm)*.00022);
vec3 low=mix(mead,forest,wood);low=mix(low,scree,smoothstep(3600.,4250.,hh));
vec3 c=mix(mix(dry,scree,smoothstep(2800.,4200.,hh)),low,green);
c=mix(c,rock,cliff*(1.-.55*wood*green));
float s=smoothstep(snow-500.,snow+500.,hm+(mid-.5)*300.+north*260.-cv*240.);
s*=1.-smoothstep(.17,.47,st+(N(P*vec3(5.,1.6,5.)+31.).x-.5)*.3+cv*.06-smoothstep(snow-200.,snow+1900.,hm)*.09);s=smoothstep(fn-.2,fn+.2,mix(-.3,1.3,s));
c=mix(c,vec3(.8,.84,.89)*(1.+.16*v),s);
float bump=mix(mix(.22,.5,cliff),.42,wood*green)*(1.-.75*s);g=mix(g,rg*.85,cliff*(1.-s)*(1.-wood*green));n=normalize(n-bump*(g-dot(g,n)*n));
// light: sun with cast shadow, open sky, and light bounced off the slopes around
float sh=texture2D(shd,vt).r,d=max(dot(n,sun),0.)*sh,ao=S.b*1.3;
vec3 L=sunC*d*1.75+sky*(.26+.34*n.y)*mix(ao,ao*ao,.5)+sunC*sky*.14*ao*(1.-.5*n.y);
vec3 o=c*L;o*=.82;o=o*(2.51*o+.03)/(o*(2.43*o+.59)+.14);o=pow(clamp(o,0.,1.),vec3(1./2.));
o=mix(o,fogC,1.-exp(-pow(vd*fog,1.6)));
vec2 ed=min(vt,1.-vt);float al=smoothstep(.001,.05,min(ed.x,ed.y)+(mid-.5)*.02);gl_FragColor=vec4(o*al,al);}`;

/** Stars for a clear night, as CSS background layers over the top of the sky. */
function starry(strength: number) {
  return Array.from({ length: 26 }, (_, i) => {
    const x = (i * 61.8) % 100, y = (i * 37.3 + 6) % 92, r = i % 5 ? 1 : 1.6;
    return `radial-gradient(circle at ${x.toFixed(1)}% ${y.toFixed(1)}%,rgba(255,255,255,${((i % 3 ? 0.55 : 0.9) * strength).toFixed(2)}) ${r}px,transparent ${r + 0.6}px) 0 0/520px 42% repeat-x,`;
  }).join('');
}

/** Tileable value noise with its gradient: 16 cells a side, 4 points a cell. */
function noiseTile() {
  const C = 16, Q = 4, n = C * Q, v = new Float32Array(C * C * C), d = new Uint8Array(n * n * n * 4);
  let r = 12345;
  for (let i = 0; i < v.length; i++) { r = (Math.imul(r, 1103515245) + 12345) & 0x7fffffff; v[i] = r / 0x7fffffff; }
  const at = (x: number, y: number, z: number) => v[(z % C) * C * C + (y % C) * C + (x % C)];
  const f = [...Array(Q)].map((_, i) => i / Q), u = f.map((w) => w * w * w * (w * (w * 6 - 15) + 10)), g = f.map((w) => 30 * w * w * (w * (w - 2) + 1));
  const by = (x: number) => clamp(Math.round(x * 255), 0, 255);
  for (let z = 0, o = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++, o += 4) {
    const X = x >> 2, Y = y >> 2, Z = z >> 2, a = x & 3, b = y & 3, c = z & 3;
    const p = at(X, Y, Z), k1 = at(X + 1, Y, Z) - p, k2 = at(X, Y + 1, Z) - p, k3 = at(X, Y, Z + 1) - p;
    const k4 = at(X + 1, Y + 1, Z) - p - k1 - k2, k5 = at(X, Y + 1, Z + 1) - p - k2 - k3, k6 = at(X + 1, Y, Z + 1) - p - k1 - k3;
    const k7 = at(X + 1, Y + 1, Z + 1) - p - k1 - k2 - k3 - k4 - k5 - k6;
    d[o] = by(p + k1 * u[a] + k2 * u[b] + k3 * u[c] + k4 * u[a] * u[b] + k5 * u[b] * u[c] + k6 * u[c] * u[a] + k7 * u[a] * u[b] * u[c]);
    d[o + 1] = by(0.5 + (g[a] * (k1 + k4 * u[b] + k6 * u[c] + k7 * u[b] * u[c])) / 4);
    d[o + 2] = by(0.5 + (g[b] * (k2 + k5 * u[c] + k4 * u[a] + k7 * u[c] * u[a])) / 4);
    d[o + 3] = by(0.5 + (g[c] * (k3 + k6 * u[a] + k5 * u[b] + k7 * u[a] * u[b])) / 4);
  }
  const t = new T.Data3DTexture(d as any, n, n, n);
  t.format = T.RGBAFormat; t.minFilter = t.magFilter = T.LinearFilter; t.wrapS = t.wrapT = t.wrapR = T.RepeatWrapping; t.needsUpdate = true;
  return t;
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
    noi: { value: noiseTile() }, surf: { value: null as T.Texture | null }, shd: { value: null as T.Texture | null }, uvT: { value: new T.Vector4() }, hs: { value: new T.Vector2() }, kpu: { value: 2 },
    sun: { value: new T.Vector3() }, sunC: { value: new T.Color() }, sky: { value: new T.Color() }, fogC: { value: new T.Color() },
    fog: { value: 0.02 }, snow: { value: 4500 }, green: { value: 1 }, aut: { value: 0 }, pi: { value: 0 },
  };
  const terr = new T.ShaderMaterial({ uniforms: U, vertexShader: VERT, fragmentShader: FRAG, defines: { OCT: small ? 3 : 4 } });

  let cur: any = null, ctl: any = null, host: HTMLElement | null = null, dirty = true, mode: Mode | '' = '';
  let snowP: any = null, tags: { el: HTMLElement; p: T.Vector3; i?: number; show?: [number, number] }[] = [];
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
  function build(k: string, g: Heights, step = 1) {
    const W = g.w, H = g.H, b = TERRAIN[k].b, n = W * H;
    const km = (b[2] - b[0]) * 111.32 * Math.cos(((b[1] + b[3]) / 2) * Math.PI / 180), s = 12 / km;
    const ys = s / 1000, dz = 12 * (((b[3] - b[1]) * 111.2) / km);
    let mn = 1e9, hi = 0;
    for (const v of g.h) { if (v < mn) mn = v; if (v > hi) hi = v; }
    const sx = 12 / (W - 1), sz = dz / (H - 1), at = (i: number, j: number) => g.h[clamp(i, 0, H - 1) * W + clamp(j, 0, W - 1)];

    // Slope, openness and curvature for every data point.
    const sum = new Float64Array((W + 1) * (H + 1));
    for (let i = 0; i < H; i++) for (let j = 0, r = 0; j < W; j++) { r += g.h[i * W + j] - mn; sum[(i + 1) * (W + 1) + j + 1] = sum[i * (W + 1) + j + 1] + r; }
    const mean = (i: number, j: number, r: number) => {
      const a = Math.max(0, i - r), c = Math.min(H, i + r + 1), d = Math.max(0, j - r), e = Math.min(W, j + r + 1);
      return (sum[c * (W + 1) + e] - sum[a * (W + 1) + e] - sum[c * (W + 1) + d] + sum[a * (W + 1) + d]) / ((c - a) * (e - d));
    };
    const cell = (km * 1000) / (W - 1), rad = [130, 420, 1300].map((m) => Math.max(2, Math.round(m / cell)));
    const px = new Uint8Array(n * 4);
    for (let i = 0; i < H; i++) for (let j = 0; j < W; j++) {
      const q = i * W + j, h = g.h[q] - mn;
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
    const tex = (d: Uint8Array, w: number, h: number, f: T.PixelFormat) => {
      const t = new T.DataTexture(d as any, w, h, f);
      t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.generateMipmaps = true; t.unpackAlignment = 1;
      t.anisotropy = Math.min(small ? 2 : 8, R.capabilities.getMaxAnisotropy()); t.needsUpdate = true;
      return t;
    };
    const surf = tex(px, W, H, T.RGBAFormat), ss = W > 400 ? 2 : 1, SW = Math.ceil(W / ss), SH = Math.ceil(H / ss);
    const shd = tex(new Uint8Array(SW * SH).fill(255), SW, SH, T.RedFormat);

    // Mesh
    const row = (m: number) => { const o: number[] = []; for (let i = 0; i < m - 1; i += step) o.push(i); o.push(m - 1); return o; };
    const I = row(H), J = row(W), mw = J.length, mh = I.length, pos = new Float32Array(mw * mh * 3);
    for (let i = 0, o = 0; i < mh; i++) for (let j = 0; j < mw; j++) { pos[o++] = -6 + J[j] * sx; pos[o++] = (g.h[I[i] * W + J[j]] - mn) * ys; pos[o++] = -dz / 2 + I[i] * sz; }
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
    gr.add(new T.Mesh(ge, terr));
    const Y = (x: number, z: number) => {
      const j = clamp((x + 6) / sx, 0, W - 1.001), i = clamp((z + dz / 2) / sz, 0, H - 1.001), a = i | 0, c = j | 0, f = i - a, e = j - c;
      return (mix(mix(at(a, c), at(a, c + 1), e), mix(at(a + 1, c), at(a + 1, c + 1), e), f) - mn) * ys;
    };
    const ll = (la: number, lo: number) => {
      const x = -6 + ((lo - b[0]) / (b[2] - b[0])) * 12, z = -dz / 2 + ((b[3] - la) / (b[3] - b[1])) * dz;
      return new T.Vector3(x, Y(x, z), z);
    };
    return { k, g, W, H, ys, sx, sz, dz, mn, hi, gr, Y, ll, km, surf, shd, ss, SW, SH };
  }

  /** Point the terrain material at a model. */
  function use(m: any) {
    U.surf.value = m.surf; U.shd.value = m.shd; U.kpu.value = m.km / 12;
    U.hs.value.set(1 / m.ys, m.mn);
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
    U.sky.value.copy(c('#6f87b0', '#a9c6da', '#7b8bb8', '#465b8c'));
    const top = c('#5d7fa6', '#5fa3c4', '#33456f', '#0a1530'), hor = c('#ffc496', '#dcebea', '#b98a93', '#263858');
    const wx = mode === 'guide' ? settings.weather : 'clear';
    if (wx !== 'clear') {
      const g = new T.Color(wx === 'haze' ? '#d9d6cc' : '#c3cdd3').lerp(new T.Color('#1d2942'), night);
      top.lerp(g, 0.75); hor.lerp(g, 0.85);
      U.sunC.value.multiplyScalar(wx === 'haze' ? 0.75 : 0.4);
    }
    U.fogC.value.setStyle('#' + hor.getHexString(), T.LinearSRGBColorSpace); // already a display colour: the shader mixes haze last
    U.fog.value = mode === 'home' ? 0.03 : wx === 'clear' ? 0.028 : wx === 'haze' ? 0.11 : 0.16;
    if (host) host.style.background = `${night > 0.5 && wx === 'clear' ? starry((night - 0.5) * 2) : ''}linear-gradient(#${top.getHexString()},#${hor.getHexString()} 62%)`;
    const sea = mode === 'guide' ? settings.season : 'summer', k = cur?.k as string | undefined;
    U.aut.value = sea === 'autumn' ? 1 : sea === 'winter' ? 0.6 : 0;
    U.snow.value = sea === 'winter' ? 2350 : k && isLow(k) ? 4600 : 5050;
    U.green.value = k ? greenOf(k) : 1;
    if (snowP) snowP.visible = wx === 'snow';
    shade();
    dirty = true;
    return ['#' + top.getHexString(), '#' + hor.getHexString()];
  }

  // Cast shadows on the CPU along the sun direction (cheap and stable on phones).
  function shade() {
    if (!cur) return;
    const { g, W, H, ys, sx, shd, ss, SW, SH } = cur, out = shd.image.data as Uint8Array, s = U.sun.value, hl = Math.hypot(s.x, s.z);
    const dx = s.x / hl, dz = s.z / hl, tan = s.y / hl, top = (cur.hi - cur.mn) * ys, h = g.h as Float32Array;
    for (let p = 0; p < SH; p++) for (let r = 0; r < SW; r++) {
      const i = Math.min(H - 1, p * ss), j = Math.min(W - 1, r * ss), y = (h[i * W + j] - cur.mn) * ys;
      let l = 1, st = 1.5, d = st;
      for (let k = 0; k < 64; k++) {
        const a = (i + dz * d + 0.5) | 0, b = (j + dx * d + 0.5) | 0, D = d * sx;
        if (a < 0 || b < 0 || a >= H || b >= W || y + D * tan > top) break;
        const o = (h[a * W + b] - cur.mn) * ys - y - D * tan;
        if (o > 0) { l = Math.min(l, 1 - Math.min(1, o / (D * 0.06 + 0.005))); if (l <= 0) break; }
        st *= 1.06; d += st;
      }
      out[p * SW + r] = l * 255;
    }
    shd.needsUpdate = true;
  }

  function flake() {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const x = c.getContext('2d')!, g = x.createRadialGradient(16, 16, 2, 16, 16, 15);
    g.addColorStop(0, '#fff'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 32, 32);
    return new T.CanvasTexture(c);
  }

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
      uniforms: { p: U.pi, g: { value: guide!.guess ? onCurve(guide!.guess) : 2 }, n: { value: guide!.km / (0.03 * cur.km * sc) } },
      vertexShader: 'varying float u;void main(){u=uv.x;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position.z-=.0012*gl_Position.w;}',
      // past g the line is an estimate, drawn as dashes
      fragmentShader: 'varying float u;uniform float p,g,n;void main(){if(u>g&&fract((u-g)*n)>.55)discard;gl_FragColor=vec4(u<=p?vec3(1.,.42,.05):vec3(1.),1.);}',
    });
    line = new T.Mesh(new T.TubeGeometry(curve, Math.max(700, RT.length * 2), 0.013 * sc, 6), m);
    ball = new T.Mesh(new T.SphereGeometry(0.05 * sc, 20, 14), new T.MeshBasicMaterial({ color: '#ff7a1a', depthTest: false, transparent: true }));
    ball.renderOrder = 6;
    const ring = new T.Mesh(new T.SphereGeometry(0.066 * sc, 20, 14), new T.MeshBasicMaterial({ color: '#fff', depthTest: false, transparent: true }));
    ring.renderOrder = 5;
    ball.add(ring);
    line.visible = ball.visible = !guide!.air; // a flight must not look like a trail
    cur.gr.add(line, ball);
    const q = new Float32Array(1500 * 3);
    for (let i = 0; i < q.length; i++) q[i] = ((((Math.sin(i * 127.1) * 43758.5) % 1) + 1) % 1 - 0.5) * 6;
    const sg = new T.BufferGeometry();
    sg.setAttribute('position', new T.BufferAttribute(q, 3));
    snowP = new T.Points(sg, new T.PointsMaterial({ color: '#fff', size: 0.034, map: flake(), transparent: true, opacity: 0.9, depthWrite: false }));
    cur.gr.add(snowP);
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
    const panel = guide && w <= 900 ? 120 : 0; // on phones and tablets the height chart covers the top of a guide
    for (const t of tags) {
      tmp.copy(t.p).project(cam);
      const x = ((tmp.x + 1) / 2) * w, y = ((1 - tmp.y) / 2) * h;
      t.el.style.transform = `translate(${x - t.el.offsetWidth / 2}px,${y - t.el.offsetHeight}px)`;
      t.el.style.visibility = tmp.z > 1 || x < 30 || x > w - 30 || y < (panel ? panel + t.el.offsetHeight : 44) || (t.i != null && Math.abs(t.i + 1 - s) > 1.6) || (t.show && (s < t.show[0] || s > t.show[1])) ? 'hidden' : '';
      if (t.i != null) t.el.classList.toggle('on', Math.round(s) === t.i + 1);
    }
  }

  function size() {
    if (!host) return;
    const w = host.clientWidth, h = host.clientHeight;
    if (!w) return;
    R.setSize(w, h, false);
    cam.aspect = w / h;
    cam.fov = w < h ? 50 : 38;
    const wide = w > 900;
    if (mode === 'guide') cam.setViewOffset(w, h, wide ? -w * 0.15 : 0, wide ? h * 0.06 : h * 0.1, w, h);
    else if (mode === 'home') cam.setViewOffset(w, h, wide ? -w * 0.16 : 0, wide ? -h * 0.2 : h * 0.035, w, h);
    else cam.setViewOffset(w, h, wide ? -w * 0.08 : 0, -h * 0.06, w, h);
    cam.updateProjectionMatrix();
    dirty = true;
  }
  new ResizeObserver(size).observe(document.body);

  let seen = true, ready = false, key = '';
  const io = new IntersectionObserver((e) => { for (const x of e) if (x.target === host) seen = x.isIntersecting; });

  /** Mount a terrain model into a stage element. */
  async function show(m: Mode, k: string, el: HTMLElement, opt: { focus?: { la: number; lo: number }; tags?: Tag[]; guide?: GuideHooks; look?: { la: number; lo: number } } = {}) {
    const g = await img(k);
    ready = false;
    mode = m; key = k; host = el; guide = opt.guide ?? null;
    cur = build(k, g, small || m === 'home' ? 2 : 1);
    use(cur);
    S.add(cur.gr);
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

  let last = 0;
  R.setAnimationLoop((t) => {
    const dt = Math.min(0.05, (t - last) / 1000);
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
      const e = snap || calm.matches ? 1 : 1 - Math.exp(-dt * 5);
      if (snap || cam.position.distanceTo(want) > 0.002 || look.distanceTo(lookW) > 0.002) dirty = true;
      cam.position.lerp(want, e); look.lerp(lookW, e); cam.lookAt(look);
      snap = false;
      if (dirty && tags.length) { cam.updateMatrixWorld(); placeTags(); }
      if (snowP?.visible) {
        snowP.position.copy(look);
        if (!calm.matches) {
          const q = snowP.geometry.attributes.position;
          for (let i = 1; i < q.array.length; i += 3) { q.array[i] -= dt * 0.5; if (q.array[i] < -3) q.array[i] += 6; }
          q.needsUpdate = true;
        }
        dirty = true;
      }
    }
    if (mode === 'peak') { ctl?.update(); if (tags.length) { cam.updateMatrixWorld(); placeTags(); } }
    if (dirty) { dirty = false; R.render(S, cam); }
  });
  cv.addEventListener('webglcontextlost', (e) => e.preventDefault());
  cv.addEventListener('webglcontextrestored', () => (dirty = true));

  /** Render a still of a peak's model into a card canvas, then restore the live scene. */
  async function thumb(c: HTMLCanvasElement) {
    const k = c.dataset.k!, g = await img(`card/${k}`);
    const pc = cur, pm = mode, ph = host, pp = cam.position.clone(), pq = cam.quaternion.clone(), pf = cam.fov;
    const t = build(k, g);
    use(t);
    if (pc) pc.gr.visible = false;
    S.add(t.gr);
    cur = t; mode = 'peak'; host = null;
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
    R.render(S, cam);
    const x = c.getContext('2d')!, gr = x.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, sky[0]); gr.addColorStop(0.62, sky[1]);
    x.fillStyle = gr; x.fillRect(0, 0, W, H);
    x.drawImage(R.domElement, 0, 0, W, H);
    S.remove(t.gr);
    t.gr.traverse((o: any) => o.geometry?.dispose());
    t.surf.dispose(); t.shd.dispose();
    cur = pc; mode = pm; host = ph;
    if (pc) pc.gr.visible = true;
    cam.position.copy(pp); cam.quaternion.copy(pq); cam.fov = pf;
    size();
    if (pc) { use(pc); light(); }
    dirty = true;
  }

  return { show, light, spin, thumb, poke: () => (dirty = true) };
}

export type Engine = ReturnType<typeof createEngine>;
