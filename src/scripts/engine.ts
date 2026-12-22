// Shared 3D terrain engine. One WebGL renderer per page, drawn on demand.
// Terrain models are 16-bit heights packed in PNGs: height (m) = (R*256 + G) / 4.
import * as T from 'three';
import type { Peak, TerrainMeta } from '../lib/peaks';

export type Mode = 'home' | 'peak' | 'guide';
export interface Tag { label: string; la?: number; lo?: number; href?: string; html?: string; i?: number; onClick?: () => void; km?: number }
export interface GuideHooks {
  route: [number, number, number, number][];
  km: number;
  cams: [number, number, number][]; // one per stop, plus the overview first
  stops: { k: number }[];
  prog: { k: number; s: number };
}
export interface Settings { season: string; weather: string; tod: number }

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const LOW = ['makra', 'miranjani', 'mushkpuri', 'ganga-choti', 'pir-chinasi', 'musa-ka-musalla', 'tilla-jogian'];

const VERT = `attribute float h,sh,ao;varying float vh,vs,va,vd;varying vec3 vn,vp;
void main(){vh=h;vs=sh;va=ao;vn=normal;vp=position;vec4 m=modelViewMatrix*vec4(position,1.);vd=length(m.xyz);gl_Position=projectionMatrix*m;}`;
const FRAG = `uniform vec3 sun,sunC,sky,fogC;uniform float fog,snow,green,aut;varying float vh,vs,va,vd;varying vec3 vn,vp;
float H(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float N(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(H(i),H(i+vec2(1,0)),f.x),mix(H(i+vec2(0,1)),H(i+vec2(1,1)),f.x),f.y);}
float F(vec2 p){return N(p)*.5+N(p*2.1+3.)*.3+N(p*4.3+7.)*.2;}
void main(){vec3 n=normalize(vn);float a=F(vp.xz*5.),b=F(vp.xz*26.);
n=normalize(n+vec3(N(vp.xz*60.)-.5,0.,N(vp.xz*60.+9.)-.5)*.22);float hh=vh+(a-.5)*700.,st=1.-n.y;
vec3 forest=mix(vec3(.13,.25,.17),vec3(.33,.27,.13),aut),mead=mix(vec3(.42,.52,.22),vec3(.62,.47,.2),aut),dry=vec3(.56,.47,.36),rock=vec3(.38,.36,.35),scree=vec3(.55,.51,.46);
vec3 low=mix(forest,mead,smoothstep(2500.,3150.,hh+b*300.));low=mix(low,scree,smoothstep(3650.,4200.,hh));
vec3 bare=mix(dry,scree,smoothstep(2800.,4200.,hh));vec3 c=mix(bare,low,green);c*=.8+.4*b;
c=mix(c,rock*(.75+.5*b),smoothstep(.22,.48,st));
float s=smoothstep(snow-220.,snow+320.,hh)*(1.-smoothstep(.27,.5,st+(b-.5)*.22));c=mix(c,vec3(.93,.96,.98),s);
float d=max(dot(n,sun),0.)*vs;vec3 L=sunC*d*1.45+sky*(.42+.38*n.y)*va;vec3 o=c*L;
o=mix(o,fogC,1.-exp(-pow(vd*fog,1.6)));o=pow(clamp(o,0.,1.),vec3(1./1.9));gl_FragColor=vec4(o,1.);}`;

interface Heights { h: Float32Array; w: number; H: number }

export function createEngine(TERRAIN: Record<string, TerrainMeta>, BY: Record<string, Peak>, settings: Settings = { season: 'summer', weather: 'clear', tod: 8 }) {
  const cv = document.createElement('canvas');
  const R = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, powerPreference: 'high-performance' });
  cv.setAttribute('aria-hidden', 'true');
  R.setPixelRatio(Math.min(devicePixelRatio, innerWidth < 700 ? 1.5 : 2));
  const S = new T.Scene();
  const cam = new T.PerspectiveCamera(38, 1, 0.05, 80);
  const U = {
    sun: { value: new T.Vector3() }, sunC: { value: new T.Color() }, sky: { value: new T.Color() }, fogC: { value: new T.Color() },
    fog: { value: 0.02 }, snow: { value: 4500 }, green: { value: 1 }, aut: { value: 0 }, pi: { value: 0 },
  };
  const terr = new T.ShaderMaterial({ uniforms: U, vertexShader: VERT, fragmentShader: FRAG });
  const side = new T.MeshBasicMaterial({ color: 0x33484b, side: T.DoubleSide });

  let cur: any = null, ctl: any = null, host: HTMLElement | null = null, dirty = true, mode: Mode | '' = '';
  let snowP: any = null, tags: { el: HTMLElement; p: T.Vector3; i?: number }[] = [];
  let guide: GuideHooks | null = null, line: any = null, ball: any = null, curve: any = null;
  const cache: Record<string, Promise<Heights>> = {};

  function img(k: string): Promise<Heights> {
    return (cache[k] ??= (async () => {
      const blob = await (await fetch(`/terrain/${k}.png`)).blob();
      const i = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
      const c = document.createElement('canvas');
      c.width = i.width; c.height = i.height;
      const x = c.getContext('2d', { willReadFrequently: true })!;
      x.drawImage(i, 0, 0);
      const d = x.getImageData(0, 0, i.width, i.height).data, h = new Float32Array(i.width * i.height);
      for (let j = 0; j < h.length; j++) h[j] = (d[j * 4] * 256 + d[j * 4 + 1]) / 4;
      return { h, w: i.width, H: i.height };
    })());
  }

  function build(k: string, g: Heights) {
    const W = g.w, H = g.H, b = TERRAIN[k].b;
    const km = (b[2] - b[0]) * 111.32 * Math.cos(((b[1] + b[3]) / 2) * Math.PI / 180), s = 12 / km;
    const ex = k === 'north' ? 3 : 1, ys = (s * ex) / 1000, n = W * H, dz = 12 * (((b[3] - b[1]) * 111.2) / km);
    let mn = 1e9, hi = 0;
    for (const v of g.h) { mn = Math.min(mn, v); hi = Math.max(hi, v); }
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), ao = new Float32Array(n);
    const sx = 12 / (W - 1), sz = dz / (H - 1), at = (i: number, j: number) => g.h[clamp(i, 0, H - 1) * W + clamp(j, 0, W - 1)];
    const bl = new Float32Array(n);
    for (let i = 0; i < H; i++) for (let j = 0; j < W; j++) {
      let t = 0;
      for (const [a, c] of [[8, 0], [-8, 0], [0, 8], [0, -8], [5, 5], [-5, 5], [5, -5], [-5, -5]]) t += at(i + a, j + c);
      bl[i * W + j] = t / 8;
    }
    for (let i = 0; i < H; i++) for (let j = 0; j < W; j++) {
      const q = i * W + j, x = -6 + j * sx, z = -dz / 2 + i * sz;
      pos.set([x, (g.h[q] - mn) * ys, z], q * 3);
      const nx = (-(at(i, j + 1) - at(i, j - 1)) * ys) / (2 * sx), nz = (-(at(i + 1, j) - at(i - 1, j)) * ys) / (2 * sz), l = Math.hypot(nx, 1, nz);
      nor.set([nx / l, 1 / l, nz / l], q * 3);
      ao[q] = clamp(1 + ((g.h[q] - bl[q]) * ys) / (sx * 14), 0.45, 1.25);
    }
    const ix = new Uint32Array((W - 1) * (H - 1) * 6);
    let o = 0;
    for (let i = 0; i < H - 1; i++) for (let j = 0; j < W - 1; j++) { const a = i * W + j; ix.set([a, a + W, a + 1, a + 1, a + W, a + W + 1], o); o += 6; }
    const ge = new T.BufferGeometry();
    for (const [name, a, c] of [['position', pos, 3], ['normal', nor, 3], ['h', g.h, 1], ['ao', ao, 1], ['sh', new Float32Array(n).fill(1), 1]] as [string, Float32Array, number][])
      ge.setAttribute(name, new T.BufferAttribute(a, c));
    ge.setIndex(new T.BufferAttribute(ix, 1));
    const gr = new T.Group();
    gr.add(new T.Mesh(ge, terr));
    // skirt around the block
    const sp: number[] = [], base = -0.45, edge: number[] = [];
    for (let j = 0; j < W; j++) edge.push((H - 1) * W + j);
    for (let i = H - 1; i >= 0; i--) edge.push(i * W + W - 1);
    for (let j = W - 1; j >= 0; j--) edge.push(j);
    for (let i = 0; i < H; i++) edge.push(i * W);
    for (let e = 0; e < edge.length - 1; e++) {
      const a = edge[e] * 3, c = edge[e + 1] * 3, A = [pos[a], pos[a + 1], pos[a + 2]], C = [pos[c], pos[c + 1], pos[c + 2]];
      sp.push(...A, A[0], base, A[2], ...C, ...C, A[0], base, A[2], C[0], base, C[2]);
    }
    const sg = new T.BufferGeometry();
    sg.setAttribute('position', new T.Float32BufferAttribute(sp, 3));
    if (k !== 'north') gr.add(new T.Mesh(sg, side));
    const Y = (x: number, z: number) => {
      const j = clamp((x + 6) / sx, 0, W - 1.001), i = clamp((z + dz / 2) / sz, 0, H - 1.001), a = i | 0, c = j | 0, f = i - a, e = j - c;
      return (mix(mix(at(a, c), at(a, c + 1), e), mix(at(a + 1, c), at(a + 1, c + 1), e), f) - mn) * ys;
    };
    const ll = (la: number, lo: number) => {
      const x = -6 + ((lo - b[0]) / (b[2] - b[0])) * 12, z = -dz / 2 + ((b[3] - la) / (b[3] - b[1])) * dz;
      return new T.Vector3(x, Y(x, z), z);
    };
    return { k, g, W, H, ys, sx, sz, dz, mn, hi, gr, ge, Y, ll };
  }

  const isLow = (k: string) => LOW.includes(k) || (BY[k]?.e ?? 9e9) < 4300;

  function light(): [string, string] {
    const td = mode === 'guide' ? settings.tod : 16.9, a = ((td - 6) / 12) * Math.PI, up = Math.max(0.07, Math.sin(a) * 0.95);
    U.sun.value.set(Math.cos(a), up, Math.max(0.15, Math.sin(a) * 0.6)).normalize();
    const w = clamp((up - 0.07) / 0.55, 0, 1), c = (x: string, y: string) => new T.Color(x).lerp(new T.Color(y), w);
    U.sunC.value.copy(c('#ff9a55', '#fff3df'));
    U.sky.value.copy(c('#6f87b0', '#a9c6da'));
    const top = c('#5d7fa6', '#5fa3c4'), hor = c('#ffc496', '#dcebea');
    const wx = mode === 'guide' ? settings.weather : 'clear';
    if (wx !== 'clear') {
      const g = new T.Color(wx === 'haze' ? '#d9d6cc' : '#c3cdd3');
      top.lerp(g, 0.75); hor.lerp(g, 0.85);
      U.sunC.value.multiplyScalar(wx === 'haze' ? 0.75 : 0.4);
    }
    const lin = (x: T.Color) => x.getHexString().match(/../g)!.map((q) => Math.pow(parseInt(q, 16) / 255, 1.9));
    const f = lin(hor);
    U.fogC.value.setRGB(f[0], f[1], f[2], T.LinearSRGBColorSpace);
    U.fog.value = mode === 'home' ? 0.03 : wx === 'clear' ? 0.028 : wx === 'haze' ? 0.11 : 0.16;
    if (host) host.style.background = `linear-gradient(#${top.getHexString()},#${hor.getHexString()} 62%)`;
    const sea = mode === 'guide' ? settings.season : 'summer', k = cur?.k as string | undefined;
    U.aut.value = sea === 'autumn' ? 1 : sea === 'winter' ? 0.6 : 0;
    U.snow.value = sea === 'winter' ? 2350 : k === 'north' ? 4700 : k && isLow(k) ? 4600 : 5050;
    U.green.value = !k ? 1 : k === 'north' ? 0.45 : isLow(k) ? (BY[k]?.g === 'South and west' ? 0.35 : 1) : k.startsWith('nanga') ? 0.6 : 0.3;
    if (snowP) snowP.visible = wx === 'snow';
    shade();
    dirty = true;
    return ['#' + top.getHexString(), '#' + hor.getHexString()];
  }

  // Cast shadows on the CPU along the sun direction (cheap and stable on phones).
  function shade() {
    if (!cur) return;
    const { g, W, H, ys, sx, ge } = cur, A = ge.attributes.sh, s = U.sun.value, hl = Math.hypot(s.x, s.z);
    const dx = s.x / hl, dz = s.z / hl, tan = s.y / hl, mh = (cur.hi - cur.mn) * ys;
    for (let i = 0; i < H; i++) for (let j = 0; j < W; j++) {
      const y = g.h[i * W + j] * ys;
      let l = 1, st = 1.5, d = st;
      for (let k = 0; k < 44; k++) {
        const a = Math.round(i + dz * d), b = Math.round(j + dx * d);
        if (a < 0 || b < 0 || a >= H || b >= W) break;
        const D = d * sx, o = g.h[a * W + b] * ys - y - D * tan;
        if (o > 0) { l = Math.min(l, 1 - clamp(o / (D * 0.05 + 0.004), 0, 1)); if (l <= 0) break; }
        if (D * tan > mh) break;
        st *= 1.07; d += st;
      }
      A.array[i * W + j] = l;
    }
    A.needsUpdate = true;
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
    const RT = guide!.route;
    const pts = RT.filter((_, i) => i % 2 === 0 || i === RT.length - 1).map((r) => {
      const x = -6 + r[1] * cur.sx, z = -cur.dz / 2 + r[0] * cur.sz;
      return new T.Vector3(x, cur.Y(x, z) + 0.018, z);
    });
    curve = new T.CatmullRomCurve3(pts, false, 'centripetal');
    const m = new T.ShaderMaterial({
      uniforms: { p: U.pi },
      vertexShader: 'varying float u;void main(){u=uv.x;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);gl_Position.z-=.0012*gl_Position.w;}',
      fragmentShader: 'varying float u;uniform float p;void main(){gl_FragColor=vec4(u<=p?vec3(1.,.42,.05):vec3(1.),1.);}',
    });
    line = new T.Mesh(new T.TubeGeometry(curve, 700, 0.013, 6), m);
    ball = new T.Mesh(new T.SphereGeometry(0.05, 20, 14), new T.MeshBasicMaterial({ color: '#ff7a1a', depthTest: false, transparent: true }));
    ball.renderOrder = 6;
    const ring = new T.Mesh(new T.SphereGeometry(0.066, 20, 14), new T.MeshBasicMaterial({ color: '#fff', depthTest: false, transparent: true }));
    ring.renderOrder = 5;
    ball.add(ring);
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
    const { prog, km, cams } = guide!;
    const s = prog.s, i = Math.floor(s), f = s - i, pt = curve.getPointAt(clamp(prog.k / km, 0, 1), tmp);
    ball.position.copy(pt);
    U.pi.value = clamp(prog.k / km, 0, 1);
    const a = cams[i], b = cams[Math.min(i + 1, cams.length - 1)];
    const A = (mix(a[0], b[0], f) * Math.PI) / 180, d = mix(a[1], b[1], f), h = mix(a[2], b[2], f), o = clamp(1 - s, 0, 1);
    lookW.set(mix(pt.x, 0, o), mix(pt.y + 0.12, 0.9, o), mix(pt.z, 0.3, o));
    want.set(lookW.x + Math.sin(A) * d, lookW.y + h, lookW.z - Math.cos(A) * d);
    want.y = Math.max(want.y, cur.Y(want.x, want.z) + 0.3);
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
      const p = t.km != null && curve ? curve.getPointAt(clamp(t.km / guide!.km, 0, 1)).clone() : cur.ll(t.la!, t.lo!);
      return { el, p, i: t.i };
    });
  }

  function placeTags() {
    const w = host!.clientWidth, h = host!.clientHeight, s = guide?.prog.s ?? 0;
    for (const t of tags) {
      tmp.copy(t.p).project(cam);
      const x = ((tmp.x + 1) / 2) * w, y = ((1 - tmp.y) / 2) * h;
      t.el.style.transform = `translate(${x - t.el.offsetWidth / 2}px,${y - t.el.offsetHeight}px)`;
      t.el.style.visibility = tmp.z > 1 || x < 30 || x > w - 30 || y < 60 || (t.i != null && Math.abs(t.i + 1 - s) > 1.6) ? 'hidden' : '';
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
    else if (mode === 'home') cam.setViewOffset(w, h, wide ? -w * 0.16 : 0, wide ? -h * 0.2 : -h * 0.24, w, h);
    else cam.setViewOffset(w, h, wide ? -w * 0.08 : 0, -h * 0.06, w, h);
    cam.updateProjectionMatrix();
    dirty = true;
  }
  new ResizeObserver(size).observe(document.body);

  let seen = true;
  const io = new IntersectionObserver((e) => { for (const x of e) if (x.target === host) seen = x.isIntersecting; });

  /** Mount a terrain model into a stage element. */
  async function show(m: Mode, k: string, el: HTMLElement, opt: { focus?: { la: number; lo: number }; tags?: Tag[]; guide?: GuideHooks; look?: { la: number; lo: number } } = {}) {
    const l = document.createElement('div');
    l.className = 'load'; l.textContent = 'Loading terrain';
    el.append(l);
    const g = await img(k);
    mode = m; host = el; guide = opt.guide ?? null;
    cur = build(k, g);
    S.add(cur.gr);
    host.prepend(cv);
    l.remove();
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
      const p = cur.ll(opt.focus.la, opt.focus.lo), reg = k === 'north', d = reg ? 3.2 : k === 'miranjani' ? 9 : k === 'nanga' ? 12 : 7.6;
      ctl.target.set(p.x, p.y * (reg ? 0.9 : 0.62), p.z);
      if (k === 'nanga') {
        // frame the summit with Fairy Meadows in front
        const f = cur.ll(35.38685, 74.58416), v = f.clone().sub(p).setY(0).normalize();
        ctl.target.set(mix(p.x, f.x, 0.45), mix(p.y, f.y, 0.6), mix(p.z, f.z, 0.45));
        cam.position.set(ctl.target.x + v.x * d * 0.8, ctl.target.y + d * 0.34, ctl.target.z + v.z * d * 0.8);
      } else cam.position.set(ctl.target.x - d * 0.42, ctl.target.y + d * (reg ? 0.36 : 0.17), ctl.target.z + d * 0.88);
      ctl.minDistance = d * 0.45; ctl.maxDistance = d * 1.5;
      ctl.update();
      ctl.addEventListener('change', () => (dirty = true));
      if (reg) {
        const pin = new T.Mesh(new T.ConeGeometry(0.05, 0.22, 12), new T.MeshBasicMaterial({ color: '#ff7a1a' }));
        pin.rotation.x = Math.PI;
        pin.position.copy(p).y += 0.14;
        cur.gr.add(pin);
      }
    } else cv.style.touchAction = 'auto';
    light();
    size();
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
    if (!cur || !seen || !host || !host.clientWidth) return;
    if (mode === 'home') {
      const a = calm.matches ? -0.35 : -0.35 + Math.sin(t * 0.00007) * 0.22, w = host.clientWidth > 900, d = w ? 6.6 : 8.5;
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
    const k = c.dataset.k!, g = await img(k);
    const pc = cur, pm = mode, ph = host, pp = cam.position.clone(), pq = cam.quaternion.clone(), pf = cam.fov;
    const t = build(k, g);
    if (pc) pc.gr.visible = false;
    S.add(t.gr);
    cur = t; mode = 'peak'; host = null;
    const sky = light();
    const W = (c.width = Math.round(c.clientWidth * Math.min(devicePixelRatio, 2)));
    const H = (c.height = Math.round(c.clientHeight * Math.min(devicePixelRatio, 2)));
    R.setSize(W, H, false);
    cam.aspect = W / H; cam.fov = W < H ? 46 : 34; cam.clearViewOffset(); cam.updateProjectionMatrix();
    const p = t.ll(BY[k].la, BY[k].lo), d = W < H ? 6.4 : 5.2;
    cam.position.set(p.x - d * 0.42, p.y * 0.5 + d * 0.2, p.z + d * 0.88);
    cam.lookAt(p.x, p.y * 0.42, p.z);
    cam.updateMatrixWorld();
    R.render(S, cam);
    const x = c.getContext('2d')!, gr = x.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, sky[0]); gr.addColorStop(0.62, sky[1]);
    x.fillStyle = gr; x.fillRect(0, 0, W, H);
    x.drawImage(R.domElement, 0, 0, W, H);
    S.remove(t.gr);
    t.gr.traverse((o: any) => o.geometry?.dispose());
    cur = pc; mode = pm; host = ph;
    if (pc) pc.gr.visible = true;
    cam.position.copy(pp); cam.quaternion.copy(pq); cam.fov = pf;
    size();
    if (pc) light();
    dirty = true;
  }

  return { show, light, spin, thumb, poke: () => (dirty = true) };
}

export type Engine = ReturnType<typeof createEngine>;

/** WebGL available? */
export function canWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

export function noWebGL(stage: Element) {
  stage.insertAdjacentHTML('beforeend', '<div class="load">3D is not available on this device. The written guide still works.</div>');
}
