/**
 * The three creators on the page, drawn as soft 3D figures with distance fields. Only used while baking.
 * uWho: 0 curls and headphones, 1 beard and glasses, 2 long hair. uMouth: 0 closed smile, 1 open smile.
 */
export const PEOPLE = /* glsl */ `
precision highp float;
uniform vec2 uRes; uniform float uWho,uTurn,uTilt,uMouth,uWink,uKey,uSeed; uniform vec2 uGaze; uniform vec4 uCurl[56];
#define CURLY (uWho<.5)
#define BEARD (uWho>.5&&uWho<1.5)
#define LONG (uWho>1.5)
float smin(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
float smax(float a,float b,float k){ return -smin(-a,-b,k); }
float ell(vec3 p,vec3 r){ float k0=length(p/r),k1=length(p/(r*r)); return k0*(k0-1.)/k1; }
float cap(vec3 p,vec3 a,vec3 b,float r){ vec3 pa=p-a,ba=b-a; float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.); return length(pa-ba*h)-r; }
mat2 rot(float a){ float c=cos(a),s=sin(a); return mat2(c,-s,s,c); }
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec2 U(vec2 a,vec2 b){ return a.x<b.x?a:b; }
vec3 head(vec3 p){ p-=vec3(0.,.30,0.); p.xy=rot(uTilt)*p.xy; p.xz=rot(uTurn)*p.xz; return p; }
float face(vec3 h){
  vec3 s=vec3(abs(h.x),h.yz);
  float f=ell(h-vec3(0.,.07,-.01),vec3(.405,.415,.395));
  f=smin(f,ell(h-vec3(0.,-.165,.055),vec3(.292,.262,.295)),.22);
  f=smin(f,ell(s-vec3(.185,-.115,.215),vec3(.135,.115,.125)),.12);
  f=smin(f,ell(h-vec3(0.,-.375,.175),vec3(.10,.062,.09)),.12);
  f=smax(f,-ell(s-vec3(.152,.035,.445),vec3(.115,.082,.072)),.07);
  float n=ell(h-vec3(0.,-.085,.415),vec3(.060,.050,.058)); n=smin(n,cap(h,vec3(0.,.03,.365),vec3(0.,-.07,.405),.030),.05);
  n=smin(n,ell(s-vec3(.043,-.094,.385),vec3(.034,.030,.040)),.03);
  return smin(f,n,.05);
}
/** Below 0 inside the mouth shape, seen from the front. */
float mouth(vec3 h){
  float w=mix(.112,.142,uMouth), x=h.x/w, c0=mix(1.5,1.0,uMouth),c=c0*h.x*h.x;
  float up=-.205+c*1.1+.006*uMouth, lo=up-mix(.0,.118,uMouth)*sqrt(max(0.,1.-x*x))+.0;
  float over=abs(h.x)-w; if(over>0.) return length(vec2(over,h.y-(-.205+c0*1.1*w*w+.006*uMouth))); return max(h.y-up,lo-h.y);
}
vec2 map(vec3 p){
  vec3 h=head(p),s=vec3(abs(h.x),h.yz); vec2 r=vec2(9.,0.);
  float f0=face(h),m=mouth(h),front=.12-h.z;
  float skin=f0;
  if(uMouth>.1){ skin=smax(f0,-max(m,front),.014);
    r=U(r,vec2(max(f0+.080,max(m-.02,front)),11.));
    float up=-.205+1.1*h.x*h.x+.006; float te=max(max(f0+.022,m+.003),abs(h.y-(up-.016))-.030); r=U(r,vec2(te*.9,12.));
    r=U(r,vec2(max(ell(h-vec3(0.,-.325,.30),vec3(.085,.050,.09)),m+.004),13.)); }
  float lipR=(BEARD?.013:.0165)*(1.-.55*smoothstep(.07,.142,abs(h.x))); float lip=length(vec2(max(abs(m)-.001,0.),f0+.002))-lipR; lip=max(lip,front);
  if(uMouth<.1) { float mx=min(abs(h.x),.118); lip=length(vec2(length(vec2(h.y+.212-2.6*mx*mx,abs(h.x)-mx)),f0+.002))-mix(.0215,.0085,smoothstep(.03,.118,mx)); }
  float ear=ell(s-vec3(.405,-.02,-.01),vec3(.052,.092,.062)); ear=smax(ear,-ell(s-vec3(.432,-.015,.035),vec3(.028,.055,.03)),.03); skin=smin(skin,ear,.03);
  skin=smin(skin,cap(p,vec3(0.,-.30,-.045),vec3(0.,.02,-.03),.135),.06);
  r=U(r,vec2(skin,1.)); if(uMouth<.1){ float gr=length(vec2(h.y+.212-2.6*h.x*h.x,f0+.020))-.0035; lip=smax(lip,-gr,.008); } r=U(r,vec2(lip,2.));
  vec3 e=s-vec3(.152,.030,.300); float R=.094; r=U(r,vec2(length(e)-R,3.));
  float wink=(h.x>0.?1.:0.)*uWink; float ax=e.x/.098; float arch=sqrt(max(0.,1.-ax*ax));
  float upL=mix(.066,-.012,wink)*arch-.004*(1.-wink)+mix(0.,-.030,wink)*(-arch*.0), loL=mix(-.060,-.018,wink)*arch+uMouth*.012*arch;
  float open=max(e.y-upL,loL-e.y); float lid=smax(length(e)-(R+.0085),-open,.006); r=U(r,vec2(lid*.85,4.));
  float lx=length(vec2(max(abs(e.y-upL)-.004,0.),length(e)-R-.0095))-mix(.0065,.0085,LONG?1.:0.); lx=max(lx,max(abs(e.x)-.090,-e.z)); r=U(r,vec2(lx*.8,5.));
  float bt=BEARD?.021:.0145; vec2 b2=vec2(s.x-.155,h.y-(.172+.022*uMouth)-uWink*.0); b2.y+=2.2*b2.x*b2.x-.10*b2.x*-1.; float taper=bt*(1.-.45*smoothstep(-.02,.10,b2.x));
  float br=length(vec2(max(abs(b2.x)-.075,0.),length(vec2(b2.y,f0-.003))*1.))-taper; r=U(r,vec2(max(br,-h.z)*.8,5.5));
  float hair=9.;
  if(CURLY){
    float bound=length((h-vec3(0.,.10,-.08))/vec3(1.,1.05,1.))-.74;
    if(bound>.12) hair=bound; else {
      hair=ell(h-vec3(0.,.12,-.07),vec3(.43,.42,.40));
      hair=smax(hair,-ell(h-vec3(0.,-.10,.42),vec3(.335,.36,.36)),.05);
      for(int i=0;i<56;i++){ vec3 q=h-uCurl[i].xyz; hair=smin(hair,length(q)-uCurl[i].w,.030); }
    }
  } else if(BEARD){
    hair=ell(h-vec3(0.,.125,-.045),vec3(.428,.405,.415)); hair=smax(hair,-ell(h-vec3(0.,-.115,.30),vec3(.375,.375,.42)),.03); hair=smax(hair,-(h.y+.02+.4*h.z),.05); hair=smax(hair,h.z-.045-1.5*max(h.y-.13,0.),.04);
    float q=ell(h-vec3(.03,.435,.16),vec3(.31,.135,.235)); q=smin(q,ell(h-vec3(-.13,.47,.21),vec3(.19,.115,.16)),.10); q=smin(q,ell(h-vec3(.19,.43,.13),vec3(.17,.12,.19)),.10); hair=smin(hair,q,.09);
    hair+=.0065*sin(h.x*19.+h.z*10.+2.*sin(h.y*7.))*smoothstep(.28,.45,h.y);
    float bd=f0-.030; float cut=-.150+.30*smoothstep(.20,.40,s.x); bd=smax(bd,h.y-cut,.035); bd=smax(bd,-(m-.017),.012); bd=smax(bd,-(h.z+.03),.05);
    bd=smax(bd,-ell(h-vec3(0.,-.09,.43),vec3(.075,.056,.1)),.02); bd+=.0030*sin(h.x*38.+2.*sin(h.y*21.))*sin(h.y*30.); r=U(r,vec2(bd*.85,6.5));
  } else {
    hair=ell(h-vec3(0.,.115,-.06),vec3(.455,.435,.425)); hair=smin(hair,ell(h-vec3(0.,-.16,-.17),vec3(.43,.47,.29)),.18);
    hair=smin(hair,ell(s-vec3(.385,-.22,.035),vec3(.135,.42,.165)),.12); hair=smin(hair,ell(s-vec3(.375,-.56,.09),vec3(.155,.16,.15)),.12);
    vec3 q=h-vec3(-.09,-.075,.40); q.xy=rot(-.16)*q.xy; hair=smax(hair,-ell(q,vec3(.335,.365,.42)),.05);
    vec3 g=h-vec3(.16,.33,.27); g.xy=rot(-.62)*g.xy; hair=smin(hair,ell(g,vec3(.27,.105,.135)),.06);
    float a=atan(h.x+.10,h.z+.10); hair+=.0036*sin(a*17.+h.y*4.);
  }
  r=U(r,vec2(hair*.86,6.));
  if(CURLY){ vec3 k=h-vec3(0.,.03,-.03); float arc=length(vec2(length(k.xy*vec2(1.,.94))-.60,max(abs(k.z)-.020,0.)))-.020; arc=max(arc,-k.y); r=U(r,vec2(arc,7.));
    vec3 c=s-vec3(.555,-.01,-.02); c.xy=rot(.10)*c.xy; float cup=length(vec2(max(length(c.yz)-.095,0.),max(abs(c.x)-.030,0.)))-.028; r=U(r,vec2(cup,7.));
    float pad=length(vec2(max(length(c.yz)-.085,0.),max(abs(c.x+.060)-.012,0.)))-.026; r=U(r,vec2(pad,8.)); float dot2=max(length(c.yz)-.045,abs(c.x-.058)-.006)-.003; r=U(r,vec2(dot2,8.5)); }
  if(BEARD){ vec2 g=vec2(s.x-.158,h.y-.022); float g2=length(max(abs(g)-vec2(.070,.052),0.))-.052; float gl=length(vec2(g2,h.z-.440+.45*s.x*s.x))-.0125; r=U(r,vec2(gl*.9,8.));
    r=U(r,vec2(cap(s,vec3(.0,.045,.448),vec3(.045,.040,.445),.0105),8.)); r=U(r,vec2(cap(s,vec3(.270,.045,.405),vec3(.425,.030,.0),.0105),8.)); }
  if(LONG){ r=U(r,vec2(length(s-vec3(.418,-.145,.045))-.024,9.)); }
  vec3 q=vec3(abs(p.x),p.yz); float t=ell(p-vec3(0.,-.98,-.03),vec3(.47,.62,.29)); t=smin(t,ell(q-vec3(.36,-.70,-.05),vec3(.215,.215,.205)),.16); t=smin(t,cap(q,vec3(.45,-.76,-.03),vec3(.55,-1.5,.06),.150),.09);
  if(CURLY){ vec3 g=p-vec3(0.,-.335,-.05); g.yz=rot(-.22)*g.yz; float hood=length(vec2(length(g.xz*vec2(1.,1.08))-.235,g.y*.80))-.088; t=smin(t,hood,.05); r=U(r,vec2(t,10.));
    r=U(r,vec2(cap(q,vec3(.095,-.43,.262),vec3(.112,-.66,.292),.0105),12.5)); r=U(r,vec2(cap(q,vec3(.112,-.66,.292),vec3(.113,-.70,.296),.0145),12.5)); }
  else if(BEARD){ float nk=length(vec2(length((p-vec3(0.,-.395,-.03)).xz)-.165,(p.y+.395)*.8))-.028; t=smin(t,nk,.03); r=U(r,vec2(t,10.));
    float jk=smin(t-.030,ell(q-vec3(.17,-.42,.06),vec3(.11,.085,.13)),.06); jk=smax(jk,p.z>-.05?.085+.12*smoothstep(-.4,-.95,p.y)-q.x:-.2,.02); r=U(r,vec2(jk*.8,10.5)); }
  else { float col=length(vec2(length((p-vec3(0.,-.375,-.03)).xz)-.170,(p.y+.375)*.55))-.034; t=smin(t,col,.035); r=U(r,vec2(t,10.)); }
  return r;
}
vec3 nrm(vec3 p){ vec2 e=vec2(.0009,0.); return normalize(vec3(map(p+e.xyy).x-map(p-e.xyy).x,map(p+e.yxy).x-map(p-e.yxy).x,map(p+e.yyx).x-map(p-e.yyx).x)); }
float shadow(vec3 o,vec3 d){ float r=1.,t=.02; for(int i=0;i<34;i++){ float h=map(o+d*t).x; r=min(r,7.*h/t); t+=clamp(h,.014,.11); if(r<.01||t>1.8)break; } r=clamp(r,0.,1.); return r*r*(3.-2.*r); }
float ao(vec3 p,vec3 n){ float s=0.,w=1.; for(int i=1;i<6;i++){ float d=.042*float(i); s+=(d-map(p+n*d).x)*w; w*=.68; } return clamp(1.-1.9*s,0.,1.); }
vec3 env(vec3 d){ vec3 c=mix(vec3(.16,.13,.16),vec3(.55,.62,.75),smoothstep(-.4,.9,d.y)); c+=vec3(2.6,2.45,2.2)*smoothstep(.86,.95,dot(d,normalize(vec3(-.6*uKey,.62,.65)))); c+=vec3(1.5,1.0,.6)*smoothstep(.80,.96,dot(d,normalize(vec3(.95*uKey,.15,.10)))); return c; }
void main(){
  vec4 acc=vec4(0.);
  for(int a=0;a<9;a++){
    float fa=float(a); vec2 o=(vec2(mod(fa,3.),floor(fa/3.))+.5)/3.-.5; vec2 uv=(gl_FragCoord.xy+o-.5*uRes)/uRes.y;
    vec3 ro=vec3(0.,.02,5.2),rd=normalize(vec3(uv.x,uv.y+.004,-2.55));
    float t=4.; vec2 h=vec2(1.,0.); bool hit=false; for(int i=0;i<150;i++){ h=map(ro+rd*t); if(h.x<.0005){hit=true;break;} t+=h.x*.75; if(t>6.6)break; }
    if(!hit) continue;
    vec3 p=ro+rd*t,n=nrm(p),v=-rd,hh=head(p); float id=h.y,sh1=0.,rough=.5,spec=.22,sss=0.,coat=0.; vec3 alb,emi=vec3(0.);
    vec3 sk=CURLY?vec3(.56,.285,.165):BEARD?vec3(.70,.40,.26):vec3(.40,.185,.10); vec3 hc=CURLY?vec3(.060,.026,.017):BEARD?vec3(.10,.042,.018):vec3(.020,.013,.013);
    vec2 ck=vec2(abs(hh.x)-.205,hh.y+.125);
    if(id<1.2||(id>3.5&&id<4.5)){ alb=sk; alb=mix(alb,sk*vec3(1.22,.66,.60),exp(-dot(ck,ck)*70.)*.62*smoothstep(.0,.2,hh.z)); alb=mix(alb,sk*vec3(1.15,.74,.68),exp(-dot(hh-vec3(0.,-.09,.45),hh-vec3(0.,-.09,.45))*160.)*.5); sss=1.; if(id>3.5) alb*=.93; }
    else if(id<2.5){ alb=BEARD?sk*vec3(.92,.58,.55):CURLY?vec3(.60,.17,.15):vec3(.50,.07,.11); spec=.5; rough=.3; sss=.5; }
    else if(id<3.5){ float sd=sign(hh.x); vec2 e=vec2(hh.x-sd*.152,hh.y-.030)-uGaze-vec2(-sd*.007,0.); float d=length(e); vec3 ir=CURLY?vec3(.20,.085,.03):BEARD?vec3(.07,.19,.24):vec3(.11,.045,.02);
      alb=vec3(.86,.85,.84); vec3 iris=mix(ir*2.3,ir*.55,smoothstep(.022,.050,d)+.35*smoothstep(-.01,.03,e.y)); alb=mix(alb,iris,smoothstep(.0535,.0505,d)); alb=mix(alb,vec3(.006),smoothstep(.0285,.0262,d)); spec=.0; coat=.9;
      emi+=vec3(1.05)*smoothstep(.0155,.0135,length(e-vec2(-.019*uKey,.021)))+vec3(.42)*smoothstep(.009,.007,length(e-vec2(.018*uKey,-.020))); }
    else if(id<5.2){ alb=vec3(.012,.008,.008); }
    else if(id<5.8){ alb=hc*1.05; spec=.1; }
    else if(id<6.2){ float st=.5+.5*sin(atan(hh.x+.1,hh.z+.1)*90.+hh.y*14.); alb=hc*(LONG?mix(.8,1.35,st):1.15); spec=.55; rough=.36; }
    else if(id<6.8){ alb=hc*1.25; spec=.12; }
    else if(id<7.5){ alb=vec3(.86,.85,.83); spec=.5; rough=.25; coat=.25; }
    else if(id<8.2){ alb=BEARD?vec3(.018):vec3(.09,.085,.09); spec=.6; rough=.25; coat=.35; }
    else if(id<8.8){ alb=vec3(.95,.33,.0); coat=.3; }
    else if(id<9.2){ alb=vec3(.95,.62,.18); spec=1.4; rough=.2; coat=.6; }
    else if(id<9.8){ alb=vec3(.55,.02,.05); }
    else if(id<10.2){ alb=CURLY?vec3(.92,.29,.012):BEARD?vec3(.82,.80,.76):vec3(.04,.34,.31); float k=sin((p.x+p.y*.2)*330.)*sin(p.y*330.); alb*=.965+.035*k; spec=.06; sss=.25; }
    else if(id<10.8){ alb=vec3(.045,.17,.21); alb*=.95+.05*sin((p.x+p.y)*400.); spec=.10; sss=.1; }
    else if(id<11.5){ alb=vec3(.20,.018,.022); }
    else if(id<12.2){ alb=vec3(.93,.91,.87); spec=.5; rough=.2; coat=.2; }
    else if(id<12.8){ alb=vec3(.92,.90,.86); }
    else { alb=vec3(.72,.17,.18); spec=.4; }
    float j1=hash(gl_FragCoord.xy+fa*7.1+uSeed)-.5,j2=hash(gl_FragCoord.yx+fa*3.7+uSeed)-.5;
    vec3 L=normalize(vec3(-.62*uKey+j1*.30,.72+j2*.30,.95)),F=normalize(vec3(.85*uKey,.12,.75)),R1=normalize(vec3(.95*uKey,.38,-.62)),R2=normalize(vec3(-.95*uKey,.30,-.70));
    float oc=ao(p,n),sh=shadow(p+n*.005,L),nl=dot(n,L); vec3 wr=mix(vec3(0.),vec3(.42,.20,.12),sss); vec3 dif=clamp((nl+wr)/(1.+wr),0.,1.); vec3 shc=mix(vec3(sh),vec3(pow(sh,.62),pow(sh,.90),sh),sss);
    vec3 c=alb*(vec3(1.62,1.48,1.33)*dif*mix(vec3(.10),vec3(1.),shc)+vec3(.27,.26,.32)*clamp(dot(n,F)*.6+.4,0.,1.)*oc+vec3(.27,.32,.43)*(.5+.5*n.y)*oc+vec3(.34,.17,.09)*(.5-.5*n.y)*oc);
    c*=mix(vec3(1.),vec3(1.,.93,.90),sss*(1.-oc));
    float fr=pow(1.-clamp(dot(n,v),0.,1.),3.2); vec3 hv=normalize(L+v); float pw=mix(130.,14.,rough);
    c+=spec*vec3(1.,.96,.9)*pow(clamp(dot(n,hv),0.,1.),pw)*sh*.62;
    if(id>5.9&&id<6.2){ vec3 T=normalize(cross(n,vec3(n.z,.15,-n.x))+vec3(0.,.001,0.)); float th=dot(T,hv); c+=hc*9.*pow(sqrt(max(0.,1.-th*th)),42.)*clamp(nl+.3,0.,1.)*mix(.3,1.,sh)*.55; }
    c+=vec3(1.,.62,.30)*(clamp(dot(n,R1),0.,1.)*1.5+.10)*fr*1.35*(.35+.65*oc)*mix(.35,1.,min(1.,dot(alb,vec3(1.)))); c+=vec3(.50,.62,1.)*clamp(dot(n,R2),0.,1.)*fr*1.25*oc*mix(.35,1.,min(1.,dot(alb,vec3(1.))));
    if(coat>0.) c+=env(reflect(rd,n))*coat*mix(.035,.7,pow(1.-clamp(dot(n,v),0.,1.),4.));
    c+=emi; c=(c*(1.+c*.06))/(1.+c*.50)*1.16; c=pow(max(c,0.),vec3(.4545)); float g=dot(c,vec3(.3,.59,.11)); c=mix(vec3(g),c,1.13); acc+=vec4(clamp(c,0.,1.),1.);
  }
  gl_FragColor=vec4(acc.rgb/max(acc.a,1.),acc.a/9.);
}`;

/** Curl positions: evenly spread over the head, with none in front of the face. */
export function curls() {
  const out = [];
  const rnd = (i) => { const x = Math.sin(i * 91.7) * 4375.5; return x - Math.floor(x); };
  const N = 92;
  for (let i = 0; i < N; i++) {
    const y = 1 - (2 * (i + 0.5)) / N, a = i * 2.39996, r = Math.sqrt(1 - y * y);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (y < -0.72 || (z > 0.18 && y < 0.50 && Math.abs(x) < 0.90) || (z > 0.55 && y < 0.60)) continue;
    const wide = 1 + 0.10 * Math.max(0, -y);
    out.push([x * 0.455 * wide, 0.10 + y * 0.46, -0.07 + z * 0.43, 0.105 + rnd(i) * 0.035]);
  }
  while (out.length < 56) out.push([0, 0.1, -0.2, 0.05]);
  return out.slice(0, 56).flat();
}
