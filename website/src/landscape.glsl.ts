/**
 * The landscape seen through every viewfinder on the page: sun, layered ridges, mist and a lake.
 * The hero runs it live; tools/bake.mjs saves still pictures of it for everything else.
 * uMood: 0 golden hour, 1 night, 2 clear day, 3 pink dawn.
 */
export const LANDSCAPE = /* glsl */ `
precision highp float;
uniform vec2 uRes; uniform float uTime; uniform float uMood; uniform vec2 uShift;
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<6;i++){ s+=a*noise(p); p=mat2(1.6,1.2,-1.2,1.6)*p; a*=.5; } return s; }
float ridged(float x,float seed){ float a=.5,s=0.,f=1.; for(int i=0;i<7;i++){ float n=noise(vec2(x*f+seed,seed*1.7)); s+=a*(1.-abs(n*2.-1.)); a*=.48; f*=2.07; } return s; }
struct Pal{ vec3 top,mid,low,sun,far,near,water; float stars; };
Pal pal(float m){
  if(m<.5) return Pal(vec3(.055,.10,.21),vec3(.50,.26,.27),vec3(1.,.52,.17),vec3(1.,.80,.46),vec3(.66,.33,.25),vec3(.018,.026,.042),vec3(.05,.07,.12),0.);
  if(m<1.5) return Pal(vec3(.006,.012,.035),vec3(.025,.055,.125),vec3(.09,.17,.29),vec3(.82,.90,1.),vec3(.07,.13,.23),vec3(.004,.008,.016),vec3(.01,.02,.05),1.);
  if(m<2.5) return Pal(vec3(.10,.32,.66),vec3(.38,.62,.86),vec3(.80,.89,.94),vec3(1.,.98,.92),vec3(.52,.68,.80),vec3(.07,.17,.13),vec3(.07,.24,.36),0.);
  return Pal(vec3(.16,.17,.40),vec3(.66,.38,.56),vec3(1.,.70,.60),vec3(1.,.88,.80),vec3(.62,.42,.56),vec3(.05,.05,.12),vec3(.16,.12,.28),0.);
}
vec3 sky(vec2 p,Pal c,vec2 sun){
  float h=clamp(p.y,0.,1.);
  vec3 col=mix(c.low,c.mid,smoothstep(0.,.30,h)); col=mix(col,c.top,smoothstep(.18,.80,h));
  float d=length((p-sun)*vec2(1.,1.12));
  col+=c.sun*(.55*exp(-d*5.)+.35*exp(-d*14.))*(uMood>.5&&uMood<1.5?.35:1.);
  float r=uMood>.5&&uMood<1.5?.035:.05;
  col=mix(col,c.sun*1.25,smoothstep(r,r-.004,d));
  float cl=fbm(vec2(p.x*1.5+uTime*.012,p.y*6.5-uTime*.004)+2.);
  float cl2=fbm(vec2(p.x*3.+uTime*.02,p.y*13.)+7.);
  float mask=smoothstep(.46,.80,cl*.72+cl2*.32)*smoothstep(.03,.24,h);
  vec3 lit=mix(c.mid*.72,c.sun,exp(-d*2.4)*.85);
  col=mix(col,lit,mask*.62);
  if(c.stars>.5){ vec2 g=p*95.; vec2 id=floor(g); float s=hash(id); vec2 o=fract(g)-.5-(vec2(hash(id+3.),hash(id+9.))-.5)*.6;
    float tw=.65+.35*sin(uTime*1.7+s*60.);
    col+=vec3(.85,.92,1.)*smoothstep(.13,.0,length(o))*step(.915,s)*tw*smoothstep(.08,.45,h)*(1.-mask);
    float mw=fbm(vec2((p.x+p.y*.7)*2.2,p.y*3.)); float band=exp(-pow((p.x*.65-p.y+.52)*3.6,2.));
    col+=vec3(.16,.20,.34)*band*mw*.95*smoothstep(.1,.5,h); }
  return col;
}
vec3 land(vec2 p,Pal c,vec2 sun){
  vec3 col=sky(p,c,sun);
  for(int i=0;i<5;i++){
    float k=float(i)/4.; float seed=3.1+float(i)*7.3;
    float par=uShift.x*(.02+.11*k*k);
    float base=mix(.215,-.055,pow(k,.85));
    float amp=mix(.27,.15,k);
    float y=base+amp*(ridged((p.x+par)*(1.15+k*1.1)+seed,seed)-.42);
    y-=.10*(1.-k)*exp(-pow((p.x-sun.x)*2.6,2.));
    if(i>=3){ float tx=(p.x+par)*(i==3?95.:58.); float t=abs(fract(tx)-.5); float hh=hash(vec2(floor(tx),seed)); y+=(i==3?.016:.032)*(.35+hh)*(1.-t*2.)*step(.22,hh); }
    float edge=1.6/uRes.y; float m=smoothstep(edge,-edge,p.y-y);
    float d=length(p-sun);
    vec3 rock=mix(c.far,c.near,pow(k,.42));
    float tex=fbm(vec2(p.x*9.+seed,p.y*20.))*.5+fbm(vec2(p.x*30.,p.y*46.+seed))*.22;
    rock*=.74+tex*.62;
    float rim=smoothstep(.022,.0,y-p.y)*exp(-d*2.6);
    rock+=c.sun*rim*.55*(1.-k*.5);
    float haze=smoothstep(.15,-.03,p.y-base+.10)*(1.-k);
    rock=mix(rock,mix(c.low,c.sun,.25)*.82,haze*.40);
    col=mix(col,rock,m);
  }
  return col;
}
void main(){
  vec2 uv=gl_FragCoord.xy/uRes; float asp=uRes.x/uRes.y;
  vec2 p=vec2((uv.x-.5)*asp,uv.y); p+=uShift*vec2(.0,.012);
  Pal c=pal(uMood); vec2 sun=uMood>.5&&uMood<1.5?vec2(.13,.50):(uMood>1.5&&uMood<2.5?vec2(.24,.56):vec2(.03,.245));
  float shore=.335; vec3 col;
  if(p.y>shore) col=land(vec2(p.x,p.y-shore),c,sun);
  else{
    float dep=(shore-p.y)/shore; float z=1./(dep+.045);
    float w=(fbm(vec2(p.x*z*2.1,z*2.4+uTime*.32))-.5)+.5*(fbm(vec2(p.x*z*5.2-uTime*.12,z*7.+uTime*.6))-.5);
    vec2 q=vec2(p.x+w*.040*(.3+dep),(shore-p.y)*1.02+w*.085*(.12+dep));
    vec3 r=land(vec2(q.x,max(q.y,.001)),c,sun);
    col=mix(r*.80,c.water,.18+.42*dep);
    float gl=smoothstep(.13,.42,w)*exp(-abs(p.x-sun.x)*(8.-4.5*dep));
    col+=c.sun*gl*.75*(1.-dep*.45);
    col+=c.low*.20*smoothstep(.055,.0,dep);
    float sh=.035+.05*fbm(vec2(p.x*3.2,4.))+.035*smoothstep(.15,.75,abs(p.x+.05));
    float rk=smoothstep(.003,-.003,p.y-sh-.016*fbm(vec2(p.x*24.,1.)));
    col=mix(col,c.near*(.5+fbm(p*40.)),rk);
  }
  col=col/(1.+col*.20)*1.13; col=pow(max(col,0.),vec3(1.10));
  col+=(hash(gl_FragCoord.xy+fract(uTime)*91.)-.5)*.022;
  gl_FragColor=vec4(col,1.);
}`;

export const VERTEX = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';

/** Compiles a full-screen shader. Returns null when the browser has no WebGL, so the still picture stays. */
export function makeShader(canvas: HTMLCanvasElement, fragment: string, keep = false) {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: false, antialias: false, preserveDrawingBuffer: keep });
  if (!gl) return null;
  const prog = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.error(gl.getShaderInfoLog(s));
      return null;
    }
    gl.attachShader(prog, s);
  }
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(prog, 0, 'a');
  gl.vertexAttribPointer(gl.getAttribLocation(prog, 'a'), 2, gl.FLOAT, false, 0, 0);
  const at = (n: string) => gl.getUniformLocation(prog, n);
  return {
    gl,
    prog,
    draw(u: Record<string, number | number[]>) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(at('uRes'), canvas.width, canvas.height);
      for (const [k, v] of Object.entries(u)) Array.isArray(v) ? gl.uniform2f(at(k), v[0], v[1]) : gl.uniform1f(at(k), v);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
