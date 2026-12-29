// The shader that paints the ground, and the pattern textures it reads. Everything is computed; nothing is a photo.
import * as T from 'three';
import { NOISE_SIZE, noisePixels, CELL_SIZE, cellPixels } from '../lib/noise';
import { SKY_W, SKY_H, SKY_LAYERS, skyPixels, type SkyLight } from '../lib/sky';

export const VERT = `uniform vec4 uvT;invariant gl_Position;varying vec3 vp;varying vec2 vt;varying float vd;
void main(){vp=position;vt=(position.xz+uvT.xy)*uvT.zw;vec4 m=modelViewMatrix*vec4(position,1.);vd=length(m.xyz);gl_Position=projectionMatrix*m;}`;

// Lengths are in km: a frequency of 15 is one feature every 67 m. OCT = octaves of fine relief.
// MIRROR = the upside-down picture that a lake reflects. CLAY = plain grey, to judge the light on
// its own: only for trying things out, the site never sets it.
export const FRAG = `precision mediump sampler3D;precision highp sampler2DArray;
uniform sampler3D noi;uniform sampler2D surf,open,shd,land,cells,wet,mir;uniform sampler2DArray env;
uniform vec3 sun,sunC,glow,fogC,rockA,rockB,dip,gLo,gHi;uniform vec2 hs,res;uniform float fog,snow,green,aut,kpu,layers,ice,farm,gSat,mirY,silt,tm;
varying vec3 vp;varying vec2 vt;varying float vd;
float px; // size of a pixel on the ground
vec4 N(vec3 x){vec4 t=textureLod(noi,x/16.,0.);return vec4(t.x,(t.yzw-.5)*4.);} // noise value and gradient
float seen(float f){return clamp(1.7-px*f*1.15,0.,1.);} // fades a pattern out before it gets smaller than a pixel
float vein(float x,float w){return 1.-smoothstep(0.,w,abs(x-.5));} // thin lines along the middle of the noise
// light of the sky from one direction: layer 0 is sharp, 2 very blurred, 3 the light over a whole half of the sky
vec2 fold(vec3 d){vec2 q=d.xz/(abs(d.x)+abs(d.y)+abs(d.z));if(d.y<0.)q=(1.-abs(q.yx))*vec2(q.x<0.?-1.:1.,q.y<0.?-1.:1.);return q*.5+.5;}
vec3 skyIn(vec3 d,float layer){return texture(env,vec3(fold(d),layer)).rgb;}
vec3 sky(vec3 d,float l){vec2 q=fold(d);float f=floor(l);return mix(texture(env,vec3(q,f)).rgb,texture(env,vec3(q,f+1.)).rgb,l-f);}
float soft(float r){return r<.3?r/.3:min(2.,1.+(r-.3)/.35);} // roughness to layer
// shine of the sun on a rough surface (GGX)
float shine(vec3 n,vec3 V,float r){vec3 h=normalize(V+sun);float a=r*r,nl=max(dot(n,sun),0.),nv=max(dot(n,V),.05),k=max(dot(n,h),0.),t=k*k*(a*a-1.)+1.;
return min(a*a/(3.14159*t*t)*.5/mix(2.*nl*nv,nl+nv,a)*nl*(.04+.96*pow(1.-max(dot(V,h),0.),5.)),2.);}
// colour grade: brightness and film curve first, then colour strength, then the tint of darks and brights
vec3 grade(vec3 o){o*=.82;o=o*(2.51*o+.03)/(o*(2.43*o+.59)+.14);float l=dot(o,vec3(.2126,.7152,.0722));o=mix(vec3(l),o,gSat)*mix(gLo,gHi,smoothstep(.04,.6,l));return pow(clamp(o,0.,1.),vec3(1./2.));}
void main(){
#ifdef MIRROR
if(vp.y<mirY+.002)discard;
#endif
vec4 S=texture2D(surf,vt,-.8);vec3 n;n.xz=S.xy*2.-1.;n.y=sqrt(max(.02,1.-dot(n.xz,n.xz)));n=normalize(n);
float cv=S.a*2.-1.,st=1.-n.y,hm=vp.y*hs.x+hs.y,north=-n.z;vec3 P=vp*kpu;px=length(fwidth(P));
float wall=texture2D(land,vt).r*2.04; // km to the nearest steep ground, up to 2

// fine relief: v is soft, rv is ridged, g and rg are their slopes
float v=0.,rv=0.,am=.34,fr=15.;vec3 g=vec3(0.),rg=vec3(0.),q=P*vec3(1.,.5,1.);q+=(N(P*4.).yzw)*.012;
mat3 M=mat3(.36,.48,-.8,-.8,.6,0.,.48,.64,.6),A=M; // turned at every octave, so no grid shows
for(int i=0;i<OCT;i++){float w=seen(fr)*am;if(w<=0.)break;vec4 t=N(A*q*fr+float(i)*19.);t.yzw=t.yzw*A;A=M*A;float e=t.x-.5;v+=w*e;g+=w*t.yzw;rv+=w*(.5-2.*abs(e));rg-=w*2.*sign(e)*t.yzw;am*=.85;fr*=2.15;}
float big=N(P*.9+5.).x,mid=N(P*2.6+11.).x,hh=hm+(mid-.5)*300.+v*260.,fn=.5+v*1.7;

// rock: beds of uneven thickness, water streaks down the faces, cracks
float cliff=smoothstep(fn-.3,fn+.3,mix(-.35,1.35,smoothstep(.1,.34,st+cv*.05)));
float lay=dot(P,dip)*17.+big*3.+mid*1.2;float bw=layers*seen(17.),tw=layers*seen(56.);
vec4 bed=vec4(.5,0.,0.,0.),thin=bed;if(st>.05){bed=N(vec3(lay,P.x*.8,P.z*.8));if(tw>0.)thin=N(vec3(lay*3.3+7.,P.x*2.5,P.z*2.5));}
float beds=bw*(bed.x-.5)+.6*tw*(thin.x-.5);
vec3 bg=dip*(bw*bed.y+.8*tw*thin.y);
float runs=st>.02?seen(19.)*(N(vec3(P.x*19.,P.y*2.2,P.z*19.)+3.).x-.5):0.;
vec3 rock=mix(rockA,rockB,smoothstep(.3,.7,big+beds*.5));rock=mix(rock,rock*vec3(1.3,1.18,1.02),smoothstep(.55,.85,mid)*.5);
rock=mix(rock,rock*vec3(1.2,1.02,.76),(1.-smoothstep(2700.,3900.,hm))*.75);
rock*=(.86+.7*rv)*(1.+1.5*beds)*(1.-.9*max(runs,0.));
rock=mix(rock,rock*vec3(.62,.6,.58),(1.-smoothstep(-.08,.12,rv))*seen(33.)*.6);

// loose ground: stones of all sizes, in fans below the cliffs
vec4 stone=texture2D(cells,P.xz*3.4+.3);float st1=seen(110.),big1=step(.8,stone.a)*st1*stone.b;
float gravel=(.95+.7*v)*(1.+.3*runs*smoothstep(.03,.12,st))*(1.+st1*((stone.a-.5)*.3+(stone.b-.5)*.12));
vec3 scree=mix(mix(rockA,vec3(.37,.33,.285),.7),rockB,smoothstep(.45,.75,mid)*.4)*gravel,dry=vec3(.46,.36,.245)*gravel;
float flatG=1.-smoothstep(.012,.06,st),bedS=flatG>0.?N(vec3(wall*11.,P.x*.9,P.z*.9)+17.).x:.5; // bands that follow the valley sides
float river=flatG*smoothstep(.05,.2,wall)*(1.-smoothstep(1.2,1.9,wall))*(1.-green)*(1.-smoothstep(min(ice,4100.)-200.,min(ice,4100.)+150.,hm));
dry=mix(dry,mix(vec3(.4,.37,.33),vec3(.56,.52,.46),smoothstep(.35,.65,bedS))*gravel,river*.85);

// plants: meadow with tufts and bushes, then single trees that close up into forest
vec4 tree=vec4(.5),clump=tree;if(green>.1){tree=texture2D(cells,P.xz*2.3);clump=texture2D(cells,mat2(.8,.6,-.6,.8)*P.xz*.62+.5);}float tw1=seen(74.),cw=seen(20.);
float tl=1.-smoothstep(2950.,3300.,hh-north*180.+cv*120.);
float dens=tl*smoothstep(.3,.66,mid+north*.22-cv*.15+(3000.-hm)*.00022+(clump.a-.5)*.3*cw);
float wood=smoothstep(-.12,.12,dens-mix(.5,mix(.12,.88,tree.a),tw1))*mix(1.,smoothstep(.04,.22,tree.b),tw1);
float leafy=smoothstep(.5,.62,tree.a+(clump.a-.5)*.5)*aut; // only some trees turn in autumn
vec3 crown=mix(mix(vec3(.05,.11,.055),vec3(.13,.2,.085),mix(.5,tree.a,tw1)),vec3(.5,.29,.07),leafy*.85);
vec3 forest=crown*mix(1.,.45+.95*tree.b,tw1)*mix(1.,.62+.62*clump.b,cw)*(1.+.5*v);
vec3 mead=mix(mix(vec3(.17,.235,.075),vec3(.27,.29,.11),smoothstep(.3,.7,N(P*7.+2.).x)),vec3(.43,.32,.13),aut)*(.95+.8*v);
float bush=smoothstep(.78,.86,tree.a)*smoothstep(.45,.7,tree.b)*tw1*(1.-wood);mead=mix(mead,vec3(.09,.14,.05),bush*.7*(1.-smoothstep(3300.,3700.,hm)));
vec4 plot=vec4(.5);if(farm>0.)plot=texture2D(cells,P.xz*vec2(.3,.42)+.1);float field=farm*flatG*smoothstep(.1,.35,wall)*(1.-smoothstep(420.,520.,hm));
vec3 crop=mix(mix(vec3(.36,.29,.185),vec3(.21,.25,.1),smoothstep(.35,.5,plot.a)),vec3(.42,.36,.2),smoothstep(.7,.8,plot.a))*(.75+.5*smoothstep(.3,.7,mid))*(.95+.5*v)*(.8+.35*smoothstep(.02,.12,plot.b));wood*=1.-field*.85;
vec3 low=mix(mix(mead,scree,smoothstep(3600.,4250.,hh)),forest,wood);
vec3 c=mix(mix(dry,scree,smoothstep(2800.,4200.,hh)),low,green);
c=mix(mix(c,crop,field),rock,cliff*(1.-.55*wood*green));

// glacier: rubble in long bands between the valley sides, bare ice higher up, crevasses across it
float gl=flatG*smoothstep(ice-150.,ice+150.,hm)*smoothstep(.06,.18,wall);
float bare=smoothstep(.5,.66,bedS+(hm-4700.)*.00035+v*.25),crev=gl*bare>0.?vein(N(vec3(P.x*11.,P.y*5.,P.z*11.)+23.).x+v*.2,.07)*seen(24.):0.;
vec3 iceC=mix(vec3(.6,.68,.73),vec3(.24,.42,.52),crev*.8)*(1.+.3*v),till=mix(vec3(.25,.235,.22),vec3(.37,.34,.31),smoothstep(.3,.6,bedS))*gravel;
c=mix(c,mix(till,iceC,bare),gl);

// snow: it stays on ledges and in gullies, slides off steep rock, and the wind draws ripples in it
float s=smoothstep(snow-500.,snow+500.,hm+(mid-.5)*300.+north*260.-cv*240.);
float steep=smoothstep(.06,.2,st),grip=v*mix(1.7,.7,steep)+steep*(runs*1.5-beds*1.7);
s*=1.-smoothstep(.17,.47,st+(N(P*vec3(5.,1.2,5.)+31.).x-.5)*.16+cv*.12-smoothstep(snow-200.,snow+1900.,hm)*.09);
s*=1.-gl*(1.-smoothstep(4900.,5400.,hh))*step(3000.,snow); // bare in summer, white in winter
s=smoothstep(.27,.73,mix(-.25,1.25,s)-grip*.85)*smoothstep(0.,.12,s);
float dw=seen(26.)*s*(1.-smoothstep(.12,.3,st));vec4 drift=vec4(.5,0.,0.,0.);if(dw>0.)drift=N(vec3(dot(P.xz,vec2(.8,.6))*26.,P.y*8.,dot(P.xz,vec2(-.6,.8))*7.));
float hang=step(ice,9000.)*s*smoothstep(.05,.12,st)*(1.-smoothstep(.2,.32,st))*smoothstep(.46,.62,big+cv*.3)*smoothstep(snow-200.,snow+500.,hm);
float split=hang>0.?vein(N(vec3(P.x*8.,P.y*24.,P.z*8.)+41.).x,.09)*seen(30.):0.;
vec3 white=mix(vec3(.72,.795,.88),vec3(.84,.865,.89),clamp(.55+cv*1.2+v*.5,0.,1.))*(1.+.12*v+.16*dw*(drift.x-.5));
white=mix(white,mix(vec3(.62,.74,.82),vec3(.3,.5,.62),split),hang*(.35+.5*split));
c=mix(c,white,s);

// small shapes catch the light too
float bump=mix(mix(.22,.5,cliff),.25,wood*green)*(1.-.75*s);
g=mix(g,rg*.85+bg*.9,cliff*(1.-s)*(1.-wood*green));
vec2 dome=(tree.rg-.5)*tw1*1.9+(clump.rg-.5)*cw*1.1;vec3 rel=bump*g-vec3(dome.x,0.,dome.y)*wood*green*(1.-s)-vec3(stone.r-.5,0.,stone.g-.5)*big1*(1.-cliff)*(1.-wood*green)*(1.-s);
rel+=dw*.1*drift.y*vec3(.8,0.,.6);
vec3 V=normalize(cameraPosition-vp);n=normalize(n-(rel-dot(rel,n)*n));

// roughness: dry ground is dull, wet streaks, bare ice and wind-packed snow shine
float woods=wood*green*(1.-cliff*.5),rockM=cliff*(1.-woods),iceM=gl*bare*(1.-s);
float rough=mix(.95,.84-.45*smoothstep(.02,.3,runs)-.25*(thin.x-.5)*tw,rockM);rough=mix(rough,.78,woods);rough=mix(rough,.24+.35*crev,iceM);
rough=mix(rough,mix(.68-.3*smoothstep(.55,.8,drift.x)*dw,.3,hang),s)-.35*v;rough=clamp(mix(max(rough,.5),rough,seen(30.)),.12,1.);
#ifdef CLAY
c=vec3(.3);rough=.9;
#endif

// light from the sun, softened by the shadow's edge; from the open part of the sky; and thrown back by the slopes around
vec3 od=texture2D(open,vt).rgb;vec2 lean=(od.rg-.5)*3.;float sh=texture2D(shd,vt).r,nl=dot(n,sun),d=max(nl,0.)*sh,ao=od.b*mix(1.,min(S.b*1.3,1.15),.7);
vec3 bent=normalize(n+vec3(lean.x,.6,lean.y)),amb=skyIn(bent,3.)*ao;if(od.b<.97)amb+=skyIn(normalize(vec3(-lean.x,-.25,-lean.y)+.001),2.)*(1.-od.b)*.8;
// snow and ice let light in: it wraps around their edges, comes back blue, and glows through when the sun is behind
float deep=max(s,iceM*.8),through=pow(max(dot(-V,sun),0.),4.)*sh;
vec3 sss=mix(vec3(d),max((nl+.4)/1.4,0.)*sh*mix(vec3(.62,.85,1.),vec3(1.),smoothstep(-.1,.5,nl)),deep*.75);
vec3 L=sunC*sss*1.75+amb;
vec3 o=c*L+sunC*through*(deep*vec3(.28,.42,.52)*(.5+cv)*(1.-.6*max(nl,0.))+woods*forest*vec3(1.6,1.9,.5));
float nv=max(dot(n,V),0.),fre=.04+max(.96-rough,0.)*pow(1.-nv,5.);
if(d>0.)o+=sunC*sh*shine(n,V,rough)*5.5*(1.-woods*.7);
o+=(rough>.6?skyIn(reflect(-V,n),2.):sky(reflect(-V,n),soft(rough)))*fre*ao;

#ifndef MIRROR
// water: ripples, its own colour near the shore, and the picture of the mountains around it
float shore=(texture2D(wet,vt).r-.502)*128.,lake=smoothstep(-1.,4.,shore+v*8.)*(1.-smoothstep(.06,.16,st))*(snow<3000.&&hm>2300.?0.:1.);
if(lake>0.){vec4 r1=N(vec3(P.x*55.,tm*.25,P.z*55.)),r2=N(vec3(P.x*17.+tm*.1,tm*.12+5.,P.z*17.));
vec3 wn=normalize(vec3((r1.y*seen(55.)+r2.y*.6)*.03,1.,(r1.w*seen(55.)+r2.w*.6)*.03));float wv=max(dot(wn,V),0.),wf=.02+.98*pow(1.-wv,5.);
vec3 R=reflect(-V,wn);R.y=abs(R.y);vec3 back=sky(R,.3);
if(abs(vp.y-mirY)<.02){vec4 m=texture2D(mir,gl_FragCoord.xy/res+wn.xz*vec2(.25,.6));back=mix(back,m.rgb*m.rgb*4./max(m.a*m.a,.0001),smoothstep(.2,.9,m.a));}
vec3 body=mix(mix(vec3(.018,.085,.095),vec3(.075,.235,.22),exp(-max(shore,0.)/14.)),vec3(.27,.255,.225),silt);
vec3 w=body*(sunC*max(sun.y,0.)*sh*1.4+amb)*(1.-wf)+back*wf+sunC*sh*shine(wn,V,.13)*4.;o=mix(o,w,lake);}
o=grade(o);
#else
o=sqrt(clamp(o*.25,0.,1.));
#endif
vec3 haze=fogC+glow*pow(max(dot(-V,sun),0.),6.)*.3;
#ifdef MIRROR
haze*=.5;
#endif
o=mix(o,haze,1.-exp(-pow(vd*fog,1.6)));
vec2 ed=min(vt,1.-vt);float al=smoothstep(.001,.05,min(ed.x,ed.y)+(mid-.5)*.02);gl_FragColor=vec4(o*al,al);}`;

/** The HDR sky: a small panorama in layers, from sharp to fully blurred. */
export function skyTexture() {
  const t = new T.DataArrayTexture(new Uint16Array(SKY_W * SKY_H * SKY_LAYERS * 4), SKY_W, SKY_H, SKY_LAYERS);
  t.format = T.RGBAFormat; t.type = T.HalfFloatType; t.minFilter = t.magFilter = T.LinearFilter; t.needsUpdate = true;
  return t;
}
export function paintSky(t: T.DataArrayTexture, light: SkyLight) {
  const d = t.image.data as Uint16Array;
  skyPixels(light).forEach((v, i) => (d[i] = T.DataUtils.toHalfFloat(v)));
  t.needsUpdate = true;
}

/** Smooth 3D noise with its slope. */
export function noiseTile() {
  const t = new T.Data3DTexture(noisePixels() as any, NOISE_SIZE, NOISE_SIZE, NOISE_SIZE);
  t.format = T.RGBAFormat; t.minFilter = t.magFilter = T.LinearFilter; t.wrapS = t.wrapT = t.wrapR = T.RepeatWrapping; t.needsUpdate = true;
  return t;
}

/** Tree crowns, boulders and fields. Far away its smaller copies blend them into one tone. */
export function cellTile(anisotropy: number) {
  const t = new T.DataTexture(cellPixels() as any, CELL_SIZE, CELL_SIZE, T.RGBAFormat);
  t.wrapS = t.wrapT = T.RepeatWrapping; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = anisotropy; t.needsUpdate = true;
  return t;
}
