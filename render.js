// ===== 渲染模式 =====
// 作法：停下來時，連續畫很多次，每次把太陽、天空、燈光的位置稍微移動，再平均起來，
//       就會得到柔和的陰影、牆角暗角和平滑的邊緣；轉動時先畫單次的即時畫面。
const R = (() => {
  const T = THREE;
  const MOBILE = /iPhone|iPad|Android|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && Math.min(screen.width, screen.height) < 900);
  const MAXN = MOBILE ? 48 : 128, SHADOW = MOBILE ? 1024 : 2048;
  const rg = new T.Group(), shell = new T.Group(), items = new T.Group();
  rg.add(shell, items); rg.visible = false; scene.add(rg);
  let walk = false, yaw = 0, pitch = 0, n = 0, idle = 0, dirty = true, ready = false, shellKey = '', busy = false;
  let fbox = null, portals = [], lamps = [];
  const lin = h => new T.Color(h).convertSRGBToLinear();

  // ---------- 貼圖 ----------
  let seed = 11; const rnd = () => (seed = (seed*16807) % 2147483647) / 2147483647;
  const NS = 256, noiseT = new Float32Array(NS*NS); for (let i=0;i<noiseT.length;i++) noiseT[i] = rnd();
  const vn = (x,y) => {   // 平滑雜訊（可無縫重複）
    const xi=Math.floor(x), yi=Math.floor(y), a=x-xi, b=y-yi, u=a*a*(3-2*a), v=b*b*(3-2*b);
    const g=(i,j)=>noiseT[((j%NS+NS)%NS)*NS+((i%NS+NS)%NS)];
    return (g(xi,yi)*(1-u)+g(xi+1,yi)*u)*(1-v)+(g(xi,yi+1)*(1-u)+g(xi+1,yi+1)*u)*v;
  };
  const fbm = (x,y) => vn(x,y)*.5+vn(x*2.1,y*2.1)*.28+vn(x*4.3,y*4.3)*.14+vn(x*8.7,y*8.7)*.08;
  function paint(w, h, fn, meters, srgb){   // fn(x,y) → [r,g,b]，meters = 一張貼圖代表幾公尺 [寬,高]
    const c = document.createElement('canvas'); c.width=w; c.height=h;
    const g = c.getContext('2d'), im = g.createImageData(w,h), d = im.data;
    for (let y=0,k=0;y<h;y++) for (let x=0;x<w;x++,k+=4){ const p=fn(x/w,y/h); d[k]=p[0]; d[k+1]=p[1]; d[k+2]=p[2]; d[k+3]=255; }
    g.putImageData(im,0,0);
    const t = new T.CanvasTexture(c); t.wrapS=t.wrapT=T.RepeatWrapping;
    t.repeat.set(1/meters[0],1/meters[1]); t.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
    if (srgb) t.encoding = T.sRGBEncoding;
    return t;
  }
  const M = {};
  function makeMaterials(){
    const S = MOBILE ? 512 : 1024;
    // 木地板：1.2 公尺見方 8 片，每片寬 15 公分、長 120 公分
    const plank = (u,v) => {
      const i=Math.floor(u*8), off=(i*0.37)%1, vv=(v+off)%1;
      return {i, fu:u*8-i, vv, id:i*17.3};
    };
    const grain = (u,v,id) => {
      const w = fbm(u*6+id, v*1.6+id);
      const ring = .5+.5*Math.sin((u*22+w*9+id)*2.2);
      return ring*.28 + fbm(u*170+id, v*4+id)*.72;
    };
    const oak = (g,t) => [208+t*14-g*46, 180+t*14-g*48, 146+t*13-g*48];
    const gap = p => Math.min(p.fu,1-p.fu)*150 < 1.1 || Math.min(p.vv,1-p.vv)*1200 < 1.2;
    const fl = paint(S,S,(u,v)=>{ const p=plank(u,v), g=grain(u,v,p.id), t=noiseT[p.i*7+3]*2-1, c=oak(g,t);
      return gap(p) ? c.map(x=>x*.55) : c; },[1.2,1.2],true);
    const flb = paint(S,S,(u,v)=>{ const p=plank(u,v), g=grain(u,v,p.id), c = gap(p)?30:215-g*50; return [c,c,c]; },[1.2,1.2]);
    const flr = paint(S/2,S/2,(u,v)=>{ const p=plank(u,v), c=110+grain(u,v,p.id)*60; return [c,c,c]; },[1.2,1.2]);
    M.floor = new T.MeshStandardMaterial({map:fl,bumpMap:flb,bumpScale:.0012,roughnessMap:flr,roughness:.85,envMapIntensity:.7});
    const ven = (a,b) => paint(S/2,S,(u,v)=>{ const g=grain(u*.7,v,5.1); return a.map((x,i)=>x+(b[i]-x)*g); },[.7,1.4],true);
    const wood = (a,b,r) => new T.MeshStandardMaterial({map:ven(a,b),roughness:r,envMapIntensity:.6});
    M.oak = wood([216,190,156],[172,140,104],.55);
    M.walnut = wood([150,108,74],[92,62,40],.5);
    M.door = wood([196,164,126],[150,116,82],.5);
    // 磁磚
    const tile = (base,line,m,px) => paint(512,512,(u,v)=>{
      const k = 2, fu=(u*k)%1, fv=(v*k)%1, e = Math.min(fu,1-fu,fv,1-fv)*256 < px;
      const t = (fbm(u*8,v*8)-.5)*18 + (noiseT[Math.floor(u*k)+Math.floor(v*k)*9]-.5)*8;
      return e ? line : base.map(x=>x+t); },[m*k2,m*k2],true);
    const k2 = 2;
    M.tile = new T.MeshStandardMaterial({map:tile([226,222,214],[176,170,160],.3,2.2),roughness:.28,envMapIntensity:.9});
    M.wtile = new T.MeshStandardMaterial({map:tile([240,238,233],[208,204,196],.3,1.6),roughness:.18,envMapIntensity:.9});
    M.out = new T.MeshStandardMaterial({map:tile([172,170,165],[128,126,120],.3,2.6),roughness:.8});
    M.brick = new T.MeshStandardMaterial({map:paint(512,512,(u,v)=>{
      const r=Math.floor(v*8), uu=(u*2+(r%2)*.5)%1, fv=(v*8)%1, e = Math.min(uu,1-uu)*256<2.5 || Math.min(fv,1-fv)*64<2.5;
      const t=(fbm(u*30,v*30)-.5)*16+(noiseT[r*5+Math.floor((u*2+(r%2)*.5)%2)]-.5)*10; return e?[150,149,146]:[196+t,195+t,192+t]; },[.5,.6],true),roughness:.6});
    // 牆面：細微粉刷紋路
    const pb = paint(512,512,(u,v)=>{ const c=128+(fbm(u*64,v*64)-.5)*150; return [c,c,c]; },[.8,.8]);
    M.wall = new T.MeshStandardMaterial({color:lin(0xf3eee4),roughness:.95,bumpMap:pb,bumpScale:.0006,envMapIntensity:.5});
    M.ceil = new T.MeshStandardMaterial({color:lin(0xf8f6f1),roughness:1,envMapIntensity:.5});
    M.cap = new T.MeshStandardMaterial({color:lin(0xb9b2a7),roughness:1,envMapIntensity:.4});
    M.skirt = new T.MeshStandardMaterial({color:lin(0xf4f1ea),roughness:.5});
    // 布料：織紋
    const wv = paint(256,256,(u,v)=>{ const a=Math.sin(u*Math.PI*64),b=Math.sin(v*Math.PI*64); const c=128+a*b*70+(vn(u*128,v*128)-.5)*70; return [c,c,c]; },[.09,.09]);
    const fab = (c,b,r) => new T.MeshStandardMaterial({color:lin(c),roughness:r||1,bumpMap:wv,bumpScale:b,side:T.DoubleSide,envMapIntensity:.45});
    M.sheet = fab(0xf5f2ec,.0005); M.duvet = fab(0xeee7db,.0006); M.throw = fab(0x9c7c62,.0022); M.pillow = fab(0xf8f6f1,.0005);
    M.pillow2 = fab(0xb7a48c,.0015); M.uph = fab(0xcbbba6,.0016); M.seat = fab(0x8d8478,.0016);
    const st = (c,r,m,e) => new T.MeshStandardMaterial({color:lin(c),roughness:r,metalness:m||0,envMapIntensity:e||1});
    M.black = st(0x26272a,.45,.5); M.chrome = st(0xe3e6e8,.14,1,1.3); M.steel = st(0xc4c8cc,.32,.9,1.1); M.brass = st(0xb39363,.3,.9,1.1);
    M.lac = st(0xf1ece2,.35,0,.8); M.dark = st(0x2b2a29,.9); M.fridge = st(0xd9dcde,.3,.55,1);
    M.cer = new T.MeshPhysicalMaterial({color:lin(0xfaf9f6),roughness:.18,clearcoat:.8,clearcoatRoughness:.05,side:T.DoubleSide,envMapIntensity:.9});
    M.hob = new T.MeshPhysicalMaterial({color:lin(0x0e0f11),roughness:.12,clearcoat:1,envMapIntensity:1});
    M.ring = st(0x6d6f72,.4);
    M.stone = new T.MeshStandardMaterial({map:paint(512,512,(u,v)=>{ const a=fbm(u*8,v*8), s=vn(u*200,v*200); const c=226+(a-.5)*22-(s>.86?26:0); return [c,c-3,c-9]; },[.8,.8],true),roughness:.25,envMapIntensity:.9});
    M.glass = new T.MeshPhysicalMaterial({color:lin(0xdfeeee),roughness:.02,transparent:true,opacity:.13,depthWrite:false,clearcoat:1,envMapIntensity:1.6,side:T.DoubleSide});
    M.shade = new T.MeshStandardMaterial({color:lin(0xfff3dd),emissive:lin(0xffdca8),emissiveIntensity:1.1,roughness:1,side:T.DoubleSide});
    M.lamp = new T.MeshBasicMaterial({color:new T.Color(3.2,2.9,2.4)});
    M.b1 = st(0x8c5a45,.8); M.b2 = st(0x566a66,.8); M.b3 = st(0xe6dcc8,.8);
    M.ground = new T.MeshStandardMaterial({color:lin(0xe9e4db),roughness:1,envMapIntensity:.4});
  }

  // ---------- 造型工具（輸入單位：公分） ----------
  function worldUV(g){   // 依面的方向投影，貼圖大小才會是真實尺寸
    const p=g.attributes.position, m=g.attributes.normal, uv=new Float32Array(p.count*2);
    for (let i=0;i<p.count;i++){
      const ax=Math.abs(m.getX(i)), ay=Math.abs(m.getY(i)), az=Math.abs(m.getZ(i));
      if (ay>=ax && ay>=az){ uv[2*i]=p.getZ(i); uv[2*i+1]=p.getX(i); }
      else if (ax>=az){ uv[2*i]=p.getZ(i); uv[2*i+1]=p.getY(i); }
      else { uv[2*i]=p.getX(i); uv[2*i+1]=p.getY(i); }
    }
    g.setAttribute('uv', new T.BufferAttribute(uv,2)); return g;
  }
  function mesh(g, m, cast){ const o=new T.Mesh(g,m); o.castShadow = cast!==false; o.receiveShadow = true; return o; }
  // 平面圖座標的方塊（牆、地板、門窗）
  function pbox(x0,y0,x1,y1,z0,z1,m,r,cast){
    const w=Math.max((x1-x0)*K,.002), h=Math.max((z1-z0)*K,.002), d=Math.max((y1-y0)*K,.002);
    const g = r ? new T.RoundedBoxGeometry(w,h,d,2,r*K) : new T.BoxGeometry(w,h,d);
    g.translate((x0+x1)/2*K,(z0+z1)/2*K,-(y0+y1)/2*K);
    const o=mesh(worldUV(g),m,cast); shell.add(o); return o;
  }
  // 家具用：u=寬（左→右）、v=深（前→後）、h=高
  function maker(L,W){
    const g=new T.Group();
    const pos=(u,v,h)=>[(u-L/2)*K,h*K,(W/2-v)*K];
    const add=(geo,m,c)=>{ const o=mesh(geo,m,c); g.add(o); return o; };
    return {g,pos,add,
      box(u0,v0,u1,v1,h0,h1,r,m){
        const w=(u1-u0)*K,d=(v1-v0)*K,h=(h1-h0)*K, a=r?new T.RoundedBoxGeometry(w,h,d,MOBILE?2:3,r*K):new T.BoxGeometry(w,h,d);
        const c=pos((u0+u1)/2,(v0+v1)/2,(h0+h1)/2); worldUV(a.translate(...c)); return add(a,m);
      },
      rod(p,q,r0,r1,m){   // 兩點之間的圓桿
        const a=new T.Vector3(...pos(...p)), b=new T.Vector3(...pos(...q)), len=a.distanceTo(b);
        const o=add(new T.CylinderGeometry(r1*K,r0*K,len,14),m);
        o.position.copy(a).add(b).multiplyScalar(.5);
        o.quaternion.setFromUnitVectors(new T.Vector3(0,1,0), b.sub(a).normalize()); return o;
      },
      tube(ps,r,m){ return add(new T.TubeGeometry(new T.CatmullRomCurve3(ps.map(p=>new T.Vector3(...pos(...p))),false,'catmullrom',.2),32,r*K,10),m); },
      // 一圈一圈往上疊的圓弧造型 [高, 中心u, 半徑u, 半徑v, 方圓程度]
      loft(rs,v,m,open){
        const N=48, P=[], I=[];
        rs.forEach(([h,cu,ru,rv,e])=>{ for(let i=0;i<=N;i++){ const a=i/N*2*Math.PI,c=Math.cos(a),s=Math.sin(a),k=2/(e||2);
          P.push(...pos(cu+Math.sign(c)*Math.pow(Math.abs(c),k)*ru, v+Math.sign(s)*Math.pow(Math.abs(s),k)*rv, h)); }});
        for(let j=0;j<rs.length-1;j++) for(let i=0;i<N;i++){ const a=j*(N+1)+i,b=a+N+1; I.push(a,a+1,b,b,a+1,b+1); }
        if(!open){ const t=rs[rs.length-1], c=P.length/3, b=(rs.length-1)*(N+1); P.push(...pos(t[1],v,t[0])); for(let i=0;i<N;i++) I.push(b+i,b+i+1,c); }
        const a=new T.BufferGeometry(); a.setAttribute('position',new T.Float32BufferAttribute(P,3)); a.setIndex(I); a.computeVertexNormals(); worldUV(a); return add(a,m);
      },
      // 有洞的檯面＋水槽
      slabHole(u0,v0,u1,v1,h0,h1,hole,m){
        const s=new T.Shape(), rr=(q,a,b,c,d,r)=>{ q.moveTo(a+r,b); q.lineTo(c-r,b); q.quadraticCurveTo(c,b,c,b+r); q.lineTo(c,d-r); q.quadraticCurveTo(c,d,c-r,d); q.lineTo(a+r,d); q.quadraticCurveTo(a,d,a,d-r); q.lineTo(a,b+r); q.quadraticCurveTo(a,b,a+r,b); };
        rr(s,u0+.4,v0+.4,u1-.4,v1-.4,1.2); const p=new T.Path(); rr(p,...hole.r,hole.c); s.holes.push(p);
        const a=new T.ExtrudeGeometry(s,{depth:h1-h0-.8,bevelEnabled:true,bevelSize:.4,bevelThickness:.4,bevelSegments:2,curveSegments:12});
        a.applyMatrix4(new T.Matrix4().makeBasis(new T.Vector3(K,0,0),new T.Vector3(0,0,-K),new T.Vector3(0,K,0)));
        a.translate(-L/2*K,(h0+.4)*K,W/2*K); a.computeVertexNormals(); worldUV(a); return add(a,m);
      },
      // 披在床上的布：t0–t1 為長度方向範圍，over 為兩側垂下的長度
      drape(t0,t1,v0,v1,top,over,footOver,amp,m,sd){
        const NU=70,NV=70,P=[],I=[], uA=t0,uB=t1+footOver, vA=v0-over,vB=v1+over, rad=5;
        const fold=d=>{ // 超出邊緣 d 公分 → [往外, 往下]，轉角帶圓弧
          if(d<=0) return [0,0]; const q=rad*Math.PI/2; if(d<q){const a=d/rad; return [rad*Math.sin(a),rad*(1-Math.cos(a))];} return [rad,rad+d-q]; };
        for(let j=0;j<=NV;j++) for(let i=0;i<=NU;i++){
          const u=uA+(uB-uA)*i/NU, v=vA+(vB-vA)*j/NV;
          const du=footOver?Math.max(0,u-(t1-rad)):0, dv=v<v0+rad?v0+rad-v:v>v1-rad?v-(v1-rad):0, sv=v<(v0+v1)/2?-1:1;
          const A=fold(du),B=fold(dv);
          const wr=(fbm(u*.045+sd,v*.045+sd)-.5)*amp*2.2+(1-Math.abs(vn(u*.05+v*.03+sd,v*.02+sd*2)*2-1))*amp*.9;
          const down=Math.max(A[1],B[1]), hang=Math.min(1,down/8), wave=Math.sin((du>dv?v:u)*.32+sd+vn(u*.06,v*.06)*5)*1.2*hang;
          const uu=(du?t1-rad+A[0]:u)+(du>=dv?wave:0), vv=(dv?(sv<0?v0+rad-B[0]:v1-rad+B[0]):v)+(dv>du?wave*sv:0);
          P.push(...pos(uu+(du?.6:0),vv+sv*(dv?.6:0),top-down+wr*(1-hang*.7)));
        }
        for(let j=0;j<NV;j++) for(let i=0;i<NU;i++){ const a=j*(NU+1)+i,b=a+NU+1; I.push(a,a+1,b,b,a+1,b+1); }
        const a=new T.BufferGeometry(); a.setAttribute('position',new T.Float32BufferAttribute(P,3)); a.setIndex(I); a.computeVertexNormals(); worldUV(a); return add(a,m);
      },
      pillow(cu,cv,h,lu,lv,th,tilt,m){
        const N=26,P=[],I=[], ct=Math.cos(tilt), st=Math.sin(tilt);
        for(const side of [1,-1]) for(let j=0;j<=N;j++) for(let i=0;i<=N;i++){
          const s=i/N*2-1,t=j/N*2-1, f=Math.pow(Math.max(0,(1-Math.pow(Math.abs(s),3.2))*(1-Math.pow(Math.abs(t),3.2))),.55);
          const pin=1-.07*(1-Math.abs(s))*Math.abs(t)-.07*(1-Math.abs(t))*Math.abs(s);
          const x=s*lu/2*pin, y=t*lv/2*pin, z=side*th/2*f*(1+(fbm(s*3+cv,t*3+cv+9)-.5)*.35);
          P.push(...pos(cu+x*ct+z*st*-1, cv+y, h-x*st+z*ct));
        }
        const o=(N+1)*(N+1); for(let k=0;k<2;k++) for(let j=0;j<N;j++) for(let i=0;i<N;i++){ const a=k*o+j*(N+1)+i,b=a+N+1; k?I.push(a,b,a+1,b,b+1,a+1):I.push(a,a+1,b,b,a+1,b+1); }
        const a=new T.BufferGeometry(); a.setAttribute('position',new T.Float32BufferAttribute(P,3)); a.setIndex(I); a.computeVertexNormals(); worldUV(a); return add(a,m);
      }
    };
  }
  const faucet=(k,u,v,h,len,ht)=>{ k.rod([u,v,h],[u,v,h+3],2.2,2,M.chrome); k.tube([[u,v,h],[u,v,h+ht*.7],[u,v-len*.25,h+ht],[u,v-len*.8,h+ht*.92],[u,v-len,h+ht*.62]],1,M.chrome); k.rod([u+3.5,v,h+3],[u+8,v,h+6],.7,.6,M.chrome); };

  // ---------- 家具 ----------
  const MODELS = [
    [/床頭櫃/, null],
    [/床/, (L,W,H) => { const k=maker(L,W), b=H*.42, dbl=W>=120;
      k.box(9,4,L-4,W-4,0,7,0,M.dark);
      k.box(4,0,L,W,6,b,1.5,M.oak);
      const n=dbl?4:3; for(let i=0;i<n;i++) k.box(0,W*i/n+.15,7,W*(i+1)/n-.15,3,H+42,3,M.uph);
      k.box(7,2,L-2,W-2,b,H,6,M.sheet);
      k.drape(L*.36,L-1,1,W-1,H+4,20,20,1.7,M.duvet,1.7);
      k.drape(L*.27,L*.40,1,W-1,H+6.6,17,0,1.1,M.sheet,4.2);
      k.drape(L*.70,L*.88,.4,W-.4,H+6.3,17,0,1.1,M.throw,8.3);
      const ps=dbl?[W*.27,W*.73]:[W*.5], pw=dbl?Math.min(66,W*.43):Math.min(66,W*.72);
      ps.forEach(v=>k.pillow(27,v,H+12,40,pw,17,.42,M.pillow));
      ps.forEach((v,i)=>k.pillow(43,v+(i?-3:3)*(dbl?1:0),H+13,32,pw*.72,13,.62,M.pillow2));
      return k.g; }],
    [/衣櫃/, (L,W,H) => { const k=maker(L,W), n=Math.max(2,Math.round(L/60));
      k.box(1.5,4,L-1.5,W,0,7,0,M.dark); k.box(0,2.2,L,W,7,H,.3,M.oak);
      for(let i=0;i<n;i++) k.box(L*i/n+.2,0,L*(i+1)/n-.2,2,7.4,H-.4,.35,M.oak);
      for(let i=0;i<n;i++){ const u=i%2?L*i/n+3.2:L*(i+1)/n-3.2; k.box(u-.6,-2.4,u+.6,-1.4,H*.42,H*.62,.4,M.black); k.rod([u,0,H*.44],[u,-2,H*.44],.4,.4,M.black); k.rod([u,0,H*.6],[u,-2,H*.6],.4,.4,M.black); }
      return k.g; }],
    [/書桌/, (L,W,H) => { const k=maker(L,W);
      k.box(0,0,L,W,H-3,H,.8,M.oak); k.box(5,3,L-5,W-3,H-11,H-3.2,.5,M.oak);
      k.box(L*.18,2.2,L*.5-.3,3.4,H-10.4,H-3.8,.3,M.oak); k.box(L*.5+.3,2.2,L*.82,3.4,H-10.4,H-3.8,.3,M.oak);
      [.34,.66].forEach(u=>k.rod([L*u-4,1.4,H-7],[L*u+4,1.4,H-7],.45,.45,M.black));
      [[6,6,3,3],[L-6,6,L-3,3],[6,W-6,3,W-3],[L-6,W-6,L-3,W-3]].forEach(([a,b,c,d])=>k.rod([c,d,0],[a,b,H-10],1.1,1.7,M.black));
      const bu=L*.16,bv=W*.7; [[24,17,2.6,M.b1],[22,16,2.2,M.b3],[20,14.5,2.8,M.b2]].reduce((h,[a,b,t,m])=>{k.box(bu-a/2+6,bv-b/2,bu+a/2+6,bv+b/2,h,h+t,.3,m);return h+t+.05;},H);
      const lu=L*.84, lv=W*.72; k.rod([lu,lv,H],[lu,lv,H+1.5],7,7,M.black); k.rod([lu,lv,H+1],[lu,lv,H+28],.6,.6,M.black);
      { const o=k.add(new T.CylinderGeometry(.065,.095,.15,32,1,true),M.shade,false); o.position.set(...k.pos(lu,lv,H+32)); }
      return k.g; }],
    [/椅/, (L,W,H) => { const k=maker(L,W);
      k.box(1,1,L-1,W-3,H-5,H,2.4,M.seat);
      { const N=20,P=[],I=[],th=2.6; for(const f of [0,1]) for(let j=0;j<=10;j++) for(let i=0;i<=N;i++){ const s=i/N*2-1,t=j/10, half=(L/2-1.5)*(1-.1*t*t)*(Math.abs(t-.5)>.38?1-Math.pow((Math.abs(t-.5)-.38)/.12,2)*.10:1);
          P.push(...k.pos(L/2+s*half, W-2-s*s*5+t*3+(f?th:0)-1, H+9+t*26+(1-s*s)*1.5*t)); }
        const o=11*(N+1); for(const f of [0,1]) for(let j=0;j<10;j++) for(let i=0;i<N;i++){const a=f*o+j*(N+1)+i,b=a+N+1; f?I.push(a,b,a+1,b,b+1,a+1):I.push(a,a+1,b,b,a+1,b+1);}
        const edge=[]; for(let i=0;i<=N;i++)edge.push(i); for(let j=1;j<=10;j++)edge.push(j*(N+1)+N); for(let i=N-1;i>=0;i--)edge.push(10*(N+1)+i); for(let j=9;j>=0;j--)edge.push(j*(N+1));
        for(let e=0;e<edge.length-1;e++){const a=edge[e],b=edge[e+1]; I.push(a,a+o,b,b,a+o,b+o);}
        const a=new T.BufferGeometry(); a.setAttribute('position',new T.Float32BufferAttribute(P,3)); a.setIndex(I); a.computeVertexNormals(); worldUV(a); k.add(a,M.seat); }
      [L*.2,L*.8].forEach(u=>k.rod([u,W-7,H-4],[u,W-2,H+14],.8,.8,M.oak));
      [[7,7,2,2],[L-7,7,L-2,2],[7,W-8,2,W-1],[L-7,W-8,L-2,W-1]].forEach(([a,b,c,d])=>k.rod([c,d,0],[a,b,H-4],1,1.7,M.oak));
      return k.g; }],
    [/流理台/, (L,W,H,name) => { const k=maker(L,W), fr=/冰箱/.test(name), half=L*.5;
      k.box(1,6,fr?half:L-1,W,0,8,0,M.dark);
      if(fr){ [[0,2.2,1.8,W-1,8,H-3.2],[half-1.8,2.2,half,W-1,8,H-3.2],[0,2.2,half,W-1,8,10],[0,W-3,half,W-1,8,H-3.2]].forEach(q=>k.box(...q,.2,M.lac)); k.box(L-1.8,2,L,W-1,0,H-3.2,.2,M.lac); k.box(half,W-3,L,W-1,0,H-3.2,0,M.lac);
        const a=half+2,b=L-3.5,t=H-6; k.box(a,6,b,W-6,2,t,1,M.fridge); k.box(a,2,b,5.6,3,t*.66,1.4,M.fridge); k.box(a,2,b,5.6,t*.66+.8,t,1.4,M.fridge);
        k.box(a+3,.6,a+4.4,2.2,t*.42,t*.62,.5,M.steel); k.box(a+3,.6,a+4.4,2.2,t*.7,t*.86,.5,M.steel);
      } else { [[0,2.2,1.8,W-1,8,H-3.2],[L-1.8,2.2,L,W-1,8,H-3.2],[0,2.2,L,W-1,8,10],[0,W-3,L,W-1,8,H-3.2]].forEach(q=>k.box(...q,.2,M.lac)); }
      const e=fr?half:L, nd=fr?1:2; for(let i=0;i<nd;i++){ k.box(e*i/nd+.3,0,e*(i+1)/nd-.3,2,8.4,H-4,.4,M.lac); const u=e*(i+.5)/nd; k.box(u-7,-1.8,u+7,-.8,H-10,H-9,.4,M.black); [-6,6].forEach(q=>k.rod([u+q,0,H-9.5],[u+q,-1.3,H-9.5],.35,.35,M.black)); }
      const s=[L*.10,W*.2,L*.42,W*.76]; k.slabHole(-.2,-1.5,L+.2,W,H-3.2,H,{r:s,c:4},M.stone);
      k.loft([[H-19,(s[0]+s[2])/2,.1,.1,5],[H-19,(s[0]+s[2])/2,(s[2]-s[0])/2-1.5,(s[3]-s[1])/2-1.5,6],[H-1,(s[0]+s[2])/2,(s[2]-s[0])/2+.4,(s[3]-s[1])/2+.4,7]],(s[1]+s[3])/2,M.steelD,true);
      faucet(k,(s[0]+s[2])/2,W*.86,H,17,27);
      k.box(L*.56,W*.16,L*.94,W*.8,H,H+.7,.35,M.hob);
      [[.67,.48,9],[.84,.48,7]].forEach(([u,v,r])=>{ const o=k.add(new T.RingGeometry((r-.35)*K,r*K,48),M.ring,false); o.rotation.x=-Math.PI/2; o.position.set(...k.pos(L*u,W*v,H+.76)); });
      k.box(0,W-1.2,L,W,H,H+10,.3,M.stone);
      return k.g; }],
    [/冰箱/, (L,W,H) => { const k=maker(L,W), sp=H>120?H*.64:0;
      k.box(0,4,L,W,2,H,1.2,M.fridge); (sp?[[3,sp],[sp+.8,H]]:[[3,H]]).forEach(([a,b])=>{ k.box(0,0,L,3.6,a,b,1.5,M.fridge); k.box(L-6,-2,L-4.4,-.6,a+(b-a)*.3,a+(b-a)*.7,.6,M.steel); });
      return k.g; }],
    [/馬桶/, (L,W,H) => { const k=maker(L,W), v=W/2, s=H*.52, c=L*.62;
      k.box(0,v-19,17,v+19,s-2,H-2.4,3.5,M.cer); k.box(-.0,v-19.6,17.8,v+19.6,H-2.4,H,1,M.cer); k.rod([9,v,H-.2],[9,v,H+.5],2.2,2.2,M.chrome);
      k.loft([[0,L*.5,L*.36,11,3],[3,L*.5,L*.36,11,3],[s*.4,L*.52,L*.37,12,2.8],[s*.72,L*.55,L*.42,16.5,2.5],[s-3,L*.57,L*.43,18.4,2.4],[s,L*.57,L*.43,18.4,2.4]],v,M.cer);
      k.loft([[s+.3,c-3,L*.36,18.2,2.4],[s+1.6,c-3,L*.365,18.7,2.4],[s+2,c-3,L*.36,18.2,2.4]],v,M.cer);
      k.loft([[s+2.4,c-3,L*.36,18.2,2.4],[s+3.8,c-3,L*.365,18.7,2.4],[s+4.8,c-3,L*.35,17.2,2.4],[s+5.1,c-3,L*.28,13,2.3]],v,M.cer);
      return k.g; }],
    [/洗手台/, (L,W,H) => { const k=maker(L,W), t=H-11;
      k.box(3,3,L-3,W,14,t,.4,M.oak); k.box(3,1,L/2-.2,2.9,14.4,t-1.5,.4,M.oak); k.box(L/2+.2,1,L-3,2.9,14.4,t-1.5,.4,M.oak);
      [L/2-3.5,L/2+3.5].forEach(u=>k.box(u-.5,-1,u+.5,-.1,t-20,t-6,.4,M.black));
      k.slabHole(0,0,L,W,t,H,{r:[L*.14,W*.12,L*.86,W*.72],c:9},M.cer);
      k.loft([[t+.4,L/2,.1,.1,3],[t+.6,L/2,L*.2,W*.14,3],[t+2,L/2,L*.29,W*.22,3],[t+5,L/2,L*.34,W*.275,3.6],[H-.6,L/2,L*.362,W*.303,4.4]],W*.42,M.cer,true);
      k.rod([L/2,W*.42,t+.6],[L/2,W*.42,t+1.1],2.2,2.2,M.chrome);
      faucet(k,L/2,W*.86,H,12,14);
      return k.g; }],
    [/淋浴/, (L,W,H) => { const k=maker(L,W);
      k.box(0,0,L,W,0,3.5,1.2,M.cer); k.rod([L*.5,W*.5,3.4],[L*.5,W*.5,3.8],5,5,M.steel);
      const g=k.box(L-1.4,2,L-.6,W-2,4,H-2,0,M.glass); g.castShadow=false;
      k.box(L-2.2,0,L,2.2,3.5,H,.3,M.black); k.box(L-2.2,W-2.2,L,W,3.5,H,.3,M.black); k.box(L-2.2,0,L,W,H-2,H,.3,M.black); k.box(L-2.2,0,L,W,3.4,5,.3,M.black);
      k.tube([[4,W*.5,95],[4,W*.5,H-6],[9,W*.5,H+2],[22,W*.5,H+2],[26,W*.5,H-3]],.9,M.chrome); k.rod([26,W*.5,H-5],[26,W*.5,H-3],10,9,M.chrome);
      k.box(1,W*.5-13,5,W*.5+13,93,97,1.6,M.chrome);
      return k.g; }]
  ];
  const cache = new Map();
  function model(f){
    const key=[f.n,f.L,f.W,f.H].join('|');
    if(!cache.has(key)){ const d=MODELS.find(m=>m[0].test(f.n)); cache.set(key, d&&d[1]?d[1](+f.L,+f.W,+f.H,f.n):null); }
    return cache.get(key);
  }
  function placeItem(f){
    const src=model(f); if(!src) return false;
    const o=src.clone(), A=fp(f), r=normRot(f.rot), V=(a,b,c)=>new T.Vector3(a,b,c), up=V(0,1,0);
    const [bx,bz]={0:[V(1,0,0),V(0,0,1)],90:[V(0,0,-1),V(-1,0,0)],180:[V(-1,0,0),V(0,0,-1)],270:[V(0,0,1),V(1,0,0)]}[r];
    o.matrix.makeBasis(bx,up,bz).setPosition((A.x0+A.x1)/2*K,0,-(A.y0+A.y1)/2*K); o.matrixAutoUpdate=false;
    items.add(o); return true;
  }

  // ---------- 房子 ----------
  const indoor = r => !/陽台|露臺|停車/.test(r.n), wet = r => /浴|廁/.test(r.n);
  const roomAt = (x,y) => rooms.findIndex((r,i)=>inFocus(i)&&inRoom([x,y],r));
  function buildShell(){
    while(shell.children.length){ const c=shell.children[0]; shell.remove(c); c.geometry.dispose(); }
    portals=[]; lamps=[];
    const fb=bbox(focusRooms), WH=walk?WALL_FULL:(lowWall?WALL_LOW:WALL_FULL), near=(a,b)=>!fb||inBox(a,b,fb,15);
    fbox=fb||[0,-155,575,1385];
    rooms.forEach((r,ri)=>{ if(!inFocus(ri)) return;
      r.rs.forEach(q=>{ const o=pbox(q[0]-(indoor(r)?6:0),q[1]-(indoor(r)?6:0),q[2]+(indoor(r)?6:0),q[3]+(indoor(r)?6:0),-6-ri*.02,-ri*.02,!indoor(r)?M.out:wet(r)?M.tile:M.floor,0);
        o.castShadow=walk;
        if(walk&&indoor(r)){ pbox(q[0]-6,q[1]-6,q[2]+6,q[3]+6,WH,WH+8,M.ceil,0); }
        if(indoor(r)&&!/昇降機/.test(r.n)){ const a=(q[2]-q[0])*(q[3]-q[1]); lamps.push({q,a});
          if(walk&&a>9000){ const cx=(q[0]+q[2])/2, cy=(q[1]+q[3])/2, num=(q[3]-q[1])>220?2:1;
            for(let i=0;i<num;i++){ const y=num===1?cy:q[1]+(q[3]-q[1])*(i?.75:.25), c=mesh(new T.CylinderGeometry(.055,.055,.012,32),M.lamp,false); c.position.set(cx*K,(WH-.5)*K,-y*K); shell.add(c);} } }
      });
    });
    const clip=w=>fb?{...w,x0:Math.max(w.x0,fb[0]-20),y0:Math.max(w.y0,fb[1]-20),x1:Math.min(w.x1,fb[2]+20),y1:Math.min(w.y1,fb[3]+20)}:w, some=w=>w.x1-w.x0>3&&w.y1-w.y0>3;
    const full=walls.filter(w=>!w.h&&!w.hide).map(clip).filter(some);
    full.forEach(w=>{ pbox(w.x0,w.y0,w.x1,w.y1,0,WH,M.wall,0); if(!walk) pbox(w.x0,w.y0,w.x1,w.y1,WH,WH+.6,M.cap,0,false);
      // 踢腳板與浴室壁磚：沿著牆面，每 5 公分判斷貼著哪一種房間
      [['y',w.y0,-1],['y',w.y1,1],['x',w.x0,-1],['x',w.x1,1]].forEach(([ax,at,d])=>{
        const a=ax==='y'?w.x0:w.y0, b=ax==='y'?w.x1:w.y1; let s=null,kind=null;
        const flush=e=>{ if(s!==null&&e-s>1){ const t=kind==='wet'?1:1.2, z=kind==='wet'?WH:8, m=kind==='wet'?M.wtile:M.skirt, p=at+(d>0?0:-t);
          ax==='y'?pbox(s,p,e,p+t,0,z,m,0,false):pbox(p,s,p+t,e,0,z,m,0,false);} s=null; };
        for(let c=a;c<b;c+=5){ const mid=Math.min(c+2.5,b), i=ax==='y'?roomAt(mid,at+d*4):roomAt(at+d*4,mid); const kd=i<0||!indoor(rooms[i])?null:wet(rooms[i])?'wet':'dry';
          if(kd!==kind){ flush(c); kind=kd; } if(kd&&s===null) s=c; } flush(b);
      }); });
    walls.filter(w=>w.h&&near((w.x0+w.x1)/2,(w.y0+w.y1)/2)).forEach(w0=>{ const w=fb?{...w0,x0:Math.max(w0.x0,fb[0]-20),x1:Math.min(w0.x1,fb[2]+15)}:w0;
      if(w.n==='熱水器'){ pbox(w.x0,w.y0,w.x1,w.y1,110,175,M.lac,2); return; }
      const X=w.x1-w.x0,Y=w.y1-w.y0,hz=X>=Y,len=Math.max(X,Y);
      if(w.n==='女兒牆'||Math.min(X,Y)>=15||len<=20){ pbox(w.x0,w.y0,w.x1,w.y1,0,w.h,M.brick,0); return; }
      const c0=hz?[w.x0,(w.y0+w.y1)/2]:[(w.x0+w.x1)/2,w.y0], q=(a,b,t,z0,z1,m,r,cs)=>hz?pbox(a,c0[1]-t,b,c0[1]+t,z0,z1,m,r,cs):pbox(c0[0]-t,a,c0[0]+t,b,z0,z1,m,r,cs), s=hz?w.x0:w.y0;
      q(s,s+len,6,0,20,M.brick,0); q(s,s+len,2,w.h-4,w.h,M.black,.5); q(s,s+len,1.6,w.h-14,w.h-11,M.black,.4);
      q(s,s+len,.5,22,w.h-15,M.glass,0,false);
      const nn=Math.max(1,Math.round(len/90)); for(let i=0;i<=nn;i++){ const p=s+Math.min(len-4,len*i/nn); q(p,p+4,2,20,w.h,M.black,.4); }
    });
    openings.filter(o=>near((o.x0+o.x1)/2,(o.y0+o.y1)/2)).forEach(o=>{
      const v=o.v, a=v?o.y0:o.x0, b=v?o.y1:o.x1, mid=v?(o.x0+o.x1)/2:(o.y0+o.y1)/2;
      // 找相鄰的牆，門上方的牆要一樣厚
      const nb=walls.find(w=>!w.h&&!w.hide&&(v?Math.abs((w.x0+w.x1)/2-mid)<4&&(Math.abs(w.y1-a)<3||Math.abs(w.y0-b)<3):Math.abs((w.y0+w.y1)/2-mid)<4&&(Math.abs(w.x1-a)<3||Math.abs(w.x0-b)<3)));
      const t=nb?(v?nb.x1-nb.x0:nb.y1-nb.y0)/2:6, c=nb?(v?(nb.x0+nb.x1)/2:(nb.y0+nb.y1)/2):mid;
      const q=(p0,p1,s0,s1,z0,z1,m,r,cs)=>v?pbox(c+s0,p0,c+s1,p1,z0,z1,m,r,cs):pbox(p0,c+s0,p1,c+s1,z0,z1,m,r,cs);
      const z0=o.kind==='win'?o.sill:0, z1=z0+o.h;
      if(z0) q(a,b,-t,t,0,Math.min(z0,WH),M.wall,0); if(z1<WH) q(a,b,-t,t,z1,WH,M.wall,0);
      if(z0<WH&&!walk&&z1<WH) q(a,b,-t,t,WH,WH+.6,M.cap,0,false);
      if(!show.open) return;
      const top=Math.min(z1,WH); if(top<=z0) return;
      if(o.kind==='win'||o.kind==='window'){
        const f=4.5, m=M.black, h2=(a+b)/2;
        q(a,a+f,-5,5,z0,top,m,.4); q(b-f,b,-5,5,z0,top,m,.4); if(z1<=WH) q(a,b,-5,5,top-f,top,m,.4); q(a,b,-5,5,z0,z0+(z0?f:3),m,.4);
        [[a+f,h2+2.5,-3],[h2-2.5,b-f,.4]].forEach(([p,r,s])=>{ q(p,p+4,s,s+2.6,z0+3,top-f,m,.3); q(r-4,r,s,s+2.6,z0+3,top-f,m,.3); q(p,r,s,s+2.6,z0+3,z0+9,m,.3); q(p,r,s,s+2.6,top-f-4,top-f,m,.3); q(p+4,r-4,s+1,s+1.6,z0+9,top-f-4,M.glass,0,false); });
        // 自然光從這個開口進來
        const inA=v?roomAt(c+t+10,(a+b)/2):roomAt((a+b)/2,c+t+10), sg=inA>=0&&indoor(rooms[inA])?1:-1;
        portals.push({v,a,b,c:c+sg*(t+3),sg,z0:Math.max(z0,8),z1:top-6});
      } else if(o.kind==='gate'){ for(let z=z0;z<top;z+=9) q(a,b,-2,2,z,Math.min(z+8.6,top),M.steel,.8); }
      else {
        const el2=o.kind==='elev', dm=el2?M.steel:/浴|廁/.test(o.n)?M.lac:M.door, fm=el2?M.steel:dm;
        q(a,a+4,-t-1.2,t+1.2,0,top,fm,.5); q(b-4,b,-t-1.2,t+1.2,0,top,fm,.5); if(z1<=WH) q(a-0,b,-t-1.2,t+1.2,top-4,top,fm,.5);
        q(a+4.2,b-4.2,-2.2,2.2,.8,top-4.2,dm,.3);
        if(!el2){ [-1,1].forEach(s=>{ const s2=(x,y)=>s>0?[x,y]:[-y,-x]; const h=b-11; q(h-2.4,h+2.4,...s2(2.2,3),96,112,M.steel,.35); q(h-.8,h+.8,...s2(3,6),104,105.6,M.steel,.3); q(h-13,h+.8,...s2(5,6.4),104,105.8,M.steel,.6); });
          if(dm===M.door) [[14,top*.42],[top*.46,top-16]].forEach(([z,y])=>[-1,1].forEach(s=>{ const e=s>0?[2.2,2.7]:[-2.7,-2.2]; const L0=a+14,R0=b-20; q(L0,R0,...e,z,z+1.2,M.door,.2); q(L0,R0,...e,y-1.2,y,M.door,.2); q(L0,L0+1.2,...e,z,y,M.door,.2); q(R0-1.2,R0,...e,z,y,M.door,.2); })); }
        else q((a+b)/2-.3,(a+b)/2+.3,-2.5,2.5,1,top-4,M.dark,0);
      }
    });
    if(FL.stairRoom>=0&&inFocus(FL.stairRoom)) group.children.forEach(m=>{ if(m.isMesh&&m.userData.room===4&&m.position.y>.03){ const c=mesh(m.geometry.clone(),M.lac); c.position.copy(m.position); c.rotation.copy(m.rotation); shell.add(c);} });
    { const g=mesh(new T.PlaneGeometry(80,80),M.ground,false); g.rotation.x=-Math.PI/2; g.position.set(2.9,walk?-3.2:-.07,-6.4); shell.add(g); }
  }

  // ---------- 燈光 ----------
  const L = {sun:new T.DirectionalLight(0xffffff,0), sky:new T.DirectionalLight(0xffffff,0), win:new T.SpotLight(0xffffff,0,0,1.35,1,2), cei:new T.SpotLight(0xffffff,0,0,1.4,1,2), amb:new T.HemisphereLight(0xffffff,0xffffff,0)};
  function initLights(){
    [L.sun,L.sky,L.win,L.cei].forEach(l=>{ l.castShadow=true; l.shadow.mapSize.set(SHADOW,SHADOW); l.shadow.bias=-.0004; l.shadow.normalBias=.012; rg.add(l,l.target); });
    [L.win,L.cei].forEach(l=>{ l.shadow.mapSize.set(1024,1024); l.shadow.camera.near=.04; l.shadow.camera.far=20; l.shadow.bias=-.002; l.shadow.normalBias=.02; });
    rg.add(L.amb);
  }
  const halton=(i,b)=>{ let f=1,r=0; while(i>0){ f/=b; r+=f*(i%b); i=Math.floor(i/b);} return r; };
  function setLights(i){   // i<0 → 即時畫面；否則第 i 次取樣
    const live=i<0, h=b=>live?.5:halton(i+1,b);
    const cx=(fbox[0]+fbox[2])/2*K, cz=-(fbox[1]+fbox[3])/2*K, ra=Math.hypot(fbox[2]-fbox[0],fbox[3]-fbox[1])/2*K+1.2;
    const dir=(l,x,y,z)=>{ l.target.position.set(cx,.8,cz); l.position.set(cx+x*22,.8+y*22,cz+z*22); const c=l.shadow.camera; if(c.right!==ra){ c.left=c.bottom=-ra; c.right=c.top=ra; c.near=22-ra-3; c.far=22+ra+3; c.updateProjectionMatrix(); } };
    // 太陽：從陽台那一側斜照進來
    const sj=.045, sa=2*Math.PI*h(3), sr=live?0:sj*Math.sqrt(h(2));
    const s=walk?new T.Vector3(-.10,.46,.86):new T.Vector3(-.5,1.05,.42); s.x+=Math.cos(sa)*sr; s.y+=Math.sin(sa)*sr; s.normalize(); dir(L.sun,s.x,s.y,s.z);
    L.sun.color.setRGB(1,.86,.68); L.sun.intensity=walk?8:2.5;
    // 天空：整個半球隨機方向（沒有天花板的視角用）
    const ph=2*Math.PI*h(5), y=live?.93:Math.max(.12,h(7)), rr=Math.sqrt(1-y*y); dir(L.sky,rr*Math.cos(ph),y,rr*Math.sin(ph));
    L.sky.color.setRGB(1,.97,.93); L.sky.intensity=walk?0:(live?1.0:1.75);
    // 門窗進來的自然光、天花板的燈光（站在房間裡用）
    const spot=(l,x,y2,z,tx,ty,tz)=>{ l.position.set(x*K,z*K,-y2*K); l.target.position.set(tx*K,tz*K,-ty*K); };
    L.win.intensity=0; L.cei.intensity=0;
    if(walk){
      if(portals.length){ const areas=portals.map(p=>(p.b-p.a)*(p.z1-p.z0)), sum=areas.reduce((a,b)=>a+b,0); let t=h(11)*sum,k=0; while(k<portals.length-1&&t>areas[k]){t-=areas[k];k++;}
        const p=portals[k], q=p.a+12+(p.b-p.a-24)*h(2), z=p.z0+(p.z1-p.z0)*h(3), d=p.sg*300;
        p.v?spot(L.win,p.c,q,z,p.c+d,q,z-60):spot(L.win,q,p.c,z,q,p.c+d,z-60); L.win.color.setRGB(.93,.97,1); L.win.intensity=sum/1e4*4.6; }
      if(lamps.length){ const sum=lamps.reduce((a,b)=>a+b.a,0); let t=h(13)*sum,k=0; while(k<lamps.length-1&&t>lamps[k].a){t-=lamps[k].a;k++;}
        if(live){ k=0; lamps.forEach((l,j)=>{ if(l.a>lamps[k].a) k=j; }); }
        const q=lamps[k].q, m=22, x=q[0]+m+(q[2]-q[0]-2*m)*h(5), y2=q[1]+m+(q[3]-q[1]-2*m)*h(7), upw=!live&&i%3===2;
        // 三次裡有一次從地板往上照，模擬地板反射到天花板的光
        if(upw){ spot(L.cei,x,y2,30,x,y2,200); L.cei.color.setRGB(1,.86,.70); L.cei.intensity=sum/1e4*4.4; }
        else { spot(L.cei,x,y2,WALL_FULL-14,x+.1,y2,0); L.cei.color.setRGB(1,.88,.72); L.cei.intensity=sum/1e4*(live?1.15:1.55); } }
    }
    L.amb.color.setRGB(1,.97,.93); L.amb.groundColor.setRGB(.82,.70,.56); L.amb.intensity=walk?.30:.26;
  }

  // ---------- 環境反射、背景 ----------
  let env=null, bgDoll=null, bgWalk=null;
  function initEnv(){
    const s=new T.Scene(), em=(c,k)=>new T.MeshBasicMaterial({color:new T.Color(c).convertSRGBToLinear().multiplyScalar(k*.42),side:T.DoubleSide});
    s.add(new T.Mesh(new T.BoxGeometry(10,6,10),em(0xd8cdbd,.75)));
    const add=(w,h,x,y,z,ry,rx,c,k)=>{ const m=new T.Mesh(new T.PlaneGeometry(w,h),em(c,k)); m.position.set(x,y,z); m.rotation.set(rx,ry,0); s.add(m); };
    add(4,4,0,0,4.9,Math.PI,0,0xeaf3ff,7); add(2,3,-4.9,.4,-1,Math.PI/2,0,0xeaf3ff,4); add(3,3,0,2.9,0,0,Math.PI/2,0xffe6c2,4); add(10,10,0,-2.9,0,0,-Math.PI/2,0xa98256,.6);
    const g=new T.PMREMGenerator(renderer); env=g.fromScene(s,.03).texture; g.dispose();
    const grad=(stops)=>{ const c=document.createElement('canvas'); c.width=4; c.height=256; const x=c.getContext('2d'), q=x.createLinearGradient(0,0,0,256); stops.forEach(([a,b])=>q.addColorStop(a,b)); x.fillStyle=q; x.fillRect(0,0,4,256); const t=new T.CanvasTexture(c); t.encoding=T.sRGBEncoding; return t; };
    bgDoll=new T.Color(0xe9e4db).convertSRGBToLinear();
    const dome=new T.Mesh(new T.SphereGeometry(60,32,16),new T.MeshBasicMaterial({map:grad([[0,'#8fb9e6'],[.42,'#cfe3f5'],[.5,'#f3f3ee'],[.56,'#cfcabf'],[1,'#b9b3a8']]),side:T.BackSide,color:new T.Color(1.15,1.15,1.15)}));
    dome.position.set(2.9,1.5,-6.4); bgWalk=dome; rg.add(dome);
  }

  // ---------- 繪製 ----------
  let rtLive,rtS,rtA; const qs=new T.Scene(), qc=new T.OrthographicCamera(-1,1,1,-1,0,1), quad=new T.Mesh(new T.PlaneGeometry(2,2)); qs.add(quad); quad.frustumCulled=false;
  const VS='varying vec2 v;void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}';
  const mAcc=new T.ShaderMaterial({uniforms:{t:{value:null},a:{value:1}},vertexShader:VS,fragmentShader:'uniform sampler2D t;uniform float a;varying vec2 v;void main(){gl_FragColor=vec4(min(texture2D(t,v).rgb,vec3(6.)),a);}',transparent:true,depthTest:false,depthWrite:false});
  const mOut=new T.ShaderMaterial({uniforms:{t:{value:null},e:{value:1}},vertexShader:VS,depthTest:false,depthWrite:false,fragmentShader:`
    uniform sampler2D t;uniform float e;varying vec2 v;
    vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
    float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
    void main(){vec3 c=max(texture2D(t,v).rgb,0.)*e;vec2 q=v-.5;c*=1.-dot(q,q)*.22;c=aces(c);
      c=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(1./2.4))-.055,step(.0031308,c));gl_FragColor=vec4(c+(h(gl_FragCoord.xy)-.5)/255.,1.);}`});
  const g2=renderer.capabilities.isWebGL2;
  let W=0,H=0;
  function targets(w,h){
    if(w===W&&h===H) return; W=w;H=h; [rtLive,rtS,rtA].forEach(t=>t&&t.dispose());
    const gl=renderer.getContext(), fl=g2&&gl.getExtension('EXT_color_buffer_float')&&gl.getExtension('EXT_float_blend')&&gl.getExtension('OES_texture_float_linear');
    const o={type:T.HalfFloatType,format:T.RGBAFormat,minFilter:T.LinearFilter,magFilter:T.LinearFilter,stencilBuffer:true};
    rtLive=g2?new T.WebGLMultisampleRenderTarget(w,h,o):new T.WebGLRenderTarget(w,h,o); rtS=new T.WebGLRenderTarget(w,h,o);
    rtA=new T.WebGLRenderTarget(w,h,{...o,type:fl?T.FloatType:T.HalfFloatType,depthBuffer:false}); n=0;
  }
  function draw(m,rt){ quad.material=m; const ac=renderer.autoClear; renderer.autoClear=false; renderer.setRenderTarget(rt||null); renderer.render(qs,qc); renderer.autoClear=ac; }
  function show2(t){ mOut.uniforms.t.value=t.texture; mOut.uniforms.e.value=walk?1.06:.86; draw(mOut,null); }
  function live(){ setLights(-1); renderer.setRenderTarget(rtLive); renderer.render(scene,camera); show2(rtLive); }
  function sample(){
    setLights(n); camera.setViewOffset(W,H,halton(n+1,2)-.5,halton(n+1,3)-.5,W,H);
    renderer.setRenderTarget(rtS); renderer.render(scene,camera); camera.clearViewOffset();
    mAcc.uniforms.t.value=rtS.texture; mAcc.uniforms.a.value=1/(n+1); draw(mAcc,rtA); n++;
  }
  const last=new T.Matrix4(), lastP=new T.Matrix4(); let ms=30;
  function size(){ const s=new T.Vector2(); renderer.getDrawingBufferSize(s); const k=MOBILE?Math.min(1,1100/Math.max(s.x,s.y)):Math.min(1,2200/Math.max(s.x,s.y)); targets(Math.max(2,Math.round(s.x*k)),Math.max(2,Math.round(s.y*k))); }
  function tick(){
    if(busy) return; size(); step(); camera.updateMatrixWorld();
    if(dirty||!last.equals(camera.matrixWorld)||!lastP.equals(camera.projectionMatrix)){ last.copy(camera.matrixWorld); lastP.copy(camera.projectionMatrix); dirty=false; n=0; idle=0; live(); return; }
    if(++idle<8||n>=MAXN) return;
    const t0=performance.now(); let c=0; do { sample(); c++; } while(n<MAXN&&c<8&&performance.now()-t0<14&&ms<14);
    ms=(performance.now()-t0)/c; if(n>=12||n===MAXN) show2(rtA);
  }

  // ---------- 站在房間裡 ----------
  let keyMove=0;
  const okAt=(x,y)=>{ const pad=18;
    if(show.furn&&furn.some(f=>{const A=fp(f);return +f.H>110&&x>A.x0-8&&x<A.x1+8&&y>A.y0-8&&y<A.y1+8;})) return false;
    if(openings.some(o=>o.kind!=='win'&&inFocusDoor(o)&&(o.v?Math.abs(x-(o.x0+o.x1)/2)<40&&y>o.y0+12&&y<o.y1-12:Math.abs(y-(o.y0+o.y1)/2)<40&&x>o.x0+12&&x<o.x1-12))) return true;
    return rooms.some((r,i)=>inFocus(i)&&r.rs.some((q,j)=>{ if(x<q[0]||x>q[2]||y<q[1]||y>q[3]) return false;
      return [[x-pad,y],[x+pad,y],[x,y-pad],[x,y+pad]].every(p=>inRoom(p,r)); })); };
  const inFocusDoor=o=>{ const a=o.v?[(o.x0-20),(o.y0+o.y1)/2]:[(o.x0+o.x1)/2,o.y0-20], b=o.v?[(o.x1+20),(o.y0+o.y1)/2]:[(o.x0+o.x1)/2,o.y1+20]; return roomAt(...a)>=0&&roomAt(...b)>=0; };
  function aim(){ camera.rotation.order='YXZ'; camera.rotation.set(pitch,yaw,0); }
  function move(d){ const x=camera.position.x/K, y=-camera.position.z/K, a=x-Math.sin(yaw)*d, b=y+Math.cos(yaw)*d; if(okAt(a,b)) camera.position.set(a*K,1.5,-b*K); else if(okAt(a,y)) camera.position.x=a*K; else if(okAt(x,b)) camera.position.z=-b*K; }
  function step(){ if(walk&&keyMove) move(keyMove*3); if(walk) aim(); }
  function setWalk(on){
    if(on===walk) return;
    if(on&&focusRooms===null) setFocus(units[0].rs);
    walk=on; controls.enabled=!on; shellKey='';
    document.getElementById('tWalk').setAttribute('aria-pressed',on); document.getElementById('walkPad').hidden=!on;
    if(on){
      const fb=bbox(focusRooms), d=openings.find(o=>/入口門/.test(o.n)&&inBox((o.x0+o.x1)/2,(o.y0+o.y1)/2,fb,15));
      const main=focusRooms.map(i=>rooms[i]).filter(indoor).sort((a,b)=>area(b)-area(a))[0]||rooms[focusRooms[0]];
      const c=[(Math.min(...main.rs.map(q=>q[0]))+Math.max(...main.rs.map(q=>q[2])))/2,(Math.min(...main.rs.map(q=>q[1]))+Math.max(...main.rs.map(q=>q[3])))/2];
      let p=c; if(d){ const m=[(d.x0+d.x1)/2,(d.y0+d.y1)/2], up=roomAt(m[0],m[1]+25)>=0?1:-1; p=[m[0]+(m[0]>c[0]?14:-14),m[1]+up*26]; }
      camera.fov=view.clientWidth<view.clientHeight?80:72; camera.near=.05; camera.updateProjectionMatrix();
      camera.position.set(p[0]*K,1.5,-p[1]*K);
      const tx=c[0]-p[0], ty=c[1]-60*Math.sign(p[1]-c[1])-p[1]; yaw=Math.atan2(-tx,ty)+(tx<0?-.0:0); pitch=-.2; aim();
      quietView();
    } else { camera.fov=40; camera.near=.5; camera.updateProjectionMatrix(); camera.rotation.order='XYZ'; frame(false); }
    setHint(defaultHint()); rebuild();
  }
  const area=r=>r.rs.reduce((s,q)=>s+(q[2]-q[0])*(q[3]-q[1]),0);
  function look(dx,dy){ const k=camera.fov/180*Math.PI/view.clientHeight; yaw+=dx*k; pitch=Math.max(-1.2,Math.min(1.1,pitch+dy*k)); }

  // ---------- 對外 ----------
  function build(){   // 每次重畫平面模型後呼叫
    if(!RENDER) return;
    const key=[floorKey,focusRooms,lowWall,show.open,walk].join('/');
    if(key!==shellKey){ shellKey=key; buildShell(); }
    while(items.children.length) items.remove(items.children[0]);
    const done=new Set(); if(show.furn) furn.forEach(f=>{ if(inFocus(roomOf(f))&&placeItem(f)) done.add(f); });
    group.children.forEach(m=>{ if(!m.isMesh) return; const f=m.userData.item; m.visible=!!(f&&!done.has(f)); if(m.visible) m.material.color.convertSRGBToLinear(); });
    scene.background=walk?null:bgDoll; bgWalk.visible=walk; dirty=true;
  }
  function set(on){
    if(on&&!ready){ makeMaterials(); M.steelD=new T.MeshStandardMaterial({color:lin(0xb9bdc0),roughness:.3,metalness:.85,side:T.DoubleSide}); initLights(); initEnv(); ready=true; }
    if(!on&&walk) setWalk(false);
    RENDER=on; rg.visible=on; ground.visible=!on; hemi.visible=!on; sun.visible=!on;
    renderer.physicallyCorrectLights=on; camera.near=on?.5:.1; camera.updateProjectionMatrix(); scene.environment=on?env:null; shellKey='';
    document.getElementById('tRender').setAttribute('aria-pressed',on); document.getElementById('tWalk').hidden=!on;
    if(on) quietView(); else { renderer.setRenderTarget(null); setBg(); if(focusRooms){ show.name=show.dim=show.gap=true; syncToggles(); } }
    rebuild(); if(focusRooms) frame(false);
  }
  async function shot(px){   // 高解析度輸出；分批算，畫面才不會卡住
    busy=true; const helpers=group.children.filter(c=>!c.isMesh); helpers.forEach(h=>h.visible=false);
    const k=(px||2400)/view.clientWidth, w=Math.round(view.clientWidth*k), h=Math.round(view.clientHeight*k), pr=renderer.getPixelRatio(), N=MOBILE?48:160;
    try {
      renderer.setPixelRatio(1); renderer.setSize(w,h,false); targets(w,h); camera.updateMatrixWorld(); n=0;
      while(n<N){ const t=performance.now(); do sample(); while(n<N&&performance.now()-t<60); setHint(`正在輸出渲染圖… ${Math.round(n/N*100)}%`); await new Promise(r=>setTimeout(r)); }
      show2(rtA); return renderer.domElement.toDataURL('image/png');
    } finally { helpers.forEach(h=>h.visible=true); renderer.setPixelRatio(pr); renderer.setSize(view.clientWidth,view.clientHeight,false); W=0; busy=false; dirty=true; setHint(defaultHint()); }
  }
  return {set,build,tick,setWalk,shot,look,move,hold:v=>keyMove=v,get walk(){return walk;},get busy(){return busy;},get n(){return n;},
          pose(x,y,yw,pt){ camera.position.set(x*K,1.5,-y*K); yaw=yw; pitch=pt; }, _L:L};
})();
