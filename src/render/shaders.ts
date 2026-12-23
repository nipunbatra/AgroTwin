export const COMMON = /* glsl */`
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec2 h22(vec2 p){ float n=h21(p); return vec2(n,h21(p+n+7.1)); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fb(vec2 p){ return .5*vn(p)+.3*vn(p*2.1+3.7)+.2*vn(p*4.3+9.1); }
vec3 dec(vec3 c){ return c*c*.6; }
`;
/** Ground: one displaced sheet whose colour, relief and gloss all come from the state textures. */
export const GROUND_VERT_PARS = /* glsl */`
uniform sampler2D tC,tB; uniform vec3 uEye,uCen; uniform float uFar,uNear0,uNear1,uDisp; varying vec2 vW; varying float vLift;
`;
export const GROUND_VERT = /* glsl */`
vec3 transformed=vec3(position); vW=position.xz; vLift=0.;
{ vec2 uv0=(position.xz+360.)/720.; if(uDisp>.5&&uv0.x>0.&&uv0.x<1.&&uv0.y>0.&&uv0.y<1.){ vec4 c=texture2D(tC,uv0); float cv=texture2D(tB,uv0).a; float d=distance(position.xz,uCen.xz)+uCen.y; float k=smoothstep(uNear0,uNear1,d);
 float hh=c.r*3.*smoothstep(.12,.7,cv)*.9; vLift=k*step(.02,hh); transformed.y+=hh*k; } }
`;
export const GROUND_FRAG_PARS = /* glsl */`
uniform sampler2D tA,tB,tC,tD,tE; uniform vec3 uEye,uCen,uSky,uSunDir; uniform float uFar,uTheta,uTime,uNear0,uNear1,uBright; uniform vec4 uSel; uniform float uSelOn; varying vec2 vW; varying float vLift; float gWat; float gBump;
${COMMON}
`;
export const GROUND_FRAG = /* glsl */`
{ vec2 uv0=(vW+360.)/720.; vec4 A=texture2D(tA,uv0),B=texture2D(tB,uv0),C=texture2D(tC,uv0),E=texture2D(tE,uv0); vec4 D=texture2D(tD,(floor(clamp(uv0,0.,1.)*720.)+.5)/720.);
 float dist=distance(vec3(vW.x,0.,vW.y),uEye); float near=1.-smoothstep(12.,60.,dist), mid=1.-smoothstep(60.,420.,dist);
 float ct=cos(uTheta),st=sin(uTheta); vec2 q=vec2(vW.x*ct+vW.y*st,-vW.x*st+vW.y*ct); float across=D.g>.5?q.x:q.y, along=D.g>.5?q.y:q.x;
 vec3 s=dec(A.rgb); float res=C.a, chr=D.a, wat=A.a, fur=C.g*8.;
 // soil: furrows, clods and grain
 float f1=sin(across*6.2832/.34+vn(vW*.7)*1.2), cl=fb(vW*3.4), gr=vn(vW*26.); float am=clamp(fur/5.,0.,1.);
 float pass=sin(across*6.2832/2.1+vn(vW*.2)*.8)*.5+.5; 
 float soilT=1.+near*(am*.20*f1+(cl-.5)*.62+(gr-.5)*.28)+mid*(am*.14*(pass-.5)+(fb(vW*.55)-.5)*.22);
 // straw: anisotropic fibres
 vec2 r1=vec2(vW.x*.8+vW.y*.6,-vW.x*.6+vW.y*.8), r2=vec2(vW.x*.5-vW.y*.87,vW.x*.87+vW.y*.5); float fib=max(vn(r1*vec2(5.,64.)),vn(r2*vec2(5.5,58.)+4.)); fib=max(fib,vn(vec2(along*4.,across*50.))*.96);
 float strawT=mix(1.,mix(.5,1.5,smoothstep(.38,.92,fib)),near)*(1.+mid*(fb(vec2(along*.12,across*1.4))-.5)*.35);
 vec3 col=s*mix(soilT,strawT,clamp(res*1.1,0.,1.));
 // char is patchy at sub-metre scale
 if(chr>.02){ float m=fb(vW*1.7)+.35*(vn(vW*9.)-.5); col*=mix(1.,mix(.55,1.55,smoothstep(.35,.72,m)),mix(.35,1.,near)*chr*(1.-.6*chr)*1.6); }
 // canopy where the displaced sheet stands in for plants
 float cov=B.a, k=uFar>.5?1.:smoothstep(uNear0,uNear1,distance(vW,uCen.xz)+uCen.y); vec3 can=dec(B.rgb); float cn=fb(vW*vec2(1.3,1.3)); float rows=sin(across*6.2832/.9+vn(vW*.5)*1.5)*.5+.5;
 float gapd=mix(1.,.72+.56*cn,clamp(1.3-dist*.0016,0.,1.)); can*=gapd*(1.+(rows-.5)*.18*(1.-smoothstep(20.,140.,dist))); float covk=clamp(cov*(1.+.5*(cn-.5)*(1.-cov)*2.),0.,1.);
 float grass=(D.r<.01&&cov>.02&&D.b<.02&&res<.4)?1.:0.; covk*=mix(k,1.,grass*.85); covk=mix(covk,covk*.75,(1.-k)*0.);
 // ground under a near canopy is shaded by it
 col*=1.-.55*cov*(1.-k)*(1.-grass);
 col=mix(col,can,covk); gWat=wat*(1.-covk)*(1.-smoothstep(.0,.9,cov)*.5);
 col*=uBright; diffuseColor.rgb=col;
 gBump=(near*(am*.035*f1+(cl-.5)*.05+res*(fib-.5)*.05))*(1.-wat)*(1.-covk);
 if(uSelOn>.5){ /* selection outline is a mesh */ } }
`;
export const GROUND_NORMAL = /* glsl */`
{ vec3 px=dFdx(-vViewPosition), py=dFdy(-vViewPosition); float hx=dFdx(gBump), hy=dFdy(gBump); vec3 r1=cross(py,normal), r2=cross(normal,px); float det=dot(px,r1); vec3 g=sign(det)*(hx*r1+hy*r2); normal=normalize(abs(det)*normal-g*1.0); }
`;
export const GROUND_OUT = /* glsl */`
{ if(gWat>.02){ vec3 V=normalize(uEye-vec3(vW.x,0.,vW.y)); float t=uTime*.6; vec2 rp=vec2(vn(vW*2.2+t)-vn(vW*2.2+vec2(.3,0.)+t),vn(vW*2.2-t)-vn(vW*2.2+vec2(0.,.3)-t))*.10; vec3 Nw=normalize(vec3(rp.x,1.,rp.y)); float F=.03+.97*pow(1.-max(dot(Nw,V),0.),5.); vec3 R=reflect(-V,Nw); float sp=pow(max(dot(R,uSunDir),0.),420.)*5.; vec3 sk=uSky*(.75+.35*smoothstep(0.,.5,R.y)); outgoingLight=mix(outgoingLight,outgoingLight*(1.-F)+sk*F+vec3(1.,.93,.8)*sp,clamp(gWat*1.15,0.,1.)); } }
`;
/** Plants: camera-centred lattice; every instance reads crop, height and colour from the state textures. */
export const PLANT_PARS = /* glsl */`
attribute vec2 iOff; attribute vec4 aB; uniform sampler2D tA,tB,tC,tD,tE; uniform vec3 uEye; uniform float uTheta,uTime,uStep,uR0,uR1,uWind,uBright; varying vec3 vCol; varying float vAO;
${COMMON}
`;
/* aB: x tip parameter 0..1, y side -1..1, z random, w kind (0 leaf, 1 ear) ; position: root offset in tile (xz), y = relative height */
export const PLANT_VERT = /* glsl */`
vec3 transformed; { float ct=cos(uTheta),st=sin(uTheta); vec2 e=vec2(uEye.x*ct+uEye.z*st,-uEye.x*st+uEye.z*ct); vec2 cell=floor(e/uStep)+iOff; vec2 cq=(cell+.5)*uStep; vec2 cw=vec2(cq.x*ct-cq.y*st,cq.x*st+cq.y*ct);
 vec2 tl=(floor(clamp((cw+360.)/720.,0.,1.)*720.)+.5)/720.; vec4 D=texture2D(tD,tl); bool fv=D.g>.5; float rh=h21(cell+.5);
 vec2 lo=position.xz; if(rh>.5) lo.x=-lo.x; if(fract(rh*7.)>.5) lo.y=-lo.y; vec2 loc=fv?vec2(lo.y,lo.x):lo; vec2 rq=cq+loc; vec2 root=vec2(rq.x*ct-rq.y*st,rq.x*st+rq.y*ct); vec2 uv0=(root+360.)/720.;
 vec4 C=texture2D(tC,uv0),B=texture2D(tB,uv0),E=texture2D(tE,uv0),A=texture2D(tA,uv0); D=texture2D(tD,(floor(clamp(uv0,0.,1.)*720.)+.5)/720.);
 float hgt=C.r*3., crop=floor(D.r*255./20.+.5), sh=D.b*.5; float dE=distance(root,uEye.xz); float inside=step(0.,uv0.x)*step(uv0.x,1.)*step(0.,uv0.y)*step(uv0.y,1.);
 float t=aB.x, rnd=aB.z; bool stub=crop<.5&&sh>.03; float dens=stub?clamp(E.g*4./2.4,0.,1.):clamp(B.a*1.5+.12,0.,1.); float H=stub?sh*(.75+.5*rnd):hgt*(.72+.36*rnd); float on=step(rnd*.97,dens)*step(.028,H)*inside*step(uR0,dE)*(1.-step(uR1,dE)); float ear=E.r; if(aB.w>.5) on*=stub?0.:step(.12,ear);
 float ang=6.2832*fract(rnd*13.7+rh); vec2 dir=vec2(cos(ang),sin(ang)); float wheat=step(1.5,crop)*(1.-step(2.5,crop)), rice=step(.5,crop)*(1.-step(1.5,crop)); float tall=step(2.5,crop);
 float lean=stub?.10:mix(.30,.46,tall)*(1.+.25*rice); float dro=stub?0.:mix(.18,.38,tall)+ear*rice*.25; float y=H*position.y*(1.-dro*t*t*.8); vec2 off=dir*H*lean*(t*t*.75+t*.25)*position.y;
 float w=(stub?.0042:mix(.0065,.030,tall)*(aB.w>.5?1.05:1.))*(1.-t*(aB.w>.5?.15:.82))*(uStep>.8?2.6:1.35)*(.6+.4*min(1.,H/.4)); vec2 sd=vec2(-dir.y,dir.x);
 if(aB.w>.5){ y=H*(.86+.17*t*mix(1.,-.55,rice)); off=dir*H*(lean*.8+t*.14*(1.+rice)); }
 float gust=sin(uTime*1.7+root.x*.16+root.y*.11)+.5*sin(uTime*3.1+root.x*.4); off+=vec2(.8,.5)*gust*uWind*.012*H*t*(stub?0.:1.);
 transformed=vec3(root.x+off.x+sd.x*aB.y*w,y,root.y+off.y+sd.y*aB.y*w); if(on<.5) transformed=vec3(root.x,-5.,root.y);
 vec3 can=dec(B.rgb), sc=dec(A.rgb); vec3 leaf=can*(.85+.5*rnd)*mix(.62,1.25,t); vec3 gold=vec3(.40,.27,.095); if(aB.w>.5) leaf=mix(can*1.25,gold,clamp(ear*1.05-.05,0.,1.)*(.7+.3*ear)); if(stub) leaf=mix(sc*1.25,vec3(.34,.27,.14),.35*(1.-D.a))*(.8+.45*rnd)*mix(.8,1.12,t);
 vCol=leaf*uBright; vAO=mix(stub?.55:.30,1.,smoothstep(0.,.75,y/max(.05,H))); }
`;
export const STRAW_VERT = /* glsl */`
vec3 transformed; { float ct=cos(uTheta),st=sin(uTheta); vec2 e=vec2(uEye.x*ct+uEye.z*st,-uEye.x*st+uEye.z*ct); vec2 cell=floor(e/uStep)+iOff; vec2 cq=(cell+.5)*uStep; float rh=h21(cell+3.3); vec2 lo=position.xz; if(rh>.5) lo=lo.yx; if(fract(rh*9.)>.5) lo.x=-lo.x; vec2 rq=cq+lo; vec2 root=vec2(rq.x*ct-rq.y*st,rq.x*st+rq.y*ct); vec2 uv0=(root+360.)/720.; vec4 C=texture2D(tC,uv0),A=texture2D(tA,uv0),B=texture2D(tB,uv0); vec4 D=texture2D(tD,(floor(clamp(uv0,0.,1.)*720.)+.5)/720.);
 float rnd=aB.z, ang=6.2832*fract(rnd*17.3+rh), len=.10+.26*fract(rnd*31.); vec2 dir=vec2(cos(ang),sin(ang)), sd=vec2(-dir.y,dir.x); float dE=distance(root,uEye.xz); float on=step(rnd,C.a*1.02-.06)*(1.-step(uR1,dE))*(1.-step(.5,A.a))*step(0.,uv0.x)*step(uv0.x,1.)*step(0.,uv0.y)*step(uv0.y,1.);
 float pile=C.a*C.a*.055; float y=.006+pile*fract(rnd*57.)+(aB.x-.5)*(fract(rnd*91.)-.5)*.10+.02*C.a; transformed=vec3(root.x+dir.x*(aB.x-.5)*len+sd.x*aB.y*.0042,max(.004,y),root.y+dir.y*(aB.x-.5)*len+sd.y*aB.y*.0042); if(on<.5) transformed=vec3(root.x,-5.,root.y);
 vec3 sc=dec(A.rgb); vCol=mix(sc*(1.1+.5*rnd),vec3(.42,.335,.18)*(.7+.6*fract(rnd*71.)),.55*(1.-smoothstep(.05,.4,D.a)))*uBright; vAO=.7+.3*fract(rnd*57.); }
`;
export const SKY_VERT = `varying vec3 vD; void main(){ vD=normalize(position); vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }`;
export const SKY_FRAG = /* glsl */`
varying vec3 vD; uniform vec3 uSunDir,uZen,uHor,uSunCol; uniform float uCloud,uHaze,uTime,uSeed; ${COMMON}
void main(){ vec3 d=normalize(vD); float y=max(d.y,0.); vec3 c=mix(uHor,uZen,pow(smoothstep(0.,.75,y),.55)); float s=max(dot(d,uSunDir),0.); c+=uSunCol*(pow(s,900.)*8.*(1.-uCloud*.9)+pow(s,8.)*(.10+.30*uHaze)+pow(s,60.)*.22);
 if(d.y>.02){ vec2 p=d.xz/(d.y+.13)*1.6+uSeed; float n=fb(p+uTime*.004)+.45*fb(p*2.7-uTime*.003)-.22; float cv=smoothstep(.72-.55*uCloud,.98-.40*uCloud,n)*smoothstep(.02,.18,d.y); vec3 cc=mix(vec3(.93),vec3(.52,.55,.6),smoothstep(.5,1.,n)*uCloud)*(.35+.65*clamp(uSunDir.y*3.,0.,1.)); cc=mix(cc,uHor,.45*uHaze+.15); c=mix(c,cc,cv*(.92-.45*uHaze)); }
 gl_FragColor=vec4(c,1.); 
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;
export const FLAME_VERT = /* glsl */`attribute vec4 iP; varying vec2 vU; varying float vR; uniform float uTime; void main(){ vU=uv; vR=iP.w; vec3 r=normalize(vec3(viewMatrix[0][0],0.,viewMatrix[2][0])); float s=(1.1+1.5*fract(iP.w*13.))*clamp(distance(cameraPosition,iP.xyz)*.012+.55,.6,2.6); float h=s*(.85+.25*sin(uTime*7.+iP.w*40.)); vec3 w=iP.xyz+r*(position.x)*s*.95+vec3(0.,(position.y+.5)*h*1.5,0.); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`;
export const FLAME_FRAG = /* glsl */`varying vec2 vU; varying float vR; uniform float uTime; ${COMMON} void main(){ vec2 p=vec2((vU.x-.5)*2.,vU.y); float n=fb(vec2(p.x*2.2+vR*30.,p.y*2.4-uTime*2.6+vR*9.)); float w=(1.-p.y)*(.85-.3*p.y); float a=smoothstep(w,w*.25,abs(p.x+(n-.5)*.8*p.y))*smoothstep(1.02,.25,p.y+n*.55); if(a<.03) discard; vec3 c=mix(vec3(1.,.20,.02),vec3(1.,.72,.22),smoothstep(.15,.85,a*(1.15-p.y))); gl_FragColor=vec4(c*2.6*a,a*.85); }`;
export const SMOKE_VERT = /* glsl */`attribute vec4 iP; varying vec2 vU; varying float vA; varying float vR; uniform float uTime; uniform vec2 uDrift; uniform float uPow; void main(){ vU=uv; float life=26.; float a=fract(uTime/life+iP.w); vR=iP.w; float sz=1.6+a*a*20.+a*7.; vec3 c=iP.xyz+vec3(uDrift.x*a*life*1.25,1.+pow(a,.72)*24.,uDrift.y*a*life*1.25)+vec3(sin(iP.w*50.+a*6.),0.,cos(iP.w*70.+a*5.))*a*3.2; vA=smoothstep(0.,.05,a)*pow(1.-a,1.35)*uPow; vec3 r=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),u=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); gl_Position=projectionMatrix*viewMatrix*vec4(c+(r*position.x+u*position.y)*sz,1.); }`;
export const SMOKE_FRAG = /* glsl */`varying vec2 vU; varying float vA; varying float vR; uniform float uTime; uniform vec3 uCol; ${COMMON} void main(){ vec2 p=(vU-.5)*2.; float r=length(p); float n=fb(p*1.6+vR*40.+uTime*.05); float a=smoothstep(1.,.1,r+(n-.5)*.9)*vA; if(a<.004) discard; gl_FragColor=vec4(uCol*(.82+.4*n),a*.34); 
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;
