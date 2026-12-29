// Light worked out once on the graphics card and kept as pictures: how much sky every point of a model sees, and the
// soft shadow the mountains cast at one hour. Both march over the heights, so ridges shade the valleys behind them.
import * as T from 'three';

const QUAD = 'void main(){gl_Position=vec4(position.xy,0.,1.);}';
const HEIGHTS = `precision highp float;precision highp sampler2D;uniform sampler2D hgt;uniform float cell;
float H(ivec2 p){return texelFetch(hgt,clamp(p,ivec2(0),textureSize(hgt,0)-1),0).r;}`;

// Red and green: which way the open sky lies (east, south). Blue: how much of the sky is open.
const OPEN = `${HEIGHTS}
void main(){vec2 at=floor(gl_FragCoord.xy);float h=H(ivec2(at)),open=0.;vec2 way=vec2(0.);
for(int a=0;a<DIRS;a++){float t=6.28318*(float(a)+.5)/float(DIRS),up=0.,d=1.5;vec2 o=vec2(cos(t),sin(t));
for(int i=0;i<12;i++){up=max(up,(H(ivec2(at+o*d+.5))-h)/(d*cell));d*=1.45;}
float s=up/sqrt(1.+up*up);open+=1.-s*s;way+=o*(1.-s);}
gl_FragColor=vec4(way/float(DIRS)*.5+.5,open/float(DIRS),1.);}`;

// Red: sunlight. The edge of the shadow gets wider the further away the ridge is that casts it.
const SHADOW = `${HEIGHTS}
uniform vec3 sun;uniform float top;
float B(vec2 p){vec2 f=fract(p);ivec2 i=ivec2(floor(p));return mix(mix(H(i),H(i+ivec2(1,0)),f.x),mix(H(i+ivec2(0,1)),H(i+1),f.x),f.y);}
void main(){vec2 at=floor(gl_FragCoord.xy),size=vec2(textureSize(hgt,0)),o=normalize(sun.xz);float tilt=sun.y/length(sun.xz),h=H(ivec2(at)),gap=1.,d=1.4,st=.9;
for(int i=0;i<STEPS;i++){vec2 p=at+o*d;float y=h+d*cell*tilt;if(y>top||p.x<0.||p.y<0.||p.x>size.x-1.||p.y>size.y-1.)break;
gap=min(gap,(y-B(p))/(d*cell));if(gap<-.03)break;st*=1.05;d+=st;}
gl_FragColor=vec4(vec3(smoothstep(-.025,.04,gap)),1.);}`;

export interface Bake { hgt: T.DataTexture; open: T.WebGLRenderTarget; shadow: T.WebGLRenderTarget }

export function createBaker(R: T.WebGLRenderer, small: boolean) {
  const cam = new T.Camera(), scene = new T.Scene(), quad = new T.BufferGeometry();
  quad.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const U = { hgt: { value: null as T.Texture | null }, cell: { value: 30 }, sun: { value: new T.Vector3(0, 1, 0) }, top: { value: 9000 } };
  const pass = (fragmentShader: string, defines: Record<string, number>) => new T.ShaderMaterial({ uniforms: U, vertexShader: QUAD, fragmentShader, defines, depthTest: false, depthWrite: false });
  const open = pass(OPEN, { DIRS: small ? 8 : 14 }), shadow = pass(SHADOW, { STEPS: small ? 60 : 84 });
  const mesh = new T.Mesh(quad, open);
  mesh.frustumCulled = false;
  scene.add(mesh);

  function draw(m: T.ShaderMaterial, to: T.WebGLRenderTarget) {
    const before = R.getRenderTarget();
    mesh.material = m;
    R.setRenderTarget(to);
    R.render(scene, cam);
    R.setRenderTarget(before);
  }
  const target = (w: number, h: number) => {
    const t = new T.WebGLRenderTarget(w, h, { depthBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter });
    t.texture.anisotropy = small ? 2 : 4;
    return t;
  };
  const from = (b: Bake, cell: number) => { U.hgt.value = b.hgt; U.cell.value = cell; };

  return {
    /** Prepare a model: its heights, row by row from the north, and its open sky. */
    make(h: Float32Array, w: number, rows: number, cell: number): Bake {
      const hgt = new T.DataTexture(h as any, w, rows, T.RedFormat, T.FloatType);
      hgt.needsUpdate = true;
      const b = { hgt, open: target(w, rows), shadow: target(w, rows) };
      from(b, cell);
      draw(open, b.open);
      return b;
    },
    /** Cast the shadows for one direction of the sun. */
    cast(b: Bake, cell: number, sun: T.Vector3, top: number) {
      from(b, cell);
      U.sun.value.copy(sun); U.top.value = top;
      draw(shadow, b.shadow);
    },
    /** Draw everything again after the graphics card lost its memory. */
    renew(b: Bake, cell: number) { from(b, cell); draw(open, b.open); },
    dispose(b: Bake) { b.hgt.dispose(); b.open.dispose(); b.shadow.dispose(); },
  };
}
