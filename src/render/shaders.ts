export const COMMON = /* glsl */`
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec2 h22(vec2 p){ float n=h21(p); return vec2(n,h21(p+n+7.1)); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fb(vec2 p){ return .5*vn(p)+.3*vn(p*2.1+3.7)+.2*vn(p*4.3+9.1); }
vec3 dec(vec3 c){ return c*c*.6; }
`;
/** Two rotated copies of a baked tile, mixed by slow noise, so that the repeat is not visible. */
const DETAIL = /* glsl */`
precision highp sampler2DArray; uniform sampler2DArray uTiles;
vec4 tile2(float l,vec2 p){ vec2 q=vec2(p.x*.8-p.y*.6,p.x*.6+p.y*.8)*.93+.37; float m=smoothstep(.36,.64,vn(p*.55+l*7.)); vec4 a=texture(uTiles,vec3(p,l)), b=texture(uTiles,vec3(q,l)); vec4 r=mix(a,b,m); r.gb=mix(a.gb,vec2(b.g*.8+b.b*.6-.2,-b.g*.6+b.b*.8+.4),m); return r; }
vec4 tile1(float l,vec2 p){ vec2 q=p*vec2(-1.,1.)*.97+vec2(.37,.11); float m=smoothstep(.40,.60,vn(p*.6+l*5.)); return mix(texture(uTiles,vec3(p,l)),texture(uTiles,vec3(q,l)),m); }
`;
/** Ground: one displaced sheet whose colour, relief and gloss all come from the state textures. */
export const GROUND_VERT_PARS = /* glsl */`
uniform sampler2D tC,tB; uniform vec3 uEye,uCen; uniform float uFar,uNear0,uNear1,uDisp; varying vec2 vW; varying float vLift; varying float vSteep;
`;
export const GROUND_VERT = /* glsl */`
vec3 transformed=vec3(position); vW=position.xz; vLift=0.; vSteep=0.;
{ vec2 uv0=(position.xz+360.)/720.; if(uDisp>.5&&uv0.x>0.&&uv0.x<1.&&uv0.y>0.&&uv0.y<1.){ vec4 c=texture2D(tC,uv0); float cv=texture2D(tB,uv0).a; float d=distance(position.xz,uCen.xz)+uCen.y; float k=smoothstep(uNear0,uNear1,d);
 float hh=c.r*3.*smoothstep(.12,.7,cv)*.92; float el=smoothstep(.16,.62,uEye.y/distance(uEye,vec3(position.x,0.,position.z)))*smoothstep(3.,9.,uEye.y); vSteep=el; vLift=hh*mix(mix(.5,.90,el),1.,k); transformed.y+=vLift; } }
`;
export const GROUND_FRAG_PARS = /* glsl */`
uniform sampler2D tA,tB,tC,tD,tE,tH; uniform float uDusk; vec4 gH; uniform vec3 uEye,uCen,uSky,uHorC,uSunDir; uniform float uFar,uTheta,uTime,uNear0,uNear1,uBright,uKind; varying vec2 vW; varying float vLift; varying float vSteep; float gWat; vec3 gN;
${COMMON}
${DETAIL}
`;
export const GROUND_FRAG = /* glsl */`
{ vec2 uv0=(vW+360.)/720.; vec4 A=texture2D(tA,uv0),B=texture2D(tB,uv0),C=texture2D(tC,uv0),E=texture2D(tE,uv0); vec4 D=texture2D(tD,(floor(clamp(uv0,0.,1.)*720.)+.5)/720.); { float hg=texture2D(tH,uv0).g; if(hg>.1&&D.a<.25) A.rgb=mix(A.rgb,vec3(.24,.23,.22),hg*.9); D.a=max(D.a,hg*.85); }
 { vec2 jt=(vec2(vn(vW*1.7),vn(vW*1.7+9.))-.5)*1.7+(vec2(vn(vW*6.),vn(vW*6.+5.))-.5)*.5; vec4 J=texture2D(tD,(floor(clamp(uv0+jt/720.,0.,1.)*720.)+.5)/720.); if(J.g==D.g&&J.r==D.r) D.a=J.a; }
 gH=(uFar>.5||uKind>.5||uv0.x<0.||uv0.y<0.||uv0.x>1.||uv0.y>1.)?vec4(0.):texture2D(tH,uv0+(vec2(vn(vW*1.9),vn(vW*1.9+7.))-.5)*1.2/720.); D.a=max(D.a,gH.g*.80); // the front runs ahead of the hourly state textures
 if(uKind>.5){ D=vec4(0.); C.a=0.; } // bunds and banks
 float dist=distance(vec3(vW.x,0.,vW.y),uEye), px=max(length(dFdx(vW)),length(dFdy(vW))); // metres per screen pixel
 float fine=1.-smoothstep(.012,.06,px), mid=1.-smoothstep(.10,.9,px), rowk=1.-smoothstep(.035,.11,px), ptch=1.-smoothstep(.10,.34,px);
 float ct=cos(uTheta),st=sin(uTheta); vec2 q=vec2(vW.x*ct+vW.y*st,-vW.x*st+vW.y*ct); float across=D.g>.5?q.x:q.y, along=D.g>.5?q.y:q.x; vec2 aq=vec2(along,across);
 vec3 s=dec(A.rgb); float res=C.a, chr=D.a, wat=A.a, fur=C.g*8., mo=C.b;
 // Soil: baked aggregates, drill or plough furrows, and slow tone variation between passes.
 vec4 so=tile2(0.,vW/1.6), s2=tile2(0.,vW/6.7+.3); float am=clamp(fur/5.,0.,1.); float f1=sin(across*6.2832/.30+vn(vW*.7)*1.3+vn(vW*3.)*.5);
 float lump=mix(.35,1.,am)*(1.-.45*mo); float soilT=mix(1.,so.r*2.,lump*mix(.45,1.,fine))*mix(1.,.55+.9*s2.r,.55*mid); soilT*=1.+rowk*am*.10*f1; float pass=sin(across*6.2832/2.1+vn(vW*.2)*.8); soilT*=1.+.05*am*pass*(1.-smoothstep(.5,3.,px));
 gN=vec3((so.g-.5)*1.5*lump*fine,1.,-(so.b-.5)*1.5*lump*fine)+vec3(D.g>.5?ct:-st,0.,D.g>.5?st:ct)*cos(across*6.2832/.30+vn(vW*.7)*1.3+vn(vW*3.)*.5)*.38*am*rowk;
 vec3 col=s*soilT;
 // Straw lies where its rank is below the simulated cover, so any amount shows whole stems.
 if(res>.01&&uKind<.5){ vec4 w=tile1(1.,aq/vec2(.62,.54)); float lk=1.-fine, sm0=mix(smoothstep(res+.05,res-.03,w.a),res,smoothstep(.0,1.,lk)); vec4 w2=tile1(1.,aq/vec2(6.3,5.1)+.2); float t=mix(1.,w.r*2.05,mix(.35,1.,fine))*mix(1.,.6+.8*w2.r,.6*mid);
  // The state colour is already the mixture; separate it into its two parts around the same mean.
  vec3 stc=s*mix(1.45,1.0,res)+vec3(.05,.035,.0)*(1.-chr)*(1.-res)*.6, bg=s*mix(1.,.55,res); col=mix(bg*soilT,stc*t,sm0); gN=mix(gN,vec3((w.g-.5)*1.3,1.,-(w.b-.5)*1.3),sm0*fine); }
 // Burned ground: charred stems, pale ash and unburned scraps below a metre in size.
 if(chr>.015){ vec4 w=tile1(1.,aq/.60+.5); float m=mix(.5,fb(vW*1.3),ptch)*.6+mix(.5,vn(vW*5.7),fine)*.2+vn(vW*.21)*.2; float ck=clamp(chr*1.25+(m-.5)*1.1*(1.-chr),0.,1.)*mid+chr*(1.-mid); vec3 ch=vec3(.034,.031,.029)*mix(1.,w.r*2.2,fine), as=vec3(.30,.285,.265)*(.7+.6*so.r); float av=smoothstep(.55,.85,mix(.5,vn(vW*2.3+4.),ptch)*.45+fb(vW*.23)*.65+E.a*.55)*(.25+E.a)*mid; vec3 un=vec3(.33,.25,.14)*w.r*2.; float us=(1.-smoothstep(.02,.10,w.a))*fine*.8;
  vec3 b=mix(mix(ch,as,clamp(av,0.,.8)),un,us*(1.-chr*.6)); col=mix(col,b*mix(1.,1.18,1.-chr),clamp(ck*1.05,0.,1.)*mix(.75,.96,mid)); }
 // Canopy: top view of a modelled crop, coloured by the state.
 float cov=B.a, k=uFar>.5?1.:smoothstep(uNear0,uNear1,distance(vW,uCen.xz)+uCen.y); vec3 can=dec(B.rgb); float crop=floor(D.r*255./20.+.5), grass=(crop<.5&&cov>.02&&D.b<.02&&res<.4)||uKind>.5?1.:0.;
 if(cov>.01){ float ear=E.r, lay=crop>2.5?5.:(ear>.35?(crop>1.5?4.:3.):2.); vec2 cq=grass>.5?vW/1.9:(crop>2.5?aq/3.2:aq/1.35); vec4 g=tile1(lay,cq), g2=tile1(lay,cq/4.7+.4); float cf=1.-smoothstep(.02,.10,px); float t=mix(1.,pow(g.r*2.,1.35)*.95,cf)*mix(1.,.55+.9*g2.r,.65*mid);
  vec3 lf=can*mix(vec3(1.),vec3(1.18,1.06,.80),(vn(vW*.33)-.5)*1.2*mid+.2)*t; if(grass<.5) lf*=mix(1.,mix(.94,1.06,smoothstep(.28,.72,fb(vW*.055+vn(vW*.21)*.5))),smoothstep(.02,.4,vLift)); lf=mix(lf,vec3(.285,.19,.07)*t*1.1,g.g*ear*.75*cf); float th=1.-cov; float ck=mix(cov,smoothstep(th-.16,th+.14,g.a*.9+.08),cf*(1.-smoothstep(.75,1.,cov)*.7)); if(grass>.5) ck=clamp(cov*1.5*mix(1.,smoothstep(.25,.7,mix(.5,vn(vW*1.1),ptch)*.7+g.a*.5),mid),0.,1.);
  // Between plant cards the sheet is the shaded inside of the canopy.
  float inner=(1.-k)*(1.-grass)*step(.02,vLift); lf*=1.-.42*inner*(1.-vSteep); col*=1.-.55*cov*(1.-grass); col=mix(col,lf,ck); gN=mix(gN,vec3(0.,1.,0.),ck); wat*=1.-ck*.9; }
 gWat=wat; diffuseColor.rgb=col*uBright; }
`;
export const GROUND_NORMAL = /* glsl */`
{ vec3 n0=inverseTransformDirection(normal,viewMatrix); if(n0.y<0.) n0=-n0; vec3 nn=normalize(vec3(n0.x+gN.x*(1.-gWat),n0.y,n0.z+gN.z*(1.-gWat))); normal=normalize((viewMatrix*vec4(nn,0.)).xyz); }
`;
export const GROUND_OUT = /* glsl */`
if(gH.r+gH.b>.01){ float px=max(length(dFdx(vW)),length(dFdy(vW))), fn=1.-smoothstep(.05,.5,px); float fk=.75+.25*sin(uTime*9.+vn(vW*2.)*20.); float br=mix(.6,smoothstep(.48,.80,vn(vW*3.3+uTime*.35)*.6+vn(vW*13.)*.4),fn);
 outgoingLight+=vec3(1.,.30,.045)*gH.r*br*fk*(1.3+1.5*uDusk); // burning fuel under the flames
 float em=smoothstep(.62,.80,vn(vW*7.+3.)*.6+vn(vW*23.)*.4)*fn+.10*(1.-fn); outgoingLight+=vec3(1.,.20,.03)*em*pow(gH.b,1.4)*(.35+.65*vn(vW*1.3+uTime*.5))*(.30+3.1*uDusk); } // embers
{ if(gWat>.02){ vec3 V=normalize(uEye-vec3(vW.x,vLift,vW.y)); float t=uTime*.6, dd=distance(uEye.xz,vW); float rs=.05/(1.+dd*.03); vec2 rp=vec2(vn(vW*3.1+t)-vn(vW*3.1+vec2(.3,0.)+t)+.5*(vn(vW*9.-t)-vn(vW*9.+vec2(.3,0.)-t)),vn(vW*3.1-t)-vn(vW*3.1+vec2(0.,.3)-t))*rs; vec3 Nw=normalize(vec3(rp.x,1.,rp.y)); float F=.025+.975*pow(1.-max(dot(Nw,V),0.),5.); vec3 R=reflect(-V,Nw); float sp=pow(max(dot(R,uSunDir),0.),900.)*9.; vec2 cp=R.xz/(R.y+.13)*1.6; float cl=smoothstep(.5,.8,fb(cp)); vec3 sk=mix(uHorC,uSky,smoothstep(0.,.55,R.y))+cl*.12; float tl=(.045+.05*vn(vec2(atan(R.z,R.x)*14.,2.)))*(1.-smoothstep(300.,700.,dd)); sk=mix(sk,vec3(.055,.075,.035),(1.-smoothstep(tl*.7,tl,R.y))*.8); outgoingLight=mix(outgoingLight,outgoingLight*(1.-F)+sk*F+vec3(1.,.93,.8)*sp,clamp(gWat*1.15,0.,1.)); } }
`;
/** Plants: camera-centred lattice; every instance reads crop, height and colour from the state textures. */
export const PLANT_PARS = /* glsl */`
attribute vec2 iOff; attribute vec4 aB; uniform sampler2D tA,tB,tC,tD,tE,tH; uniform vec3 uEye,uCam,uSunDir; uniform float uTheta,uTime,uStep,uR0,uR1,uWind,uBright; varying vec3 vCol; varying float vAO;
${COMMON}
`;
/* aB: x tip parameter 0..1, y side -1..1, z random, w kind (0 leaf, 1 ear) ; position: root offset in tile (xz), y = relative height */
export const PLANT_VERT = /* glsl */`
vec3 transformed; { float ct=cos(uTheta),st=sin(uTheta); vec2 e=vec2(uEye.x*ct+uEye.z*st,-uEye.x*st+uEye.z*ct); vec2 cell=floor(e/uStep)+iOff; vec2 cq=(cell+.5)*uStep; vec2 cw=vec2(cq.x*ct-cq.y*st,cq.x*st+cq.y*ct);
 vec2 tl=(floor(clamp((cw+360.)/720.,0.,1.)*720.)+.5)/720.; vec4 D=texture2D(tD,tl); bool fv=D.g>.5; float rh=h21(cell+.5);
 vec2 lo=position.xz; if(rh>.5) lo.x=-lo.x; if(fract(rh*7.)>.5) lo.y=-lo.y; vec2 loc=fv?vec2(lo.y,lo.x):lo; vec2 rq=cq+loc; vec2 root=vec2(rq.x*ct-rq.y*st,rq.x*st+rq.y*ct); vec2 uv0=(root+360.)/720.;
 vec4 C=texture2D(tC,uv0),B=texture2D(tB,uv0),E=texture2D(tE,uv0),A=texture2D(tA,uv0); D=texture2D(tD,(floor(clamp(uv0,0.,1.)*720.)+.5)/720.); { float hg=texture2D(tH,uv0).g; if(hg>.1&&D.a<.25) A.rgb=mix(A.rgb,vec3(.24,.23,.22),hg*.9); D.a=max(D.a,hg*.85); }
 float hgt=C.r*3., crop=floor(D.r*255./20.+.5), sh=D.b*.5; float dE=distance(root,uEye.xz); float inside=step(0.,uv0.x)*step(uv0.x,1.)*step(0.,uv0.y)*step(uv0.y,1.);
 float t=aB.x, rnd=aB.z; bool stub=crop<.5&&sh>.03; float dens=stub?clamp(E.g*4./2.4,0.,1.):clamp(B.a*1.5+.12,0.,1.); float H=stub?sh*(.7+.5*rnd):hgt*(.68+.34*rnd); float on=step(rnd*.97,dens)*step(.028,H)*inside*step(uR0,dE)*(1.-step(uR1,dE)); float ear=E.r; if(aB.w>.5) on*=stub?0.:step(.12,ear);
 float ang=6.2832*fract(rnd*13.7+rh); vec2 dir=vec2(cos(ang),sin(ang)); float wheat=step(1.5,crop)*(1.-step(2.5,crop)), rice=step(.5,crop)*(1.-step(1.5,crop)); float tall=step(2.5,crop);
 float lean=stub?.10:mix(.30,.46,tall)*(1.+.25*rice); float dro=stub?0.:mix(.18,.38,tall)+ear*rice*.25; float y=H*position.y*(1.-dro*t*t*.8); vec2 off=dir*H*lean*(t*t*.75+t*.25)*position.y;
 float w=(stub?.0036:mix(.0065,.030,tall)*(aB.w>.5?1.05:1.))*(1.-t*(aB.w>.5?.15:.82))*1.25*(.6+.4*min(1.,H/.4)); w=max(w,.00035*dE*(1.-t*.6)); vec2 sd=vec2(-dir.y,dir.x);
 if(aB.w>.5){ y=H*(.86+.17*t*mix(1.,-.55,rice)); off=dir*H*(lean*.8+t*.14*(1.+rice)); }
 float gust=sin(uTime*1.7+root.x*.16+root.y*.11)+.5*sin(uTime*3.1+root.x*.4); off+=vec2(.8,.5)*gust*uWind*.012*H*t*(stub?0.:1.);
 transformed=vec3(root.x+off.x+sd.x*aB.y*w,y,root.y+off.y+sd.y*aB.y*w); if(on<.5) transformed=vec3(root.x,-5.,root.y);
 vec3 can=dec(B.rgb), sc=dec(A.rgb); can*=vec3(.86+.34*fract(rnd*19.),1.,.8+.4*fract(rnd*23.)); float old=step(.80,fract(rnd*37.))*(1.-t*.4); vec3 leaf=can*(.72+.62*fract(rnd*5.3))*mix(.70,1.22,t); leaf=mix(leaf,vec3(.30,.225,.10),old*mix(.25,.75,ear)); vec3 gold=vec3(.30,.195,.072); if(aB.w>.5) leaf=mix(can*1.25,gold,clamp(ear*1.05-.05,0.,1.)*(.7+.3*ear)); if(stub) leaf=mix(sc*1.25,vec3(.36,.285,.155),.4*(1.-D.a))*(.7+.65*fract(rnd*5.3))*mix(.75,1.12,t);
 vec3 V=normalize(transformed-uCam); float tr=pow(max(dot(V,uSunDir),0.),3.)*(stub?.2:.9)*t; leaf*=1.+tr*vec3(1.2,1.35,.5);
 vCol=leaf*uBright; vAO=mix(stub?.42:.24,.92,smoothstep(0.,.9,y/max(.05,H))); }
`;
/** Cards: strips of path-traced canopy. aB: x along the strip 0..1, y height 0..1, z random, w 0 along rows, 1 across. */
export const CARD_PARS = PLANT_PARS + /* glsl */`varying vec3 vT; varying vec4 vK; varying float vD;
`;
export const CARD_VERT = /* glsl */`
vec3 transformed; { float ct=cos(uTheta),st=sin(uTheta); vec2 e=vec2(uEye.x*ct+uEye.z*st,-uEye.x*st+uEye.z*ct); vec2 cell=floor(e/uStep)+iOff; vec2 cq=(cell+.5)*uStep; vec2 cw=vec2(cq.x*ct-cq.y*st,cq.x*st+cq.y*ct);
 vec2 u1=(cw+360.)/720.; vec4 D=texture2D(tD,(floor(clamp(u1,0.,1.)*720.)+.5)/720.); bool fv=D.g>.5; float rh=h21(cell+.5), rnd=fract(rh*7.3+aB.z);
 vec2 lo=position.xz*uStep; if(rh>.5) lo.x=-lo.x; vec2 off2=(vec2(fract(rnd*17.),fract(rnd*29.))-.5)*.16; lo+=aB.w>.5?off2.xy:off2.yx*vec2(0.,1.); 
 vec2 mid0=aB.w>.5?vec2(position.x,0.):vec2(0.,position.z); mid0*=uStep; { float an=(fract(rnd*61.)-.5)*1.5; vec2 rel=lo-mid0; float ca=cos(an),sa=sin(an); lo=mid0+vec2(rel.x*ca-rel.y*sa,rel.x*sa+rel.y*ca); } vec2 loc=fv?vec2(lo.y,lo.x):lo; vec2 rq=cq+loc; vec2 root=vec2(rq.x*ct-rq.y*st,rq.x*st+rq.y*ct); vec2 mq=cq+(fv?mid0.yx:mid0); vec2 mw=vec2(mq.x*ct-mq.y*st,mq.x*st+mq.y*ct); vec2 uv0=(mw+360.)/720.;
 vec4 C=texture2D(tC,uv0),B=texture2D(tB,uv0),E=texture2D(tE,uv0),A=texture2D(tA,uv0); D=texture2D(tD,(floor(clamp(uv0,0.,1.)*720.)+.5)/720.); { float hg=texture2D(tH,uv0).g; if(hg>.1&&D.a<.25) A.rgb=mix(A.rgb,vec3(.24,.23,.22),hg*.9); D.a=max(D.a,hg*.85); }
 float crop=floor(D.r*255./20.+.5), sh=D.b*.5, ear=E.r; bool stub=crop<.5; float hgt=stub?sh/.4:C.r*3.; float dE=distance(cw,uEye.xz); float inside=step(0.,uv0.x)*step(uv0.x,1.)*step(0.,uv0.y)*step(uv0.y,1.);
 float dens=stub?clamp(E.g*4./1.6,0.,1.):clamp(B.a*1.7+.05,0.,1.); float on=step(fract(rnd*3.1),dens)*step(stub?.29:.20,hgt)*inside*step(uR0,dE)*(1.-step(uR1,dE))*(stub?step(.02,E.g):1.); if(D.r<.01&&!stub) on=0.;
 float lay=stub?5.:crop<1.5?(fract(rnd*5.7)<smoothstep(.15,.6,ear)?1.:0.):crop<2.5?(fract(rnd*5.7)<smoothstep(.10,.5,ear)?2.:0.):(crop<3.5||(crop>4.5&&crop<5.5))?4.:3.;
 float lodge0=fb(cw*.055+vn(cw*.21)*.5); float H=hgt*(.88+.24*fract(rnd*11.))*(stub?1.:mix(.86,1.06,smoothstep(.25,.7,lodge0))); float wx=uStep*1.06; vT=vec3(aB.x*wx/max(.25,H)+fract(rnd*23.),aB.y,lay); 
 float gust=sin(uTime*1.7+root.x*.16+root.y*.11)+.5*sin(uTime*3.1+root.x*.4); vec2 tilt=(vec2(fract(rnd*41.),fract(rnd*53.))-.5)*.30*H*aB.y+vec2(.8,.5)*gust*uWind*.012*H*aB.y*(stub?0.:1.);
 transformed=vec3(root.x+tilt.x,H*aB.y,root.y+tilt.y); if(on<.5) transformed=vec3(root.x,-5.,root.y); vD=distance(transformed,uCam);
 vec3 can=dec(B.rgb), sc=dec(A.rgb); float lodge=fb(root*.055+vn(root*.21)*.5); float pv=(.80+.40*fb(root*.35))*mix(.78,1.18,smoothstep(.28,.72,lodge)); vec3 leaf=can*(.72+.50*fract(rnd*5.3))*pv; if(stub) leaf=mix(sc*1.2,vec3(.36,.285,.155),.45*(1.-D.a))*(.80+.4*fract(rnd*5.3)); vec3 V=normalize(transformed-uCam); float tr=pow(max(dot(V,uSunDir),0.),3.)*(stub?.15:.7)*aB.y; leaf*=1.+tr*vec3(1.2,1.35,.5);
 vCol=leaf*uBright; vAO=1.; vK=vec4(stub?0.:ear,stub?1.:0.,D.a,0.); }
`;
export const CARD_FRAG_PARS = /* glsl */`precision highp sampler2DArray; uniform sampler2DArray uCards; uniform float uBright; varying vec3 vCol; varying float vAO; varying vec3 vT; varying vec4 vK; varying float vD;
`;
export const CARD_FRAG = /* glsl */`{ vec4 g=texture(uCards,vT); vec2 fw=fwidth(vT.xy)*512.; float lod=max(0.,log2(max(fw.x,fw.y))); float al=g.a*(1.+lod*.32); if(al<.42) discard; float t=g.r*2.; float fd=smoothstep(8.,75.,vD); t=mix(pow(t,1.7)*.86,.74,fd*.65)*mix(mix(.42,.66,fd),1.10,smoothstep(0.,.95,vT.y)); vec3 c=vCol*t; vec3 gold=vec3(.285,.185,.066)*uBright*t; c=mix(c,gold,g.g*(vK.x*.85+.18*(1.-vK.y)*(1.-vK.x))); diffuseColor.rgb=c; }`;
/** Leaf clusters of trees. */
export const CROWN_FRAG = /* glsl */`{ vec4 g=texture(uCards,vec3(vCu,uLeaf)); vec2 fw=fwidth(vCu)*512.; float lod=max(0.,log2(max(fw.x,fw.y))); float al=g.a*(1.+lod*.34); if(al<.40) discard; diffuseColor.rgb*=mix(1.,g.r*2.05,.85)*vShade; diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.16,.12,.075)*g.r*2.,g.g*.55); }`;
export const STRAW_VERT = /* glsl */`
vec3 transformed; { float ct=cos(uTheta),st=sin(uTheta); vec2 e=vec2(uEye.x*ct+uEye.z*st,-uEye.x*st+uEye.z*ct); vec2 cell=floor(e/uStep)+iOff; vec2 cq=(cell+.5)*uStep; float rh=h21(cell+3.3); vec2 lo=position.xz; if(rh>.5) lo=lo.yx; if(fract(rh*9.)>.5) lo.x=-lo.x; vec2 rq=cq+lo; vec2 root=vec2(rq.x*ct-rq.y*st,rq.x*st+rq.y*ct); vec2 uv0=(root+360.)/720.; vec4 C=texture2D(tC,uv0),A=texture2D(tA,uv0),B=texture2D(tB,uv0); vec4 D=texture2D(tD,(floor(clamp(uv0,0.,1.)*720.)+.5)/720.); { float hg=texture2D(tH,uv0).g; if(hg>.1&&D.a<.25) A.rgb=mix(A.rgb,vec3(.24,.23,.22),hg*.9); D.a=max(D.a,hg*.85); }
 float rnd=aB.z, ang=6.2832*fract(rnd*17.3+rh), len=.10+.26*fract(rnd*31.); vec2 dir=vec2(cos(ang),sin(ang)), sd=vec2(-dir.y,dir.x); float dE=distance(root,uEye.xz); float on=step(rnd,C.a*1.02-.06)*(1.-step(uR1,dE))*(1.-step(.5,A.a))*step(0.,uv0.x)*step(uv0.x,1.)*step(0.,uv0.y)*step(uv0.y,1.);
 float pile=C.a*C.a*.055; float y=.006+pile*fract(rnd*57.)+(aB.x-.5)*(fract(rnd*91.)-.5)*.10+.02*C.a; transformed=vec3(root.x+dir.x*(aB.x-.5)*len+sd.x*aB.y*.0042,max(.004,y),root.y+dir.y*(aB.x-.5)*len+sd.y*aB.y*.0042); if(on<.5) transformed=vec3(root.x,-5.,root.y);
 vec3 sc=dec(A.rgb); vCol=mix(sc*(1.1+.5*rnd),vec3(.42,.335,.18)*(.7+.6*fract(rnd*71.)),.55*(1.-smoothstep(.05,.4,D.a)))*uBright; vAO=.7+.3*fract(rnd*57.); }
`;
export const SKY_VERT = `varying vec3 vD; void main(){ vD=normalize(position); vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }`;
export const SKY_FRAG = /* glsl */`
varying vec3 vD; uniform vec3 uSunDir,uZen,uHor,uSunCol,uFog; uniform float uCloud,uHaze,uTime,uSeed; ${COMMON}
float cum(vec2 p){ float a=.5,v=0.; for(int i=0;i<6;i++){ v+=a*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p+3.1; a*=.5; } return v; }
void main(){ vec3 d=normalize(vD); float y=max(d.y,0.); vec3 c=mix(uHor,uZen,pow(smoothstep(0.,.80,y),.62)); float s=max(dot(d,uSunDir),0.); c+=uSunCol*(pow(s,1400.)*10.*(1.-uCloud*.9)+pow(s,6.)*(.08+.26*uHaze)+pow(s,48.)*.20);
 if(d.y>.015){ vec2 p=d.xz/(d.y+.16)*1.25+uSeed; vec2 w=vec2(cum(p*.7+7.),cum(p*.7+19.)); float n=cum(p+w*1.3+uTime*.004); float lo=.70-.42*uCloud; float cv=smoothstep(lo,lo+.22,n)*smoothstep(.015,.16,d.y); float n2=cum(p+w*1.3+uTime*.004+uSunDir.xz*.10); float lit=clamp(.5+(n-n2)*3.2,0.,1.); vec3 cc=mix(vec3(.60,.64,.71),vec3(1.,.985,.96),lit); cc=mix(cc,vec3(.62,.65,.70),smoothstep(.45,.95,n)*uCloud*.7)*(.30+.72*clamp(uSunDir.y*3.,0.,1.)); cc=mix(cc,uHor,.40*uHaze+.12); c=mix(c,cc,cv*(.86-.5*uHaze)); }
 c=mix(uFog,c,smoothstep(-.01,.11,d.y)); gl_FragColor=vec4(c,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;
/** Flames: flipbook of a simulated flame (scripts/assets/flames.c). */
export const FLAME_VERT = /* glsl */`attribute vec4 iP; varying vec2 vU; varying float vR; varying float vF; uniform float uTime; void main(){ float q0=fract(iP.w), hd=floor(iP.w)/3.; vR=q0; float r1=fract(q0*13.7),r2=fract(q0*71.3),r3=fract(q0*29.1); vU=vec2(r3>.5?1.-uv.x:uv.x,uv.y); vF=uTime*15.+r2*32.; vec3 r=normalize(vec3(viewMatrix[0][0],0.,viewMatrix[2][0])); float s=(.40+1.25*r1*r1+.35*r2)*(.45+.75*hd)*clamp(distance(cameraPosition,iP.xyz)*.0052+.80,.8,3.); vec3 w=iP.xyz+r*position.x*s*1.15+vec3(.18*s*(position.y+.5),(position.y+.5)*s*1.35,.08*s*(position.y+.5)); gl_Position=projectionMatrix*viewMatrix*vec4(w,1.); }`;
export const FLAME_FRAG = /* glsl */`varying vec2 vU; varying float vR; varying float vF; uniform sampler2D uFl; float fr(float i){ i=mod(i,32.); vec2 c=vec2(mod(i,8.),floor(i/8.)); vec2 u=clamp(vU,.01,.99); return texture2D(uFl,vec2((c.x+u.x)/8.,1.-(c.y+1.-u.y)/4.)).r; } void main(){ float i=floor(vF); float t=mix(fr(i),fr(i+1.),fract(vF)); if(t<.02) discard; float a=smoothstep(.02,.5,t); vec3 c=mix(vec3(.75,.09,.01),vec3(1.,.36,.05),smoothstep(.10,.45,t)); c=mix(c,vec3(1.,.74,.30),smoothstep(.45,.95,t)); gl_FragColor=vec4(c*(.6+2.2*t)*a,a*.8); }`;
/** Smoke: lit sprites that widen, rise and drift with the wind. The low part of the plume is dense and bright, as for damp straw. */
export const SMOKE_VERT = /* glsl */`attribute vec4 iP; varying vec2 vU; varying float vA; varying float vR; varying float vAge; uniform float uTime; uniform vec2 uDrift; uniform float uPow; void main(){ float lg=step(1.,iP.w), q0=fract(iP.w); float life=mix(34.,130.,lg); float a=fract(uTime/life+q0); vR=q0; vAge=max(a,lg*.35); float an=q0*40.+a*1.5*(fract(q0*7.)-.5); vec2 q=mat2(cos(an),sin(an),-sin(an),cos(an))*position.xy; vU=uv; float sz=mix(2.4+a*14.+a*a*20.,9.+a*66.,lg); float rise=mix(1.+pow(a,.8)*26.,7.+pow(a,.7)*34.,lg); vec3 c=iP.xyz+vec3(uDrift.x*(a*life*1.05+.05*rise),rise,uDrift.y*(a*life*1.05+.05*rise))+vec3(sin(q0*50.+a*6.),.5*sin(q0*31.),cos(q0*70.+a*5.))*(.6+a*mix(5.,16.,lg)); vA=smoothstep(0.,mix(.07,.10,lg),a)*pow(1.-a,mix(1.5,1.1,lg))*uPow*mix(1.,.42,lg); vec3 r=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),u=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); gl_Position=projectionMatrix*viewMatrix*vec4(c+(r*q.x+u*q.y)*sz,1.); }`;
export const SMOKE_FRAG = /* glsl */`varying vec2 vU; varying float vA; varying float vR; varying float vAge; uniform sampler2D uSm; uniform vec3 uCol,uLit,uAmb; void main(){ float k=floor(vR*4.); vec2 c=vec2(mod(k,2.),floor(k/2.)); vec4 s=texture2D(uSm,(c+clamp(vU,.01,.99))*.5); float a=min(.92,s.r*vA*mix(1.25,.55,smoothstep(0.,.55,vAge))); if(a<.004) discard; vec3 col=uCol*(uAmb+uLit*(.35+1.25*s.g)); col=mix(col*vec3(1.08,.95,.80),col,smoothstep(0.,.10,vAge)); gl_FragColor=vec4(col,a);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;
