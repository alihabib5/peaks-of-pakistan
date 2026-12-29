// What hangs above the ground in a guide: the visible sky with sun, moon, stars and thin cloud, and fine particles that
// catch the light: snow, ice crystals or dust. Particles scatter light forwards, so they shine when you look towards the sun.
import * as T from 'three';

const SKY_VERT = 'uniform mat4 pi,vw;varying vec3 dir;varying float scr;void main(){scr=position.y*.5+.5;vec4 p=pi*vec4(position.xy,1.,1.);dir=(vw*vec4(p.xyz/p.w,0.)).xyz;gl_Position=vec4(position.xy,1.,1.);}';
const SKY_FRAG = `precision mediump sampler3D;uniform sampler3D noi;uniform sampler2D cells;uniform vec3 top,fogC,sun,glow;uniform float night,cover,moon;varying vec3 dir;varying float scr;
void main(){vec3 d=normalize(dir);float up=max(d.y,0.),near=max(dot(d,sun),0.);
// bluer higher up; and always towards the top of the picture, for views that look down on a mountain
vec3 c=mix(fogC,top,max(1.-exp(-up*(8.+3.*night)),clamp((scr-.38)/.62,0.,1.)));
if(d.y>0.){vec2 q=d.xz/(d.y+.12);
vec4 star=textureLod(cells,vec2(atan(d.z,d.x)*2.38732,asin(min(d.y,1.))*2.38732),0.);float lum=max(star.a-.7,0.)/.3;c+=smoothstep(.93,1.,star.b)*step(.01,lum)*(.25+.75*lum*lum)*smoothstep(.4,1.,night)*max(1.-2.*cover,0.)*smoothstep(0.,.12,up);
float puff=textureLod(noi,vec3(q*1.1,3.)/16.,0.).x*.55+textureLod(noi,vec3(q*vec2(2.6,3.4),9.)/16.,0.).x*.3+textureLod(noi,vec3(q*7.,5.)/16.,0.).x*.15;
c=mix(c,mix(fogC,vec3(1.),.35*(1.-night))+glow*pow(near,3.)*.3,smoothstep(.52,.8,puff+cover*.2)*.5*smoothstep(.02,.14,up));}
c+=glow*(pow(near,6.)*.3+pow(near,90.)*.35);
c+=mix(vec3(1.,.96,.88),vec3(.92,.95,1.),moon)*smoothstep(.99965-.0002*moon,.9998,near)*(1.-cover)*step(0.,d.y);
float dither=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5;gl_FragColor=vec4(c+dither/255.,1.);}`;

const DUST_VERT = `uniform vec3 look,sun,sunC,shade,tint,wind;uniform float tm,box,size,fade,twinkle;varying vec4 col;
void main(){vec3 s=position,p=(fract(s+(wind*tm-look)/box)-.5)*box+look;p.xy+=vec2(sin(tm*.7+s.x*40.),cos(tm*.5+s.z*40.))*box*.004;
vec4 m=viewMatrix*vec4(p,1.);float far=-m.z;gl_Position=projectionMatrix*m;
gl_PointSize=clamp(size*(.5+s.y)*projectionMatrix[1][1]/max(far,.05),1.,18.);
float g=.65,k=dot(normalize(p-cameraPosition),sun),phase=(1.-g*g)/pow(1.+g*g-2.*g*k,1.5);
float edge=1.-smoothstep(.36,.5,max(abs(p.x-look.x),max(abs(p.y-look.y),abs(p.z-look.z)))/box);
float spark=mix(1.,pow(.5+.5*sin(tm*(2.+4.*s.x)+s.z*90.),6.)*2.,twinkle);
col=vec4(sqrt(tint*(shade+sunC*(.3+.3*phase))),fade*edge*spark*smoothstep(.3,1.3,far));}`;
const DUST_FRAG = 'varying vec4 col;void main(){float r=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(min(col.rgb,1.),col.a*(1.-smoothstep(.2,1.,r)));}';

const FLAKES = { small: 700, large: 1500 };

/** shared: uniforms of the ground shader that the air uses too (noi, cells, sun, sunC, fogC, glow). */
export function createAir(shared: Record<string, T.IUniform>, small: boolean) {
  const { noi, cells, sun, sunC, fogC, glow } = shared;
  const skyU = { noi, cells, sun, fogC, glow, top: { value: new T.Color() }, night: { value: 0 }, cover: { value: 0 }, moon: { value: 0 }, pi: { value: new T.Matrix4() }, vw: { value: new T.Matrix4() } };
  const full = new T.BufferGeometry();
  full.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const dome = new T.Mesh(full, new T.ShaderMaterial({ uniforms: skyU, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, depthWrite: false, depthTest: false }));
  dome.frustumCulled = false; dome.renderOrder = -10;
  dome.onBeforeRender = (_r, _s, c) => { skyU.pi.value.copy((c as T.PerspectiveCamera).projectionMatrixInverse); skyU.vw.value.copy(c.matrixWorld); };

  const n = small ? FLAKES.small : FLAKES.large, seeds = new Float32Array(n * 3);
  for (let i = 0; i < seeds.length; i++) seeds[i] = (((Math.sin(i * 127.1) * 43758.5) % 1) + 1) % 1;
  const cloud = new T.BufferGeometry();
  cloud.setAttribute('position', new T.BufferAttribute(seeds, 3));
  const dustU = {
    sun, sunC, look: { value: new T.Vector3() }, shade: { value: new T.Color() }, tint: { value: new T.Color() }, wind: { value: new T.Vector3() },
    tm: { value: 0 }, box: { value: 6 }, size: { value: 10 }, fade: { value: 0 }, twinkle: { value: 0 },
  };
  const dust = new T.Points(cloud, new T.ShaderMaterial({ uniforms: dustU, vertexShader: DUST_VERT, fragmentShader: DUST_FRAG, transparent: true, depthWrite: false, blending: T.AdditiveBlending }));
  dust.frustumCulled = false; dust.renderOrder = 4;
  const group = new T.Group();
  group.add(dome, dust);
  group.visible = false;

  return {
    group, sky: skyU, dust: dustU,
    /** Falling snow, or in clear weather a few crystals up high and dust down low. */
    fill(kind: 'snow' | 'crystals' | 'dust') {
      cloud.setDrawRange(0, kind === 'snow' ? n : Math.round(n / 4));
      dustU.wind.value.set(...(kind === 'snow' ? [0.12, -0.5, 0.05] : kind === 'crystals' ? [0.16, -0.03, 0.06] : [0.05, 0.015, 0.02]) as [number, number, number]);
      dustU.tint.value.set(kind === 'dust' ? '#ffe2ae' : '#ffffff');
      dustU.twinkle.value = kind === 'crystals' ? 1 : 0;
      (dust.material as T.ShaderMaterial).blending = kind === 'snow' ? T.NormalBlending : T.AdditiveBlending; // snow covers what is behind it, the rest only glints
      dustU.box.value = kind === 'snow' ? 6 : 4;
    },
    /** height: of the drawing in pixels. A flake is a set part of it at distance 1. */
    size(height: number, snow: boolean) { dustU.size.value = height * (snow ? 0.028 : 0.0055); },
  };
}
