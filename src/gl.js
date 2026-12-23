// Everything the GPU does. The trick that keeps it cheap: the expensive-looking part, a real fluid
// simulation of glowing dust, runs on a tiny grid; only one simple pass touches every pixel.
import { TAU } from './core.js';

const VS_FULL = `#version 300 es
out vec2 v;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);v=p;gl_Position=vec4(p*2.-1.,0,1);}`;

const NOISE = `
float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;mat2 m=mat2(1.6,1.2,-1.2,1.6);for(int i=0;i<4;i++){s+=a*vn(p);p=m*p;a*=.5;}return s;}`;

// Velocity is in screen-heights per second. uRe maps this frame's screen to last frame's.
const FS_VEL = `#version 300 es
precision highp float;in vec2 v;out vec2 o;
uniform sampler2D uVel;uniform vec4 uRe;uniform float uDt,uAsp;
uniform vec4 uSeg;uniform vec3 uPush;uniform vec4 uImp[3];uniform vec3 uHole;
void main(){
 vec2 q=(v-.5)*uRe.x+.5+uRe.yz;vec2 k=vec2(1./uAsp,1.);
 vec2 b=q-texture(uVel,q).xy*k*uDt;
 vec2 e=step(vec2(0),b)*step(b,vec2(1));
 vec2 u=texture(uVel,b).xy*e.x*e.y*(1.-.55*uDt);
 vec2 s=vec2(uAsp,1.);
 vec2 pa=(v-uSeg.xy)*s,ba=(uSeg.zw-uSeg.xy)*s;
 float h=clamp(dot(pa,ba)/(dot(ba,ba)+1e-7),0.,1.);vec2 d=pa-ba*h;
 float g=exp(-dot(d,d)/(uPush.z*uPush.z));
 u=mix(u,uPush.xy,g*.55);
 for(int i=0;i<3;i++){vec2 c=(v-uImp[i].xy)*s;float l=length(c)+1e-5;float w=uImp[i].w;
  u+=c/l*uImp[i].z*exp(-l*l/(w*w))*l/w;}
 if(uHole.z>0.){vec2 c=(uHole.xy-v)*s;float l=length(c)+.02;vec2 n=c/l;
  u+=(n*.6+vec2(-n.y,n.x)*1.5)*uHole.z*uDt*exp(-l*l*14.)/(l+.06);}
 o=clamp(u,-4.,4.);
}`;
const FS_DIV = `#version 300 es
precision highp float;out float o;uniform sampler2D uVel;
void main(){ivec2 p=ivec2(gl_FragCoord.xy),m=textureSize(uVel,0)-1;
#define V(I,J) texelFetch(uVel,clamp(p+ivec2(I,J),ivec2(0),m),0).xy
 o=.5*(V(1,0).x-V(-1,0).x+V(0,1).y-V(0,-1).y);}`;
const FS_PRS = `#version 300 es
precision highp float;out float o;uniform sampler2D uP,uD;
void main(){ivec2 p=ivec2(gl_FragCoord.xy),m=textureSize(uP,0)-1;
#define P(I,J) texelFetch(uP,clamp(p+ivec2(I,J),ivec2(0),m),0).x
 o=.25*(P(1,0)+P(-1,0)+P(0,1)+P(0,-1)-texelFetch(uD,p,0).x);}`;
const FS_SUB = `#version 300 es
precision highp float;out vec2 o;uniform sampler2D uP,uVel;
void main(){ivec2 p=ivec2(gl_FragCoord.xy),m=textureSize(uP,0)-1;
#define P(I,J) texelFetch(uP,clamp(p+ivec2(I,J),ivec2(0),m),0).x
 o=texelFetch(uVel,p,0).xy-.5*vec2(P(1,0)-P(-1,0),P(0,1)-P(0,-1));}`;

// Dust: carried by the velocity, and always drifting back towards a procedural nebula, so there is
// something beautiful everywhere you go and it still remembers where you have been.
const FS_DYE = `#version 300 es
precision highp float;in vec2 v;out vec4 o;
uniform sampler2D uVel,uDye;uniform vec4 uRe;uniform float uDt,uAsp,uT,uFade;
uniform vec4 uSeg;uniform vec4 uInk;uniform float uInkR;
uniform vec4 uImp[3];uniform vec3 uImpC[3];uniform vec4 uN;uniform vec4 uWave;
uniform vec3 uA0,uB0,uA1,uB1;uniform vec3 uHole;${NOISE}
void main(){
 vec2 s=vec2(uAsp,1.);
 vec2 q=(v-.5)*uRe.x+.5+uRe.yz;
 vec2 b=q-texture(uVel,v).xy/s*uDt;
 vec4 c=texture(uDye,clamp(b,0.,1.));
 vec2 e=smoothstep(vec2(-.006),vec2(0.),q)*smoothstep(vec2(-.006),vec2(0.),1.-q); // only the camera brings new sky
 // nebula, in world space
 vec2 f=(v-.5)*s;vec2 w=uN.xy+mat2(uN.z,-uN.w,uN.w,uN.z)*f;
 vec2 p=w*1.25;vec2 r=vec2(fbm(p+uT*.013),fbm(p+vec2(5.2,1.3)-uT*.01));
 float n=fbm(p+r*2.1);float m=fbm(p*.55+r.yx+9.);
 float d=smoothstep(.36,.72,n);d=d*d*.9+.10*smoothstep(.25,.65,m);
 float wd=length((v-uWave.xy)*s);float k=1.-smoothstep(uWave.z-.12,uWave.z+.02,wd);
 vec3 A=mix(uA0,uA1,k),B=mix(uB0,uB1,k);
 vec3 hue=mix(A,B,smoothstep(.36,.62,m)*.85+.15*d);
 vec4 neb=vec4(hue*d*1.05,d);
 float front=uWave.w*exp(-pow((wd-uWave.z)*9.,2.));
 c=mix(neb,c,e.x*e.y);
 vec2 rim=min(q,1.-q);float r1=1.-smoothstep(0.,.17,min(rim.x,rim.y)); // colour thins towards the rim, so pulling back shows no frame
 c=mix(c,neb,clamp(uDt*(uFade+r1*2.6+front*5.+uWave.w*k*2.2),0.,1.));
 c.rgb+=(A+B)*front*uDt*3.2;
 vec2 pa=(v-uSeg.xy)*s,ba=(uSeg.zw-uSeg.xy)*s;
 float h=clamp(dot(pa,ba)/(dot(ba,ba)+1e-7),0.,1.);vec2 l=pa-ba*h;
 float g=exp(-dot(l,l)/(uInkR*uInkR));
 c+=vec4(uInk.rgb,.5)*g*uInk.a*uDt;
 for(int i=0;i<3;i++){vec2 z=(v-uImp[i].xy)*s;float L=length(z);float R=uImp[i].w;
  c+=vec4(uImpC[i],.6)*exp(-L*L/(R*R*.6));}
 if(uHole.z>0.){float L=length((v-uHole.xy)*s);c*=1.-uHole.z*uDt*2.5*exp(-L*L*60.);}
 float pk=max(c.r,max(c.g,c.b));c.rgb*=min(1.,1.7/max(pk,1e-4)); // keeps its hue however much light is poured in
 c.a=min(c.a,2.5);o=c;
}`;

const FS_SKY = `#version 300 es
precision highp float;in vec2 v;out vec4 o;
uniform sampler2D uDye;uniform vec2 uTex;uniform vec4 uRe;uniform float uAsp,uNova,uDim,uT;
uniform vec3 uBg0,uBg1,uWarm;uniform vec4 uShock[3];uniform vec4 uLens;
vec4 soft(vec2 uv){vec2 p=uv*uTex-.5,i=floor(p),f=p-i;
 vec2 w0=f*(-.5+f*(1.-.5*f)),w1=1.+f*f*(-2.5+1.5*f),w2=f*(.5+f*(2.-1.5*f)),w3=f*f*(-.5+.5*f);
 // B-spline: four bilinear taps, no visible grid
 vec2 a=1.-f;w0=a*a*a/6.;w1=(4.-6.*f*f+3.*f*f*f)/6.;w3=f*f*f/6.;w2=1.-w0-w1-w3;
 vec2 g0=w0+w1,g1=w2+w3,h0=(i-.5+w1/g0+.0)/uTex,h1=(i+1.5+w3/g1)/uTex;
 return (texture(uDye,vec2(h0.x,h0.y))*g0.x+texture(uDye,vec2(h1.x,h0.y))*g1.x)*g0.y
       +(texture(uDye,vec2(h0.x,h1.y))*g0.x+texture(uDye,vec2(h1.x,h1.y))*g1.x)*g1.y;}
void main(){
 vec2 s=vec2(uAsp,1.),uv=v;float glint=0.;
 for(int i=0;i<3;i++){if(uShock[i].w<=0.)continue;vec2 d=(v-uShock[i].xy)*s;float l=length(d)+1e-5;
  float x=(l-uShock[i].z)*16.;float b=exp(-x*x)*uShock[i].w;uv-=d/l*b*x*.045/s;glint+=b*max(0.,x)*.55;}
 float dark=1.;
 if(uLens.w>0.){vec2 d=(v-uLens.xy)*s;float l=length(d)+1e-4;float E=uLens.z;
  uv-=d/l*min(E*E/l,.35)*uLens.w/s;dark=smoothstep(E*.55,E*1.6,l);}
 vec2 at=(uv-.5)*uRe.x+.5+uRe.yz,L=vec2(-1.7,1.8)/uTex; // relief: light the dust from one side
 vec4 c=soft(at);
 float lit=1.+clamp((texture(uDye,at-L).a-texture(uDye,at+L).a)*3.2,-.5,.9);
 vec3 bg=mix(uBg0,uBg1,smoothstep(-.1,1.1,v.y*.7+v.x*.3));
 vec3 col=bg+c.rgb*lit*dark*(.72+.16*uNova)+glint*(c.rgb+uBg1*2.+.04);
 col+=uWarm*uNova*(.02+c.a*.07);
 vec2 q=v-.5;col*=1.-dot(q,q)*.75;
 col=1.-exp(-col*1.5);
 col*=uDim;
 col+=(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.*1.5;
 o=vec4(col,1);
}`;

// Far stars: three depths, wrapped by the GPU, stretched by speed. No CPU cost at all.
const VS_STAR = `#version 300 es
layout(location=0) in vec4 a;uniform vec2 uCam,uStretch;uniform vec2 uS;uniform mat2 uRot;uniform float uZ,uT;out vec2 q;out vec3 c;
void main(){float d=a.z;vec2 span=vec2(max(uS.x,uS.y)*1.5);
 vec2 cam=uRot*uCam*d*uZ;
 vec2 p=(fract(a.xy-cam/span)-.5)*span;
 vec2 k=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;q=k;
 float sz=(.9+2.6*a.w*a.w*a.w)*(.6+d)*uS.y/900.;
 vec2 st=uRot*uStretch*d*uZ;float L=length(st);vec2 n=L>.001?st/L:vec2(1,0);
 vec2 o=n*k.x*(sz+L*.5)+vec2(-n.y,n.x)*k.y*sz;
 float tw=.7+.3*sin(uT*(1.+a.w*3.)+a.x*90.);
 c=mix(vec3(.62,.78,1.),vec3(1.,.86,.68),fract(a.w*7.3))*(.25+.75*a.w)*tw*(sz/(sz+L*.32));
 gl_Position=vec4((p+o)/uS*2.,0,1);}`;
const FS_STAR = `#version 300 es
precision mediump float;in vec2 q;in vec3 c;out vec4 o;uniform float uA;void main(){float d=max(0.,1.-dot(q,q));o=vec4(c*d*d*uA,0);}`;

// Dust grains that live on the GPU: the vertex shader moves them through the fluid (transform
// feedback), so thousands of them cost the CPU nothing. They glow when something stirs them.
const VS_GRAIN = `#version 300 es
layout(location=0) in vec4 a;uniform sampler2D uVel;uniform vec4 uRe;uniform float uDt,uAsp;out vec4 b;
void main(){vec2 q=(a.xy-.5-uRe.yz)/uRe.x+.5;vec2 v=texture(uVel,clamp(q,0.,1.)).xy;
 q+=v/vec2(uAsp,1.)*uDt*(.6+.6*a.z);vec2 w=fract(q);float jump=step(.5,abs(w.x-q.x)+abs(w.y-q.y));
 float g=mix(a.w,clamp(length(v)*1.5-.03,0.,1.),1.-exp(-uDt*(length(v)*1.5>a.w?14.:1.5)));
 if(jump>.5){w=vec2(fract(w.x+a.z*(abs(uRe.z)>abs(uRe.y)?7.13:0.)),fract(w.y+a.z*(abs(uRe.y)>=abs(uRe.z)?5.71:0.)));g=0.;}
 b=vec4(w,a.z,g);gl_Position=vec4(0);}`;
const FS_NONE = `#version 300 es
precision lowp float;out vec4 o;void main(){o=vec4(0);}`;
const VS_GRAIN2 = `#version 300 es
layout(location=0) in vec4 a;uniform sampler2D uDye;uniform vec4 uRe;uniform float uPt,uT;uniform vec3 uTint;out vec3 c;
void main(){vec2 q=(a.xy-.5-uRe.yz)/uRe.x+.5;gl_Position=vec4(q*2.-1.,0,1);
 float s=fract(a.z*37.);float tw=.6+.4*sin(uT*(1.+3.*s)+a.z*60.);
 vec4 d=texture(uDye,a.xy);c=(d.rgb*1.1+uTint*(.05+a.w*1.1))*(.10+a.w*1.5)*(.35+s)*tw;
 gl_PointSize=uPt*(.8+s*s*1.3+a.w*1.1);}`;
const FS_GRAIN2 = `#version 300 es
precision mediump float;in vec3 c;out vec4 o;uniform float uA;void main(){vec2 p=gl_PointCoord*2.-1.;float d=max(0.,1.-dot(p,p));o=vec4(c*d*uA,0);}`;

// The comet's tail: three silk strands in one strip.
const VS_TAIL = `#version 300 es
layout(location=0) in vec4 a;uniform vec2 uCam;uniform mat2 uM;out float s;out float t;
void main(){s=a.z;t=a.w;gl_Position=vec4(uM*(a.xy-uCam),0,1);}`;
const FS_TAIL = `#version 300 es
precision mediump float;in float s,t;out vec4 o;uniform vec3 uC0,uC1;uniform float uGain;
void main(){float e=1.-s*s;float f=max(0.,1.-t);vec3 c=mix(uC0,uC1,smoothstep(0.,.75,t));
 o=vec4(c*(e*e*.55+e*e*e*e*e*.9)*f*f*uGain,0);}`;

// Every other thing on screen is one instanced quad.
const VS_Q = `#version 300 es
layout(location=0) in vec4 a;layout(location=1) in vec4 b;layout(location=2) in vec4 c;layout(location=3) in vec4 d;
uniform vec2 uCam;uniform mat2 uM;out vec2 p;flat out vec2 S;flat out vec4 C,K,Q;
void main(){vec2 k=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;S=a.zw;p=k*S;C=b;K=c;Q=d;
 vec2 r=p;if(K.x==6.||K.x==8.){float x=cos(Q.x),y=sin(Q.x);r=mat2(x,y,-y,x)*p;}
 gl_Position=vec4(uM*(a.xy+r-uCam),0,1);}`;
const FS_Q = `#version 300 es
precision highp float;in vec2 p;flat in vec2 S;flat in vec4 C,K,Q;out vec4 o;uniform float uPx,uT;${NOISE}
#define TAU 6.2831853
void main(){
 int k=int(K.x);float r=length(p);
 if(k==0){float d=max(0.,1.-r/S.x);o=vec4(C.rgb*C.a*pow(d,K.y),0);return;}
 if(k==1){ // ring, optionally a burning arc: Q.x start, Q.y length, Q.z direction, Q.w brightness of the spent part
  float d=abs(r-K.y);float w=max(K.z,uPx*.6);
  float ln=1.-smoothstep(w-uPx*.5,w+uPx,d);float gl=exp(-d*d/(K.w*K.w+1e-4))*.42;
  float m=1.;if(Q.y<6.28){float a=mod((atan(p.y,p.x)-Q.x)*Q.z,TAU);float sf=uPx/r+.02;
   m=mix(Q.w,1.,smoothstep(Q.y+sf,Q.y-sf,a)*smoothstep(-.001,sf,a));}
  o=vec4(C.rgb*C.a*(ln+gl)*m,0);return;}
 if(k==2){ // planet: K.y radius, K.z seed, K.w ring; Q.xy light direction
  float R=K.y;vec2 u=p/R;float d=length(u);float sd=K.z*40.;
  float tilt=.35+K.z*.5;vec2 e=vec2(cos(tilt),sin(tilt));vec2 t=vec2(dot(u,e),dot(u,vec2(-e.y,e.x)));
  vec4 res=vec4(0);
  float rr=length(vec2(t.x,t.y*3.4));float ring=K.w>.5?smoothstep(1.34,1.4,rr)*smoothstep(2.12,2.02,rr)*(.35+.65*vn(vec2(rr*17.,sd))):0.;
  if(d<1.+uPx/R){float z=sqrt(max(0.,1.-d*d));vec3 n=vec3(u,z);
   float L=max(0.,dot(n,normalize(vec3(Q.xy,.42))));
   float la=t.y*3.1+sd;float bands=fbm(vec2(la*1.6,sd)+vec2(0,.35*fbm(vec2(t.x/(.35+z)*1.4+uT*.05,la*2.5))));
   float storm=fbm(vec2(t.x/(.4+z)*2.+uT*.06+sd,la*2.8));
   vec3 q=mix(C.rgb*.34,C.rgb*1.15,smoothstep(.25,.7,bands*.65+storm*.4));
   q=q*(L*1.25+.025);float rim=pow(1.-z,2.6);q+=mix(C.rgb,vec3(1),.35)*rim*(L*1.6+.08);
   if(K.w>.5)q*=1.-.55*smoothstep(.13,.02,abs(t.y*3.4-.55))*step(0.,z);
   float a=smoothstep(1.+uPx/R,1.-uPx/R,d);res=vec4(q*a,a);}
  float at=exp(-max(0.,d-1.)*5.5)*step(1.,d)*(.35+.65*max(0.,dot(normalize(u),normalize(Q.xy))));
  res.rgb+=C.rgb*at*.34*C.a*smoothstep(S.x,S.x*.6,r);
  bool front=t.y<0.;float ra=ring*.8;vec3 rc=mix(C.rgb,vec3(1),.5)*(.55+.3*u.x);
  if(front)res=res*(1.-ra)+vec4(rc*ra,ra);else{float h=ra*(1.-res.a);res+=vec4(rc*h,h);}
  o=res*vec4(vec3(1),1.);return;}
 if(k==3){ // black hole: K.y horizon
  float R=K.y;float d=r/R;float a=atan(p.y,p.x);
  float disc=smoothstep(1.+uPx/R,1.-uPx/R,d);
  float ph=exp(-pow((d-1.12)*11.,2.))*1.7;
  float g1=a+uT*1.1-3.2/d,g2=a+uT*.8-2./d;float sw=fbm(vec2(cos(g1),sin(g1))*1.5+d*vec2(1.7,-1.2)+9.)*fbm(vec2(cos(g2),sin(g2))*2.6-d*vec2(1.1,2.3));
  vec2 t=vec2(p.x*.96+p.y*.28,(p.y*.96-p.x*.28)*3.1)/R;float td=length(t);
  float acc=smoothstep(1.25,1.7,td)*exp(-(td-1.6)*.72);
  float dop=.45+.9*smoothstep(-2.6,2.2,t.x);bool fr=t.y<0.;
  vec3 hot=mix(C.rgb,vec3(1.,.95,.86),clamp(1.7-td*.45,0.,1.));
  vec3 l=hot*(acc*(.7+2.*sw)*dop*(fr?1.:1.-disc)+ph*(.6+.5*cos(a)));
  l+=C.rgb*sw*exp(-(d-1.)*.9)*step(1.,d)*1.5;
  l*=smoothstep(S.x,S.x*.55,r);
  o=vec4(l*C.a,disc*(1.-(fr?clamp(acc*1.4,0.,1.):0.)*.9));return;}
 if(k==4){ // a living star: K.y core radius, K.z seed, K.w energy
  float d=r/K.y;float a=atan(p.y,p.x);
  float fl=fbm(vec2(cos(a),sin(a))*1.8+vec2(K.z*50.,-uT*.45))+.5*fbm(vec2(cos(a),sin(a))*4.+vec2(-uT*.7,K.z*9.));
  float core=smoothstep(1.,.15,d);float cor=exp(-max(0.,d-.55)*(2.9-fl*1.9))*(.5+fl*.8);
  float gr=.75+.5*fbm(p/K.y*2.2+vec2(uT*.2,K.z*20.));
  vec3 c=mix(C.rgb,vec3(1),core*.75)*core*gr*1.25+C.rgb*cor*.75*K.w;
  c*=smoothstep(S.x,S.x*.5,r);o=vec4(c*C.a,0);return;}
 if(k==5){ // belt of rubble: K.y radius, Q.x phase, Q.y count, Q.z arc
  float a=mod(atan(p.y,p.x)-Q.x,TAU/Q.y);float N=floor(TAU*K.y/11.);
  float g=(atan(p.y,p.x)-Q.x)/TAU*N;float id=floor(g);float rn=h1(vec2(mod(id,N),K.z*90.));float r2=h1(vec2(mod(id,N)+7.,K.z*50.));
  vec2 c=vec2((fract(g)-.5+(rn-.5)*.3)*TAU*K.y/N,r-K.y-(r2-.5)*7.);
  float sz=2.8+rn*3.4;float ang=atan(c.y,c.x);float dd=length(c)-sz*(1.+.16*sin(ang*3.+rn*20.)+.1*sin(ang*5.+r2*30.));
  float in_=smoothstep(-.015,.015,a)*smoothstep(Q.z+.015,Q.z-.015,a);
  float m=smoothstep(uPx,-uPx,dd)*in_;float sh=.35+.65*smoothstep(sz,-sz,c.x*.5-c.y);
  float haze=exp(-pow((r-K.y)/9.,2.))*in_*.22;
  o=vec4(C.rgb*(m*sh+haze)*C.a,m*C.a);return;}
 if(k==6){ // line: S half-length, half-width; K.y end fade
  float x=abs(p.x)/S.x,y=abs(p.y)/S.y;float e=max(0.,1.-y*y);o=vec4(C.rgb*C.a*e*e*mix(1.,smoothstep(1.,.2,x),K.y),0);return;}
 if(k==7){ // glint
  vec2 u=p/S.x;float s=max(0.,1.-r/S.x);float x=1./(1.+abs(u.x*u.y)*260.)*s*s;o=vec4(C.rgb*C.a*(x*.8+pow(s,9.)*1.6),0);return;}
 if(k==8){ // the space bar itself. K.y light 0..1, K.z pressed, K.w nova
  vec2 b=S-vec2(12.*uPx)-vec2(0.,2.)*uPx;float rd=b.y*.62;vec2 q=abs(p)-b+rd;float d=length(max(q,0.))+min(max(q.x,q.y),0.)-rd;
  float x=(p.x/b.x)*.5+.5;float fill=smoothstep(K.y+uPx/b.x,K.y-uPx/b.x,x);
  float in_=smoothstep(uPx*.5,-uPx*.5,d+3.*uPx);float edge=1.-smoothstep(uPx*.5,uPx*1.5,abs(d));
  float sh=.72+.28*(p.y/b.y);float shim=.85+.25*vn(vec2(x*7.-uT*1.4,p.y*.02+uT*.4));
  vec3 L=C.rgb*fill*in_*sh*shim*(.62+.5*K.z+.6*K.w);
  float tip=exp(-pow((x-K.y)*b.x/(5.*uPx),2.))*in_*step(.005,K.y);
  float glow=exp(-max(d,0.)/(5.*uPx))*step(0.,d)*(.10+.35*K.z+.5*K.w)*(.3+K.y);
  float al=in_*.42;
  o=vec4((L+C.rgb*(edge*(.4+.4*K.z)+tip*.9+glow))*C.a,al*C.a);return;}
 o=vec4(0);
}`;

const MAX_Q = 720, QF = 16, TAIL_N = 64, STRANDS = 3, GRAINS = 9000;

export class GL {
  constructor(canvas, lab = false) {
    const gl = this.gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'low-power', preserveDrawingBuffer: lab });
    if (!gl) throw new Error('webgl2');
    this.canvas = canvas;
    this.q = new Float32Array(MAX_Q * QF); this.n = 0;
    this.tail = new Float32Array(STRANDS * (TAIL_N * 2 + 2) * 4); this.tailN = 0;
    this.init();
  }

  program(vs, fs, feedback) {
    const gl = this.gl, p = gl.createProgram();
    for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); p['s' + t] = s;
    }
    if (feedback) gl.transformFeedbackVaryings(p, feedback, gl.INTERLEAVED_ATTRIBS);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
      throw new Error((gl.getShaderInfoLog(p['s' + gl.VERTEX_SHADER]) || '') + (gl.getShaderInfoLog(p['s' + gl.FRAGMENT_SHADER]) || '') + gl.getProgramInfoLog(p));
    }
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name.replace('[0]', '')] = gl.getUniformLocation(p, name); }
    return { p, u };
  }

  init() {
    const gl = this.gl;
    this.float = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')); // again after a lost context
    this.sky = this.program(VS_FULL, FS_SKY);
    this.vel = this.program(VS_FULL, FS_VEL); this.div = this.program(VS_FULL, FS_DIV);
    this.prs = this.program(VS_FULL, FS_PRS); this.sub = this.program(VS_FULL, FS_SUB);
    this.dye = this.program(VS_FULL, FS_DYE);
    this.star = this.program(VS_STAR, FS_STAR); this.tailP = this.program(VS_TAIL, FS_TAIL); this.quad = this.program(VS_Q, FS_Q);
    this.vaoNone = gl.createVertexArray();

    const S = new Float32Array(260 * 4);
    let a = 7; const rnd = () => (a = (a * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 260; i++) { const l = i % 10; S.set([rnd(), rnd(), l < 6 ? 0.1 : l < 9 ? 0.24 : 0.5, Math.pow(rnd(), 1.6)], i * 4); }
    this.vaoStar = gl.createVertexArray(); gl.bindVertexArray(this.vaoStar);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, S, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(0, 1);

    this.vaoTail = gl.createVertexArray(); gl.bindVertexArray(this.vaoTail);
    this.bufTail = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.bufTail); gl.bufferData(gl.ARRAY_BUFFER, this.tail.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);

    this.vaoQ = gl.createVertexArray(); gl.bindVertexArray(this.vaoQ);
    this.bufQ = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.bufQ); gl.bufferData(gl.ARRAY_BUFFER, this.q.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 4; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, QF * 4, i * 16); gl.vertexAttribDivisor(i, 1); }
    this.grainUp = this.program(VS_GRAIN, FS_NONE, ['b']); this.grain = this.program(VS_GRAIN2, FS_GRAIN2);
    const G = new Float32Array(GRAINS * 4);
    for (let i = 0; i < GRAINS; i++) G.set([rnd(), rnd(), rnd(), 0], i * 4);
    this.grains = [0, 1].map(() => {
      const vao = gl.createVertexArray(), buf = gl.createBuffer(), tf = gl.createTransformFeedback();
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, G, gl.DYNAMIC_COPY);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, tf); gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, buf);
      gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
      return { vao, tf };
    });
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.DITHER);
    this.targets = null; this.fw = this.fh = 0;
  }

  target(w, h, ifmt, fmt, filter) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, gl.HALF_FLOAT, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    return { t, f, w, h };
  }

  resize(W, H, lite) {
    const gl = this.gl;
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    this.W = W; this.H = H; this.asp = W / H; this.grainN = lite ? 3000 : GRAINS;
    const long = lite ? 96 : 128, dl = lite ? 224 : 320, big = Math.max(this.asp, 1 / this.asp);
    const fit = l => (this.asp >= 1 ? [l, Math.max(16, Math.round(l / big))] : [Math.max(16, Math.round(l / big)), l]);
    const [vw, vh] = fit(long), [dw, dh] = fit(dl);
    if (this.fw === dw && this.fh === dh) return;
    this.fw = dw; this.fh = dh;
    if (this.targets) for (const t of Object.values(this.targets)) { gl.deleteTexture(t.t); gl.deleteFramebuffer(t.f); }
    const T = {}, L = gl.LINEAR, N = gl.NEAREST;
    if (this.float) {
      T.v0 = this.target(vw, vh, gl.RG16F, gl.RG, L); T.v1 = this.target(vw, vh, gl.RG16F, gl.RG, L);
      T.p0 = this.target(vw, vh, gl.R16F, gl.RED, N); T.p1 = this.target(vw, vh, gl.R16F, gl.RED, N); T.d = this.target(vw, vh, gl.R16F, gl.RED, N);
      T.c0 = this.target(dw, dh, gl.RGBA16F, gl.RGBA, L); T.c1 = this.target(dw, dh, gl.RGBA16F, gl.RGBA, L);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) this.float = false;
    }
    this.targets = T; this.fresh = true;
  }

  bind(unit, t, loc) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t.t); gl.uniform1i(loc, unit); }
  into(t) { const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, t.f); gl.viewport(0, 0, t.w, t.h); }
  tri() { this.gl.drawArrays(this.gl.TRIANGLES, 0, 3); }

  // One fluid step. s = splat description in screen space (0..1, y up).
  fluid(s) {
    if (!this.float) return;
    const gl = this.gl, T = this.targets;
    const swap = (a, b) => { const t = T[a]; T[a] = T[b]; T[b] = t; };
    gl.bindVertexArray(this.vaoNone); gl.disable(gl.BLEND);
    const re = this.fresh ? [1, 9, 9, 0] : s.re; // everything off-screen: start from the nebula

    let p = this.vel; gl.useProgram(p.p); this.into(T.v1); this.bind(0, T.v0, p.u.uVel);
    gl.uniform4fv(p.u.uRe, re); gl.uniform1f(p.u.uDt, s.dt); gl.uniform1f(p.u.uAsp, this.asp);
    gl.uniform4fv(p.u.uSeg, s.seg); gl.uniform3fv(p.u.uPush, s.push); gl.uniform4fv(p.u.uImp, s.imp); gl.uniform3fv(p.u.uHole, s.hole);
    this.tri(); swap('v0', 'v1');

    p = this.div; gl.useProgram(p.p); this.into(T.d); this.bind(0, T.v0, p.u.uVel); this.tri();
    p = this.prs; gl.useProgram(p.p); this.bind(1, T.d, p.u.uD);
    for (let i = 0; i < 8; i++) { this.into(T.p1); this.bind(0, T.p0, p.u.uP); this.tri(); swap('p0', 'p1'); }
    p = this.sub; gl.useProgram(p.p); this.into(T.v1); this.bind(0, T.p0, p.u.uP); this.bind(1, T.v0, p.u.uVel); this.tri(); swap('v0', 'v1');

    p = this.dye; gl.useProgram(p.p); this.into(T.c1); this.bind(0, T.v0, p.u.uVel); this.bind(1, T.c0, p.u.uDye);
    const u = p.u;
    gl.uniform4fv(u.uRe, re); gl.uniform1f(u.uDt, s.dt); gl.uniform1f(u.uAsp, this.asp); gl.uniform1f(u.uT, s.t);
    gl.uniform4fv(u.uSeg, s.seg); gl.uniform4fv(u.uInk, s.ink); gl.uniform1f(u.uInkR, s.inkR); gl.uniform1f(u.uFade, s.fade);
    gl.uniform4fv(u.uImp, s.imp); gl.uniform3fv(u.uImpC, s.impC); gl.uniform4fv(u.uN, s.neb); gl.uniform4fv(u.uWave, s.wave); gl.uniform3fv(u.uHole, s.hole);
    gl.uniform3fv(u.uA0, s.pal0.a); gl.uniform3fv(u.uB0, s.pal0.b); gl.uniform3fv(u.uA1, s.pal1.a); gl.uniform3fv(u.uB1, s.pal1.b);
    this.tri(); swap('c0', 'c1');

    p = this.grainUp; gl.useProgram(p.p); const [from, to] = this.grains;
    this.bind(0, T.v0, p.u.uVel); gl.uniform4fv(p.u.uRe, this.fresh ? [1, 0, 0, 0] : s.re); gl.uniform1f(p.u.uDt, s.dt); gl.uniform1f(p.u.uAsp, this.asp);
    gl.bindVertexArray(from.vao); gl.enable(gl.RASTERIZER_DISCARD);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, to.tf); gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, this.grainN); gl.endTransformFeedback(); gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
    gl.disable(gl.RASTERIZER_DISCARD); this.grains.reverse();
    this.fresh = false;
  }

  begin() { this.n = 0; }
  // kind, centre, half size, colour [r,g,b], alpha, then shader parameters
  add(kind, x, y, sx, sy, c, a, p1 = 0, p2 = 0, p3 = 0, q0 = 0, q1 = 0, q2 = 0, q3 = 0) {
    if (this.n >= MAX_Q || a <= 0.002) return;
    const o = this.n++ * QF, q = this.q;
    q[o] = x; q[o + 1] = y; q[o + 2] = sx; q[o + 3] = sy; q[o + 4] = c[0]; q[o + 5] = c[1]; q[o + 6] = c[2]; q[o + 7] = a;
    q[o + 8] = kind; q[o + 9] = p1; q[o + 10] = p2; q[o + 11] = p3; q[o + 12] = q0; q[o + 13] = q1; q[o + 14] = q2; q[o + 15] = q3;
  }

  // f: camera, colours, shocks. Four draw calls.
  frame(f) {
    const gl = this.gl, W = this.W, H = this.H;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND); gl.bindVertexArray(this.vaoNone);
    let p = this.sky, u = p.u; gl.useProgram(p.p);
    if (this.targets.c0) { this.bind(0, this.targets.c0, u.uDye); gl.uniform2f(u.uTex, this.targets.c0.w, this.targets.c0.h); } else gl.uniform2f(u.uTex, 1, 1);
    gl.uniform4fv(u.uRe, f.re); gl.uniform1f(u.uAsp, this.asp); gl.uniform1f(u.uNova, f.nova); gl.uniform1f(u.uDim, f.dim);
    gl.uniform3fv(u.uBg0, f.bg0); gl.uniform3fv(u.uBg1, f.bg1); gl.uniform3fv(u.uWarm, f.warm);
    gl.uniform4fv(u.uShock, f.shock); gl.uniform4fv(u.uLens, f.lens);
    this.tri();

    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const c = Math.cos(f.rot), s = Math.sin(f.rot), z = f.z;
    p = this.star; u = p.u; gl.useProgram(p.p); gl.bindVertexArray(this.vaoStar);
    gl.uniform2f(u.uCam, f.bx, f.by); gl.uniform2f(u.uStretch, f.sx, f.sy); gl.uniform2f(u.uS, W, H); gl.uniformMatrix2fv(u.uRot, false, [c, s, -s, c]);
    gl.uniform1f(u.uZ, f.bz); gl.uniform1f(u.uT, f.t); gl.uniform1f(u.uA, f.dim);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 260);

    if (this.float) {
      p = this.grain; u = p.u; gl.useProgram(p.p); gl.bindVertexArray(this.grains[0].vao); this.bind(0, this.targets.c0, u.uDye);
      gl.uniform4fv(u.uRe, f.re); gl.uniform1f(u.uPt, f.pt); gl.uniform1f(u.uT, f.t); gl.uniform3fv(u.uTint, f.tail1); gl.uniform1f(u.uA, f.dim * f.grain);
      gl.drawArrays(gl.POINTS, 0, this.grainN);
    }

    const kx = (2 * z) / W, ky = (2 * z) / H, M = [c * kx, s * ky, -s * kx, c * ky];
    if (this.tailN > 2) {
      p = this.tailP; u = p.u; gl.useProgram(p.p); gl.bindVertexArray(this.vaoTail);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufTail); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.tail, 0, this.tailN * 4);
      gl.uniform2f(u.uCam, f.x, f.y); gl.uniformMatrix2fv(u.uM, false, M);
      gl.uniform3fv(u.uC0, f.tail0); gl.uniform3fv(u.uC1, f.tail1); gl.uniform1f(u.uGain, f.tailGain);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, this.tailN);
    }
    if (this.n) {
      p = this.quad; u = p.u; gl.useProgram(p.p); gl.bindVertexArray(this.vaoQ);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.bufQ); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.q, 0, this.n * QF);
      gl.uniform2f(u.uCam, f.x, f.y); gl.uniformMatrix2fv(u.uM, false, M); gl.uniform1f(u.uPx, 1 / z); gl.uniform1f(u.uT, f.t);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.n);
    }
    gl.bindVertexArray(null);
  }
}
export { TAIL_N, STRANDS, TAU };
