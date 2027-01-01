// Multi-plane travel through painted environments. The virtual camera moves in
// metres relative to the far painting. Foreground geometry, articulated flight,
// paper, light and particles are projected separately at the requested instant.
'use strict';
window.epvStage = (() => {
  const { PI, sin, cos, min, max, exp, sqrt, abs, pow } = Math, tau=PI*2;
  const clamp = n => max(0,min(1,n)), frac = n => n-Math.floor(n);
  const ease = n => clamp(n)**2*(3-2*clamp(n));
  const mix = (a,b,t) => a+(b-a)*t;
  const rand = i => frac(sin(i*23.274 + 12.83)*43758.54);
  // Arrival time, dolly (positive = move towards the horizon), truck, lift,
  // bank and vertical point of interest. The final shot blends into the first.
  const routes = {
    witness: [[0, .19,-.07,.07,0,.52],[6,.14,0,0,0,.50],[12,.08,.06,-.1,0,.46],[20,-.09,-.05,.12,.14,.49]],
    deep: [[0,.14,.085,.045,-.04,.5],[6,.17,-.08,-.12,.12,.49],[13,-.13,.08,.13,-.045,.44],[20,.12,.12,.03,.02,.415]],
    sayan: [[0,.13,.06,.053,0,.48],[6.7,.16,.049,.062,-.018,.54],[13,.12,.04,-.087,.013,.47],[20,.14,.084,.026,0,.515]],
    grove: [[0,-.17,.018,.03,0,.55],[6,.12,.052,.05,0,.51],[12,-.07,-.04,.22,.03,.46],[19,.06,-.025,-.046,0,.38]],
    cloud: [[0,-.11,.05,.1,.045,.56],[6,.12,.11,.035,-.018,.28],[12,.13,-.052,.04,.015,.51],[20,.22,.015,-.08,0,.51]],
    orbit: [[0,.105,-.04,.02,.08,.51],[6,.17,.08,.03,-.15,.51],[12,.14,.015,.02,.28,.50],[20,.18,-.12,-.02,-.10,.54]],
    dunes: [[0,.135,.09,.04,.012,.55],[6,.2,-.015,.07,0,.5],[12,.18,0,-.085,.012,.53],[19,-.13,.022,.20,.06,.41]],
    alchemy: [[0,.1,.13,-.04,-.025,.57],[6,.16,-.04,-.065,.04,.52],[12,.19,.03,.07,0,.51],[19,-.105,-.055,.12,-.05,.49]],
    science: [[0,.11,.074,-.05,0,.53],[5,.21,-.018,0,.165,.5],[11,.13,.105,.07,-.14,.48],[18,-.20,-.04,.08,.17,.5]],
    peaks: [[0,.13,.072,.07,-.01,.54],[6,.2,-.07,.025,.05,.57],[12,.16,.08,-.19,-.12,.52],[19,-.12,.105,.14,.075,.45]],
    coast: [[0,.17,.07,.05,.01,.57],[6,.14,-.10,-.06,.04,.54],[12,.12,.11,.05,-.055,.5],[19,-.12,-.055,.12,.025,.46]],
    library: [[0,.2,.02,.08,0,.52],[6,.085,-.03,-.07,.04,.51],[12,.135,.08,.08,-.035,.5],[19,.18,.02,-.035,.03,.54]],
    home: [[0,0,0,0,0,.5],[4.2,.16,.05,-.05,.015,.55],[8.2,.075,.02,.02,-.025,.5],
      [15,.15,-.09,.05,.035,.54],[18.6,.12,.045,.06,0,.52],[21.8,.09,0,.09,0,.54],
      [29.9,-.08,.11,.05,-.04,.46],[33.5,.19,-.03,-.13,.06,.58],[36.1,-.075,.05,.03,0,.5],[38.4,0,0,0,0,.5]],
  };

  function scene(canvas,spec,{art,cover,lake}) {
    if (['joinery','finish','turning'].includes(spec.kind)) return epvWood.scene(canvas,spec.kind,art);
    if (epvTopics.has(spec.kind)) return epvTopics.scene(canvas,spec.kind,art);
    const kind=spec.kind, route=routes[kind], length=spec.lake ? 40 : 28;
    const first=canvas.getContext('2d',{alpha:false});
    const buffer=document.createElement('canvas');
    const second=buffer.getContext('2d',{alpha:false});
    let c,W,H,U,cam,t,shot,u,F;
    const seed = spec.seed%979, handed = seed%2===0 ? 1 : -1;
    const palette = ['#f9dc92','#ffe3ba','#ffe7a8','#b5edff','#e0dbff'];
    const light=palette[seed%palette.length];

    function shape(points,fill,line,stroke=1) {
      c.beginPath();
      for (const [x,y] of points) c.lineTo(x,y);
      if (fill) { c.closePath(); c.fillStyle=fill; c.fill(); }
      if (line) { c.lineWidth=stroke; c.strokeStyle=line; c.stroke(); }
    }
    function oval(x,y,rx,ry,fill,rot=0) {
      c.beginPath();
      c.ellipse(x,y,rx,ry,rot,0,tau);
      c.fillStyle=fill;
      c.fill();
    }
    function glow(x,y,r,color,power=1) {
      const v=c.createRadialGradient(x,y,0,x,y,r);
      v.addColorStop(0,color); v.addColorStop(.35,color+'6a'); v.addColorStop(1,color+'00');
      c.save();
      c.globalCompositeOperation='screen';
      c.globalAlpha=clamp(power);
      c.fillStyle=v; c.fillRect(x-r,y-r,2*r,2*r);
      c.restore();
    }
    function project(x,y,z) {
      const scale=F/max(.025,z-cam.z);
      const a=(x-cam.x)*scale, b=(y+cam.y)*scale;
      return [W/2+a*cam.ca-b*cam.sa,H/2+b*cam.ca+a*cam.sa,scale];
    }

    // A cloud of points in a frustum. Nearby particles cross the lens faster.
    function drift(n,speed,color,mode) {
      c.save();
      const fall=mode==='snow' || mode==='leaf';
      const stars=mode==='stars';
      for (let i=1; i<=n; i++) {
        const a=i+seed,b=rand(a),q=rand(a+178),p=rand(a+264);
        const z=.22+1.5*frac(p-(stars?t*speed:0)), d=z-cam.z;
        if (d<=.06) continue;
        const x=(b-.5)*2.35+.04*sin(1.8*t+q*15);
        const y=(frac(q+t*speed*(fall?1:-1)*(.6+b))-.5)*1.9;
        const [sx,sy,k]=project(x,y,z);
        if (sx< -30||sy< -30||sx>W+30||sy>H+30) continue;
        const r=max(.6,k*(.00055+.0013*q));
        const intensity=clamp((d-.06)*4)*clamp((1.72-z)*5)*(.49+.35*sin(3*t+a));
        c.globalAlpha=intensity;
        if (mode==='leaf') {
          leaf(sx,sy,5*r,a+t*1.8,b>.55?'#bb6124':'#de9429');
        } else if (stars) {
          shape([[sx,sy],[sx+(sx-W/2)*.006/d,sy+(sy-H/2)*.006/d]],null,color,r);
        } else {
          oval(sx,sy,r,r,color);
          if (mode==='pollen' && q>.65) glow(sx,sy,r*5,color,intensity*.44);
        }
      }
      c.restore();
    }
    function leaf(x,y,size,a,color) {
      c.save(); c.translate(x,y); c.rotate(a);
      c.scale(size,max(.1,abs(cos(a*.65)))*size);
      c.beginPath(); c.moveTo(-1,0);
      c.bezierCurveTo(-.51,-.52,.3,-.62,1,0);
      c.bezierCurveTo(.35,.48,-.5,.52,-1,0); c.fillStyle=color; c.fill();
      shape([[-1.26,.035],[.85,0]],null,'#fce09a',.058);
      c.restore();
    }

    // Place winged subjects in the same camera as the landscape.
    function wings(x,y,z,size,phase,bank,type) {
      const [cx,cy,k]=project(x,y,z);
      const width=k*size;
      if (cx< -width || cx>W+width || cy< -width || cy>H+width) return;
      if (type!=='butterfly') return bird(type,width,cx,cy,phase,bank);
      const body='#63381c';
      const ca=cos(bank),sa=sin(bank);
      const pt=(a,b,d)=>project(x+size*(a*ca-b*sa),y+size*(b*ca+a*sa),z+size*d);
      // A hinged pair of forewings and two shorter scalloped hindwings.
      const angle=.32+.84*(.5+.5*sin(phase));
      for (const side of [-1,1]) {
        for (const rear of [true,false]) {
          const tilt=angle+(rear?.17*cos(phase):0);
          const p=(r,f)=>{
            const a=f*PI;
            const b=rear?.71:.87;
            const edge=(sin(a)**.56)*(rear?.77+.046*sin(10*a):1-.078*cos(5*a));
            const len=r*edge;
            const d=rear?-.037+b*f:-1+b*1.21*f;
            return pt(side*(.027+len*cos(tilt)),d*r-.12*len*sin(tilt),-len*sin(tilt));
          };
          const outline=r=>Array.from({length:53},(_,i)=>p(r,i/52));
          shape(outline(1),'#4c210c','#fac451',width*.014);
          const silk=c.createLinearGradient(cx,cy-width,cx,cy+width*.75);
          for (const [offset,color] of [[0,'#fff3a2'],[.37,'#ffc33c'],[.61,'#c86115'],[1,'#ffcb46']]) silk.addColorStop(offset,color);
          for (let j=0;j<9;j++) {
            const f=j/9;
            const cell=[p(.12,f+.05),p(.59,f+.012),p(.87,f+.022),p(.91,f+.05),p(.84,f+.093),p(.54,f+.104)];
            shape(cell,silk,'#693514',.65);
            const [px,py]=p(.958,f+.05);
            oval(px,py,.013*width,.016*width,'#fff2b1');
          }
        }
        shape([pt(0,-.105,0),pt(side*.105,-.285,0),pt(side*.173,-.315,0)],null,body,width*.017);
      }
      oval(cx,cy,width*.042,width*.198,body,bank);
      oval(cx,cy,width*.013,width*.147,'#ffcf69',bank);
    }

    // In units of half a wingspan, viewed slightly from above. Keep the
    // shoulder, neck and skull together even when the camera rolls. The
    // wrist follows the elbow, then the long primaries flex under load.
    function bird(type,width,cx,cy,phase,bank) {
      const eagle=type==='eagle', swallow=type==='swallow';
      const ink=eagle?'#281d1a':'#12242c';
      const light=eagle?'#ebbb74':swallow?'#80abbb':'#d2bd9d';
      const detail=width>64;
      c.save();
      c.translate(cx,cy);
      c.rotate(bank);
      c.scale(width,width);
      c.lineJoin=c.lineCap='round';
      const gradient=(x,y,dx,dy,...colors)=>{
        const g=c.createLinearGradient(x,y,dx,dy);
        colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));
        return g;
      };
      const path=(d,fill,stroke,line=.003)=>{
        const outline=new Path2D(d);
        if (fill) { c.fillStyle=fill; c.fill(outline); }
        if (stroke) { c.lineWidth=line; c.strokeStyle=stroke; c.stroke(outline); }
      };
      // One tapered quill, with a bowed shaft, asymmetric vanes and a
      // narrow rim that catches the light. Adjacent feathers overlap.
      function plume(a,b,r,tone,rim,curve=0) {
        const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
        c.save();
        c.translate(...a); c.rotate(Math.atan2(dy,dx));
        c.beginPath(); c.moveTo(0,0);
        c.bezierCurveTo(.25*len,-r+curve,.83*len,-r+curve,len,-.19*r);
        c.bezierCurveTo(1.05*len,.36*r,.82*len,.91*r+curve,.42*len,.88*r+curve);
        c.quadraticCurveTo(.18*len,.74*r,0,0);
        c.fillStyle=tone; c.fill();
        c.strokeStyle=rim; c.lineWidth=.0019; c.stroke();
        if (detail) {
          c.beginPath(); c.moveTo(.08*len,0);
          c.quadraticCurveTo(.52*len,curve,.96*len,-r*.06);
          c.strokeStyle='#fff0c758'; c.lineWidth=.0016; c.stroke();
          if (r>.026) {
            c.beginPath();
            for (let j=1;j<8;j++) {
              const k=.24+.077*j;
              c.moveTo(len*k,curve*2*k*(1-k));
              c.lineTo(len*(k+.09),-r*.54+curve*2*k*(1-k));
            }
            c.strokeStyle='#1615255e'; c.lineWidth=.0016; c.stroke();
          }
        }
        c.restore();
      }
      if (swallow) {
        for (const sign of [-1,1]) {
          c.save(); c.scale(sign,1);
          path('M-.01 .10 Q.055 .36 .22 .566 Q.131 .23 .067 .087Z',
            gradient(0,.12,.08,.48,'#496a75',ink,'#102839'),ink);
          path('M.049 .161 L.135 .357 L.084 .195Z','#f4ebc9');
          c.restore();
        }
      } else {
        for (let j=-5;j<=5;j+=(detail?1:2)) {
          const f=j/5, fan=.147+.026*cos(phase);
          plume([f*.035,.088],[f*fan,.355-.05*f*f],detail?.034:.063,
            eagle?gradient(0,0,.29,0,'#564234','#b99a77','#e2d4b6','#fff8df'):'#3c3d3c',
            eagle?'#7d6040':'#aa916b');
        }
      }
      for (const sign of [-1,1]) {
        c.save();
        c.scale(sign,1);
        const joint=sin(phase)*(eagle?.143:.46), wrist=sin(phase-.68)*(eagle?.124:.32);
        const shoulder=sin(joint), tip=sin(joint+wrist);
        const reach=r=>min(.49,r)*cos(joint)+max(0,r-.49)*cos(joint+wrist);
        const lift=r=>min(.49,r)*shoulder+max(0,r-.49)*tip-.08*r*r;
        const leading=r=>-.088-.055*sin(PI*r)+.037*sin(2*PI*r);
        const pos=(r,y)=>[reach(r),lift(r)+y];
        if (swallow) {
          // Scythe-shaped wings with the narrow hand swept behind the wrist.
          const sail=gradient(0,-.106,.02,.124,'#4c7581','#1b394e','#112537');
          const p=[pos(.03,-.052),pos(.16,-.114),pos(.44,-.128),pos(.63,-.062),
                   pos(.82,.085),pos(1,.29),pos(.63,.083),pos(.29,.073),pos(.03,.098)];
          c.beginPath(); c.moveTo(...p[0]); c.bezierCurveTo(...p[1],...p[2],...p[3]);
          c.quadraticCurveTo(...p[4],...p[5]); c.bezierCurveTo(...p[6],...p[7],...p[8]);
          c.closePath(); c.fillStyle=sail; c.fill(); c.lineWidth=.005; c.strokeStyle=ink; c.stroke();
          for (let j=0;j<10;j++) {
            const f=j/9;
            plume(pos(.11+.28*f,-.041),pos(.23+.77*f,.091-.032*sin(PI*f)+.203*f**3),.044-.022*f,
              j%2?'#182b3c':'#223c49','#728586',-.049);
          }
        } else {
          const wing=gradient(0,-.17,0,.16,'#b18456','#65412a','#443026','#332723');
          const outline=[];
          for(let j=0;j<=24;j++) {
            const r=.026+.68*j/24;
            outline.push(pos(r,leading(r)));
          }
          for(let j=24;j>=0;j--) {
            const r=.026+.68*j/24;
            outline.push(pos(r,.088+.039*sin(PI*r)));
          }
          shape(outline,eagle?wing:'#615347',ink,.004);
          // Splayed outer flight feathers with free, individually curved tips.
          const tips=detail?8:5;
          for(let j=0;j<=tips;j++) {
            const f=j/tips;
            const end=.71+.306*sin(f*2.39)+.013*cos(7*j);
            const flex=.026*sin(phase-.8+f)*f+.012*sin(j*1.68);
            const a=pos(.435+.10*f,.051-.156*f),b=pos(end,.166-.387*f+flex);
            plume(a,b,(.053-.026*f)*8/tips,gradient(0,-.04,0,.04,'#211d21','#3d3030','#584235','#211c20'),
              '#211e20',.024-.063*f);
          }
          for(let i=detail?15:-1;i>=0;i--) {
            const r=.061+i*.034;
            const a=pos(r,leading(r)+.051);
            const b=pos(r+.015+.154*r,.132+.039*sin(PI*r*1.34)+.008*sin(6*i));
            plume(a,b,.038,gradient(0,-.04,0,.04,'#372a29','#674733','#483331','#271f20'),
              '#322527',-.012);
          }
          const rows=detail?3:0;
          for(let j=0;j<rows;j++) {
            const count=16+3*j;
            for(let i=count;i>=0;i--) {
              const r=.044+i*.59/count, noise=rand(29*j+i);
              const root=leading(r), len=.163-.044*j+.021*noise;
              const tone=eagle?gradient(0,-.041,0,.044,'#493226',noise>.58?'#986438':'#775237','#50321e'):'#716050';
              plume(pos(r,root),pos(r+.014+.098*r,root+len),.036-.003*j,
                tone,'#d6a366ab',-.012);
            }
          }
          const rim=outline.slice(0,25);
          shape(rim,null,light,.004);
        }
        c.restore();
      }
      // Tapered mantle, shoulders and nape overlap the roots of both wings.
      const mantle=gradient(-.095,0,.098,0,ink,eagle?'#775539':'#386077',
        eagle?'#a97548':'#335168',ink);
      path('M-.047 -.112 Q-.15 -.041 -.058 .185 Q0 .223 .058 .185 Q.15 -.041 .047 -.112Z',mantle,ink,.004);
      if (detail) {
        for (let j=0;j<6;j++) for (let i=-3;i<=3;i++) {
          const x=(i+(j%2)*.29)*(.018+.002*j), y=.112-j*.038;
          plume([x,y-.056],[x*.75,y+.048*(1-abs(x)*4)],.019,
            eagle?['#65422e','#563929','#785331'][(i+3+j)%3]:'#18364d',
            eagle?'#c1905fc9':'#7394a2');
        }
      }
      c.save();
      c.rotate(-bank*.61+.05*sin(phase*.38));
      if (eagle) {
        // White hood, swept hackles, brow, iris, nostril and hooked bill.
        const cream=gradient(-.105,-.188,.09,-.113,'#a98661','#ffe9b7','#fffae3','#d5b180');
        path('M-.093 -.044 Q-.076 -.11 -.079 -.173 C-.087 -.297 .084 -.323 .105 -.218 Q.097 -.12 .059 -.112 L.087 -.025 L.033 -.044 L.016 -.009 L-.026 -.054 L-.069 -.022 L-.066 -.071Z',cream,'#513823',.005);
        for(let j=-5;j<=4;j++) {
          const x=j*.014;
          plume([x,-.18+.004*j],[x*1.33,-.036-.024*rand(j+24)],.015,
            gradient(0,-.017,0,.017,'#ebc995','#fff6d9','#d5b687'),'#9f775961',.007);
        }
        const amber=gradient(.079,-.228,.167,-.159,'#fff599','#ffba23','#ab5114');
        path('M.068 -.212 C.108 -.238 .188 -.211 .166 -.146 Q.147 -.186 .081 -.183 L.063 -.181Z',amber,'#502d0a',.005);
        path('M.071 -.186 Q.122 -.192 .148 -.168 L.074 -.155Z','#e69a1c','#65401d',.004);
        oval(.11,-.207,.009,.0045,'#6c4214',.17);
        oval(.033,-.207,.026,.023,'#683e1a');
        oval(.033,-.207,.020,.019,'#ffb82a');
        oval(.035,-.207,.012,.013,'#101014');
        oval(.039,-.213,.0045,.0045,'#fff9ea');
        path('M-.018 -.252 Q.021 -.261 .086 -.23 Q.052 -.224 .011 -.234Z','#fffbee','#c89759',.003);
        for (let i=0;i<11;i++) {
          const y=-.26+i*.008;
          shape([[-.004,y],[-.046,y+.012],[-.064,y+.025]],null,'#a773435c',.002);
        }
      } else {
        const long=swallow?0:.107;
        if (long) path('M-.046 -.094 Q-.058 -.23 -.015 -.316 L.042 -.277 Q.009 -.191 .046 -.074Z',ink);
        c.translate(0,-long);
        path('M-.067 -.101 Q-.116 -.228 .024 -.251 Q.119 -.24 .08 -.137 L.028 -.086Z',
          gradient(-.061,-.24,.064,-.138,'#4d7182','#122436','#142538'),ink);
        path('M.063 -.195 L.164 -.176 L.062 -.159Z',swallow?'#332425':'#e0a044',ink,.006);
        path('M-.044 -.154 Q.011 -.128 .067 -.174 L.041 -.098 Q-.002 -.081 -.044 -.154Z',
          swallow?'#b9552e':'#f5edd0');
        oval(.039,-.202,.018,.019,'#ebc88d');
        oval(.042,-.201,.014,.016,'#090f16');
        oval(.047,-.207,.005,.005,'#ffffff');
      }
      c.restore(); c.restore();
    }
    function flock(count) {
      for (let i=0;i<count;i++) {
        const n=Math.ceil(i/2), side=i%2?1:-1;
        wings((u-.5)*.45+side*n*.064,-.19+sin(4*u+i)*.022,.87-.042*n,.034,
          12*t+1.3*i,.18*sin(4*u+i),'goose');
      }
    }

    // A long-lens view of the book. Each leaf rotates about the same spine.
    // Draw the artwork in reading order in ONE transform per face. Mirroring
    // individual strips reverses detail locally even if the strip order is right.
    function book(home,returning=false) {
      const h=home?.90:1.065, open=home?1:ease((u-.23)*2.12);
      const width=min(.20*F/(.68-cam.z),.413*W,H/(2*h+.76));
      const rest=.105, angle=f=>mix(rest,PI-rest,f);
      const f=home ? (returning?5:clamp((t-8.82)/5.12)*5) : 0;
      const n=Math.floor(f), turn=ease((frac(f)-.35)/.65);
      const print=i=>home ? (i>=5?art[6]:art[7+i]) : art[2];
      c.save();
      c.translate(W/2-.49*width*(1-open)-cam.x*F*.38,H*.514+cam.y*F*.36);
      c.rotate(Math.atan2(cam.sa,cam.ca));
      c.scale(width,width);
      c.imageSmoothingEnabled=true;
      c.imageSmoothingQuality='high';
      const wash=(a,b,stops)=>{
        const g=c.createLinearGradient(a,0,b,0);
        for (const [pos,color] of stops) g.addColorStop(pos,color);
        return g;
      };
      function leafAt(theta,draw) {
        const dx=cos(theta);
        if (abs(dx)*width<.45) return;
        c.save();
        c.transform(abs(dx),-.306*sin(theta)*Math.sign(dx),0,1,0,0);
        draw(dx>0?0:-1,Math.sign(dx));
        c.restore();
      }
      // The boards, gilt page edges and ribbon are below the moving leaf.
      function board(theta,thick) {
        leafAt(theta,(x,side)=>{
          const left=x*1.042;
          c.save();
          c.shadowBlur=.086*width;
          c.shadowColor='#210d07be'; c.shadowOffsetY=width*.064;
          c.fillStyle='#492516';
          c.fillRect(left,-h-.037,1.042,2*h+.116);
          c.restore();
          c.fillStyle=wash(0,side,[[0,'#271505'],[.12,'#7d4826'],[.93,'#67321c'],[1,'#46200e']]);
          c.fillRect(left,-h-.044,1.042,2*h+.098);
          c.strokeStyle='#d0994b'; c.lineWidth=.003;
          c.strokeRect(left+.014,-h-.028,1.013,2*h+.066);
          if (!thick) return;
          for(let j=9;j>=0;j--) {
            c.fillStyle=['#bf8c49','#f7e3b9','#977246','#ecd9b4'][j%4];
            c.fillRect(x*(1+j*.0013),-h+.004*j,1+j*.0013,2*h);
          }
        });
      }
      function face(theta,im,isCover=false) {
        leafAt(theta,(x,side)=>{
          c.fillStyle=isCover?'#183b39':'#f5e8c6';
          c.fillRect(x,-h,1,2*h);
          if (im) {
            const full=im.naturalWidth, height=im.naturalHeight;
            const margin=isCover?0:.026;
            const sw=isCover?full:min(full/2,height*(1-margin)/(2*h-2*margin));
            const source=isCover?0:full/2+x*sw;
            c.drawImage(im,source,0,sw,height,x*(1-margin),-h+margin,1-margin,2*(h-margin));
          } else if (isCover) {
            // Bound cloth for a volume with no local jacket.
            c.save();
            c.strokeStyle='#d7b374'; c.lineWidth=.005;
            c.strokeRect(.061,.061-h,.878,2*h-.122);
            c.strokeRect(.075,.075-h,.85,2*h-.15);
            c.translate(.5,0);
            for(let j=0;j<12;j++) {
              c.rotate(PI/6);
              c.beginPath(); c.ellipse(0,-.19,.083,.18,0,0,tau); c.stroke();
            }
            c.restore();
          }
          c.fillStyle=wash(0,side,[[0,'#351905b3'],[.037,'#552f1b57'],[.14,'#fff8db17'],
            [.55,'#f9f3d901'],[.93,'#ffd88f13'],[1,'#51240842']]);
          c.fillRect(x,-h,1,2*h);
          c.strokeStyle='#f5d795b8'; c.lineWidth=.002;
          c.strokeRect(x,-h,1,2*h);
        });
      }
      board(0,true);
      if (open>.5) board(angle(open),open===1);
      if (home || open===1) face(PI-rest,print(n));
      face(rest,print(n+(turn>0?1:0)));
      if (home && turn>0 && n<5) face(angle(turn),print(n+(turn>=.5?1:0)));
      if (!home && open<1) face(angle(open),open<.5?cover:print(0),open<.5);
      c.fillStyle=wash(.115,.21,[[0,'#661b16'],[.33,'#ce5536'],[.73,'#9d3025'],[1,'#631516']]);
      c.beginPath(); c.moveTo(.115,h-.006); c.lineTo(.115,h+.219);
      c.lineTo(.162,h+.15); c.lineTo(.21,h+.219); c.lineTo(.21,h-.006);
      c.fill(); c.restore();
    }
    function science() {
      if (shot===0) {
        const a=.38*sin(t*2.7), r=U*.032, origin=-.13*min(1,W/H);
        const [x,y]=project(origin+.16*min(1,W/H)*sin(a),-.24+.32*cos(a),.48);
        const top=project(origin,-.24,.48);
        shape([top,[x,y]],null,'#2a180e',U*.0031);
        shape([top,[x-1,y]],null,'#f6da91',U*.0011);
        const g=c.createRadialGradient(x-r*.38,y-r*.5,0,x,y,r);
        for (const [f,color] of [[0,'#fffada'],[.28,'#ecc677'],[.62,'#ad6029'],[.87,'#432014'],[1,'#bc7b36']]) g.addColorStop(f,color);
        oval(x,y,r,r,g); glow(x-r*.38,y-r*.45,.41*r,'#fffabe',.63);
      }
      if (shot!==2) return;
      const grid=spec.variant==='code',math=spec.variant==='math';
      const prev=[];
      for(let row=16;row>=0;--row) {
        let last;
        for(let col=0;col<=24;col++) {
          const x=(col-12)*.042, z=.38+.036*row;
          const y=.07+.095*sin(x*11+z*7+t*2.3)*cos(t-.11*row);
          const p=project(x,y,z);
          const color=grid?'#92eaba':math?'#ffc98b':'#acf5ff';
          c.globalAlpha=.46;
          if (last) shape([last,p],null,color,.9);
          if (prev[col]) shape([prev[col],p],null,color,.7);
          c.globalAlpha=.8;
          const r=p[2]*.0019;
          if (grid) c.fillStyle=color,c.fillRect(p[0]-r,p[1]-r,2*r,2*r);
          else oval(p[0],p[1],r,r,color);
          if ((col+row)%11===0) glow(p[0],p[1],r*7,color,.72);
          prev[col]=p; last=p;
        }
      }
      c.globalAlpha=1;
      if (math) {
        for (let i=1;i<=5;i++) {
          const pts=[];
          for(let j=0;j<190;j++) {
            const a=tau*j/189;
            pts.push(project(.134*cos(3*a+t),.14*sin(2*a+i*.05),.67+.09*sin(5*a+t)));
          }
          shape(pts,null,'#fff5bbbd',1.2);
        }
      }
    }
    function mist(x,y,width,color,strength) {
      for (let i=0;i<10;i++) {
        const f=frac(.101*i+t*.15);
        glow(x+width*((i%5-2)*.17+.17*sin(f*3+i)),y-f*width*.37,width*(.12+.16*f),
          color,strength*sin(f*PI));
      }
    }
    function rays(x,y,color,n=18) {
      c.save();
      c.globalCompositeOperation='screen';
      for (let i=1;i<=n;i++) {
        const slope=(rand(i)-.5)*1.6+.078*sin(t*.83+i);
        const a=W*slope, b=U*(.012+.048*rand(3*i));
        const g=c.createLinearGradient(x,y,x+a,y+H);
        g.addColorStop(0,color+'50'); g.addColorStop(1,color+'00');
        shape([[x,y],[x+a-b,y+H],[x+a+b,y+H]],g);
      }
      c.restore();
    }
    function ripples(x,y,d,color) {
      c.save();
      c.strokeStyle=color;
      for(let i=1;i<8;i++) {
        const q=frac(i/7+t*.18);
        c.globalAlpha=.52*(1-q);
        c.beginPath(); c.ellipse(x,y,q*d,q*d*.23,0,0,tau); c.lineWidth=1.18; c.stroke();
      }
      c.restore();
    }
    // The Yaga crossing. Work in the illustration's coordinates so the fissure
    // stays on the ice below the hooves, even in a narrow portrait crop.
    function riverIce() {
      const front = clamp((t-14.25)/1.57);
      if (!front) return;
      // Long brittle fractures break into short facets. Anchor the shape to
      // the river, moving only the leading edge, the gap and the water.
      const breaks=[825,769,783,721,705,711,628,644,595,573,589,543];
      const edge=[], lip=[], wall=[];
      for (let i=0; i<=128; i++) {
        const f=i/128;
        if (f>front) break;
        const x=1448*f;
        const step=f*(breaks.length-1), j=Math.floor(step);
        const y=mix(breaks[j],breaks[j+1]??breaks[j],frac(step))+4*rand(i)+8*rand(i>>2);
        const gap=(12+25*rand(j+31)+4*rand(i+127))*ease((front-f)*9)*ease((t-14.6)*.98);
        edge.push([x,y]);
        lip.push([x,y+gap]);
        wall.push([x,y+gap*(.18+.3*rand(i+44))]);
        if (rand(i+912)>.93) {
          const dx=110*(rand(i+4)-.5), dy=26+67*rand(i+17);
          shape([[x,y],[x+.32*dx,y-.31*dy],[x+.67*dx,y-.52*dy],[x+dx,y-dy]],null,'#dafaff84',1.2);
        }
      }
      shape(edge.concat(lip.slice().reverse()),'#031d2bc7');
      shape(edge.concat(wall.reverse()),'#75c8db94');
      shape(edge,null,'#d8fbff88',1.25);
      shape(lip,null,'#e4ffff9b',1.6);
      for (let i=0; i<edge.length; i++) {
        const [x,y]=edge[i], gap=lip[i][1]-y;
        if (gap<3) continue;
        const q=frac(t*.75+rand(i+5));
        const r=gap*(.12+.18*rand(i+50));
        const chip=rand(i+72)*gap*.25;
        shape([[x-7,y],[x-2,y-chip],[x+8,y-2],[x+4,y+chip]],'#dbffff67');
        glow(x,y+gap,3*r,'#88dbeb',.34);
        oval(x,y+.58*gap+sin(i+t*5)*gap*.21,r*.8,1.25,'#b6f7ff93',-.23);
        // Water splashes over the broken edge and subsides.
        const spray=exp(-pow((t-15.2-i*.011)*1.42,2));
        if (spray>.03) oval(x+7*q,y-88*q*(1-q)*spray,1.5,1.8,'#dcfbffaf');
      }
    }

    function water(y,color) {
      c.save();
      c.fillStyle=color;
      for(let i=1;i<185;i++) {
        const z=rand(i*8),x=W*rand(i+96)+U*.014*sin(t*1.3+i);
        c.globalAlpha=.46*pow(.5+.5*cos(4*t+i),4);
        c.fillRect(x,y+z*(H-y)+U*.002*sin(i+t*3),U*(.002+.02*z*rand(i-6)),.4+1.12*z);
      }
      c.restore();
    }
    function ribbon(x,y) {
      c.save();
      c.globalCompositeOperation='screen';
      c.shadowBlur=10; c.shadowColor='#dcf5ff';
      for(let i=0;i<4;i++) {
        c.beginPath();
        c.moveTo(x,y);
        c.bezierCurveTo(x+U*(.23+.03*i)*sin(t),y+H*.25,x+U*.42*cos(t+i*.075),y+H*.36,W*.57,H*1.1);
        c.lineWidth=U*(i?.001:.002); c.strokeStyle=i?'#b8dae779':'#fffaeacd'; c.stroke();
      }
      c.restore();
    }

    function effects(anchor) {
      const [cx,cy]=anchor(.5,.5), at=(x,y,r,color,p)=>glow(...anchor(x,y),r*U,color,p);
      const pulse=.6+.15*sin(t*3.1)+.17*cos(t*1.4);
      const glowBugs=(n=68)=>drift(n,.029,light,'pollen');
      if (kind==='witness') {
        if (!shot) {
          for (const [x,y] of [[.25,.45],[.8,.46]]) {
            const [a,b]=anchor(x,y);
            const dx=W*.41*sin(t*.71+x*20);
            const g=c.createLinearGradient(a,b,a+dx,0);
            g.addColorStop(0,'#e4f8ff78'); g.addColorStop(1,'#bde6ff00');
            shape([[a,b],[a+dx-U*.07,-15],[a+dx+U*.07,-15]],g);
            glow(a,b,U*.026,'#ff4a26',pow(.5+.5*sin(5*t+x),3));
          }
          drift(100,.022,'#dbc692','dust');
        } else if (shot===1) {
          at(.5,.52,.43,'#ffb142',.3+u*.52);
          mist(cx,H*.9,U*.94,'#f9d9a4',.25);
          glowBugs();
        } else if (shot===2) {
          const [x,y]=anchor(.5,.529);
          mist(x,y+.29*U,.8*U,'#e1e3ea',.26);
          at(.5,.521,.18,'#ff9b30',pulse);
          for(let i=0;i<19;i++) {
            const a=PI*frac(i/19+t*.13);
            at(.5+.358*cos(a),.423+.103*sin(a),.018,'#ffc35c',pulse);
          }
          glowBugs(130);
        } else {
          drift(187,.085,'#e9ebff','stars');
          const y=.85-.77*ease(1.7*u);
          const x=.40+.21*ease(1.55*u);
          const k=U*(.085*exp(-6*u)+.004);
          glow(x*W,y*H,4*k,'#f9c678',.8);
          oval(x*W,y*H,k,k*.26,'#fff6c3',-.12);
        }
      } else if (kind==='deep') {
        if (shot<2) {
          drift(212,.09,'#edfcff','snow');
          flock(7);
          if (shot) mist(cx,H*.85,W*.9,'#e1fcff',.21);
        } else {
          at(.50,.318,.24,'#ffbb28',shot===2?pulse:.22);
          rays(cx,H*.14,'#ffd493',11);
          water(H*.77,'#fff4c1');
          drift(29,.08,'#d6b055','leaf');
        }
      } else if (kind==='sayan') {
        if (shot===0) {
          drift(210,.058,'#f4faff','snow');
          at(.77-.18*u,.328,.21,'#ffbc6c',.28*sin(PI*u));
        } else if (shot===1) {
          // Dust beneath the trailing horse, and cloud moving along the ridge.
          mist(...anchor(.414,.755),.26*U,'#f3c689',.36);
          mist(...anchor(.725,.42),.78*U,'#deeaff',.18);
          drift(58,.046,'#fee6b4','dust');
        } else if (shot===2) {
          at(.73-.45*u,.52+.13*sin(PI*u),.155,'#d9faff',.18);
        } else {
          const [x,y]=anchor(.413,.566);
          const flicker=.74+.12*sin(16*t)+.09*sin(23*t)+.05*sin(37*t);
          glow(x,y,.142*U,'#ff8925',flicker);
          mist(x,y,.19*U,'#cbaba2',.32);
          for (let i=0;i<29;i++) {
            const q=frac(rand(i)+t*(.49+.44*rand(72+i)));
            const dx=.036*(rand(i+1)-.5)+q*(.027*sin(t*3+i)-.039*q);
            const dy=q*(.043+.114*rand(i+2));
            glow(x+dx*U,y-dy*U,.0038*U,'#ffcd77',sin(PI*q));
          }
        }
      } else if (kind==='grove') {
        if (!shot) {
          // A bead of dew follows the vein of the leaf into the large drop.
          const f=ease(u*1.44), [x,y]=anchor(.295+.125*f,.385+.149*f);
          const r=U*(.023+.012*f)*(1-ease((f-.82)/.18));
          if (r>.2) {
            oval(x,y+.38*r,1.12*r,.96*r,'#1f351fa3');
            const glass=c.createRadialGradient(x-.36*r,y-.31*r,.1*r,x,y,r);
            for(const [p,col] of [[0,'#fffbcb'],[.21,'#acbc85af'],[.63,'#22351e8e'],[.92,'#faf0aaae'],[1,'#45462e']]) glass.addColorStop(p,col);
            oval(x,y,r,r,glass);
            glow(x-.36*r,y-.31*r,r*.56,'#fff8cc',.89);
          }
          at(.542+.029*sin(5*u),.486-.04*sin(3*u),.084,'#ffe5ad',pulse);
          if (f>.89) ripples(...anchor(.5,.618),U*.145*ease((u-.53)*2.6),'#ffe395');
        }
        if (shot===1 || shot===2) {
          const [a,b]=anchor(.5,shot===1?.21:.20);
          rays(a,b,'#ffeda5',22);
          glow(a,b,U*.25,'#ffeeb4',pulse);
          drift(17,.055,'#edab2a','leaf');
        }
        if (shot===3) {
          const [a,b]=anchor(.5,.71);
          ripples(a,b,(1-ease(u))*U*.48,'#fbe4a2');
          at(.48,.72,.14,'#cfbfff',pulse);
        }
        glowBugs(125);
      } else if (kind==='cloud') {
        drift(78,.04,'#fff1fc','pollen');
        if (shot===0) {
          at(.84,.1,.29,'#f7d6fc',pulse);
          // A loose feather turns in the air above the pillow.
          const [x,y,k]=project(.068+.058*cos(8*u),-.24+.31*u,.73-.125*u);
          const span=k*.052;
          c.save(); c.translate(x,y); c.rotate(.9*sin(t*1.5)+.61);
          c.scale(span,span*(.6+.29*cos(t*2)));
          for (let j=0;j<40;j++) {
            const a=j/40, b=.094*sin(a*PI), w=.31*pow(sin(a*PI),.72);
            for (const side of [-1,1]) {
              shape([[a*2-1,b],[a*2-1+.31*w,b+side*w*.68],[a*2-1+1.27*w,b+side*w]],
                null,side===1?'#f5f0ffac':'#fff7e4c9',.043);
            }
          }
          c.beginPath(); c.moveTo(-1.44,-.12); c.quadraticCurveTo(-.05,.195,1,0);
          c.strokeStyle='#fffaf1'; c.lineWidth=.029; c.stroke(); c.restore();
        }
        if (shot===1) ribbon(...anchor(.51,.21));
        if (shot===2) {
          at(.51,.37,.34,'#ffedcf',pulse);
          mist(cx,H*1.08,W,'#ecd5f6',.24);
        }
        if (shot===3) {
          ribbon(...anchor(.51,.53));
          at(.5,.5,.16,'#ffad54',pulse);
        }
      } else if (kind==='orbit') {
        drift(234,.13,'#e1f8ff','stars');
        if (!shot) {
          at(.64,.21,.27,'#ffa743',pulse);
          // A shuttle overtakes the observer just above the orbital rings.
          const [x,y,k]=project(-.33+.58*u,.032-.129*u,1.04-.62*u);
          const r=k*.039;
          c.save(); c.translate(x,y); c.rotate(-.21);
          for (const sign of [-1,1]) {
            shape([[r,0],[-r,sign*r*.38],[-.59*r,0]],sign<0?'#e6eaff':'#313951','#423349',.65);
            glow(-.82*r,sign*.156*r,.43*r,'#6ff5ff',.98);
            shape([[-.8*r,sign*.107*r],[-.8*r,sign*.211*r],[-r*(1.8+.3*sin(t*18)),sign*.17*r]],'#bcfaffac');
          }
          c.restore();
        }
        if (shot===1) {
          for (let i=-1;i<=1;i++) at(.51+.075*i,.81,.12,'#c9a4ff',.65+.3*sin(12*t+i));
        }
        if (shot>=2) {
          for(let i=0;i<38;i++) {
            const a=i*2.41+.2*t, r=.065+.32*rand(i);
            const d=.15+1.4*frac(.113*i-.19*t);
            const [x,y,k]=project(r*cos(a),r*sin(a),d);
            if (k>0 && d>cam.z+.07 && x>0&&y>0&&x<W&&y<H) {
              const s=.004*k;
              oval(x,y,s*2,.46*s,'#203e4d',a);
              glow(x+s*cos(a),y+s*sin(a),1.5*s,'#7df8ff',.93);
            }
          }
        }
      } else if (kind==='dunes') {
        if (!shot) { water(H*.69,'#ffe4aa'); flock(4); }
        if (shot===1) rays(...anchor(.34+.11*u,.088),'#ffe9ba',9);
        if (shot===2) {
          at(.23,.43,.18,'#fd8a27',.56+.22*sin(13*t));
          at(.77,.43,.18,'#ff8f32',.58+.19*cos(19*t));
        }
        if (shot===3) {
          rays(cx,H*.012,'#ffe5b4',12);
          at(.5,.59,.26,'#ffd978',pulse);
          for(let i=1;i<65;i++) {
            const a=.12*i+t*.067;
            at(.5+.31*cos(a),.21+.17*sin(a),.009,'#fffabe',.42+.41*cos(2*t+i));
          }
        }
        glowBugs(160);
      } else if (kind==='alchemy') {
        glowBugs(165);
        if (!shot) {
          mist(...anchor(.47,.43),U*.39,'#ffe2be',.29);
          at(.47,.56,.25,'#ffb041',pulse*.54);
        }
        if (shot===1) {
          for (const r of [.13,.16,.19]) {
            c.save();
            c.strokeStyle='#ffdb78ac'; c.shadowColor='#ffcd71'; c.shadowBlur=5;
            c.beginPath(); c.arc(cx,cy,U*r,-PI/2,-PI/2+tau*ease(u)); c.stroke();
            c.restore();
          }
        }
        if (shot>=2) {
          at(.5,.51,.29,'#60ffbe',pulse*.58);
          if (shot===3) {
            const fit=min(1,1.44*U/F);
            wings(.086*fit*sin(u*tau),fit*(.075-.145*sin(u*PI)),.79-.26*sin(u*PI),
              .081*fit,13*t,.42*cos(9*u),'butterfly');
          }
        }
      } else if (kind==='science') {
        science();
        if (shot<2) { glowBugs(); at(.5,.51,.16,'#ffdf85',pulse); }
        else if (shot===3) { drift(312,.07,'#ffe9bb','stars'); at(.5,.5,.26,'#d9b4ff',pulse);
          for (let i=1;i<=7;i++) {
            const a=t*.48+i*1.7;
            at(.5+.034*i*cos(a),.5+.027*i*sin(a),.023,'#c9e8ff',pulse);
          } }
      } else if (kind==='peaks') {
        if (shot<2) { rays(W*.6,0,'#ffda90',8); drift(39,.08,'#e7a315','leaf'); }
        if (shot===1) water(H*.67,'#fffbda');
        if (shot===2) {
          mist(W*.52,H,.89*U,'#eaf7ff',.28);
          drift(210,.17,'#fffafa','snow');
        }
      } else if (kind==='coast') {
        if (shot===2) {
          rays(cx,0,'#88e6ff',16);
          for(let i=0;i<72;i++) {
            const [x,y,k]=project(rand(3*i)-.5+.01*sin(i+t*3),frac(rand(i)-t*.15)-.5,.29+.76*rand(i+56));
            const r=.0031*k;
            c.strokeStyle='#b3faff86';
            c.lineWidth=.75;
            c.beginPath(); c.arc(x,y,r,0,tau); c.stroke();
            oval(x-r*.4,y-r*.4,r*.23,r*.18,'#fffce2cf');
          }
        } else {
          water(H*.57,'#fff5d9');
          if (!shot) ripples(W*.3,H*.77,U*.19,'#fff1cc8b');
          if (shot===1) drift(136,.19,'#fffbf0','snow');
          if (shot===3) {
            const a=spec.variant==='star' ? .33 : .21;
            const x=W*(.5+a*sin(4*u)),y=H*(.29-.095*sin(6*u));
            glow(x,y,U*.09,'#ffe783',.9); oval(x,y,2,2,'#fff8ef');
            glow(x,H*.76,U*.15,'#6af6ff',.3);
          }
        }
      } else if (kind==='library') {
        if (shot===1) book(false);
        if (shot!==1) rays(W*.63,0,'#fbd689',8);
        glowBugs(138);
      } else if (kind==='home') {
        if (shot===1) {
          water(.61*H,'#ffe6a6');
          const f=ease(u*2);
          leaf(cx+U*.083*sin(t*2),H*(.35+.36*f),U*.023,2*u,'#e89327');
          if (f>.92) ripples(cx+U*.083*sin(2*t),H*.71,U*.125,'#ffebbeaf');
        }
        if (shot===2 || shot===8) book(true,shot===8);
        if (shot===3) water(H*.79,'#ffe3ac');
        if (shot===4) { mist(cx,H*.71,U*.22,'#fff7c4',.22); at(.51,.5,.32,'#ff9e27',pulse); }
        if (shot===6) {
          mist(cx,H*.93,U*1.08,'#fff3c7',.36);
          rays(cx,H*.11,'#ffdb97',17);
        }
        if (shot===5 || shot===7) flock(5);
        glowBugs(55);
      }
    }

    // Perspective projection of a cylinder, with a full 2π heading change.
    // Feather the join of the painted horizon across the wrap longitude.
    function panorama(im) {
      const nw=im.naturalWidth, nh=im.naturalHeight;
      const angle=u*tau, fall=sin(u*PI)*.17;
      const focal=max(W*.37,H*.435), step=2;
      const yScale=max(.82,min(1.25,nw/nh*.37));
      for (let x=0;x<W;x+=step) {
        const a=Math.atan((x-W/2)/focal), b=Math.atan((x+step-W/2)/focal);
        const f=frac((a+angle)/tau+.48), j=.075;
        const sx=f*(1-j)*nw, sw=(b-a)*(1-j)*nw/tau;
        const sh=nh*min(.91,.64*yScale)*cos(a);
        const sy=(nh-sh)*(.68-fall*2);
        c.drawImage(im,sx,sy,sw,sh,x,0,step+.5,H);
        if (f<j) {
          c.globalAlpha=1-ease(f/j);
          c.drawImage(im,sx+nw*(1-j),sy,sw,sh,x,0,step+.5,H);
          c.globalAlpha=1;
        }
      }
    }

    function paint(target,index,seconds) {
      c=target; t=seconds; shot=index;
      const [start,dolly,truck,lift,bank,focus]=route[index];
      const stop=route[index+1]?.[0] || length;
      u=clamp((seconds-start+1.22)/(stop-start+1.22));
      const f=mix(u,ease(u),.42), v=f-.5;
      const z=dolly*v, side=truck*v*handed+sin(PI*f)*.022*(rand(seed+index)-.5);
      const y=lift*v, tilt=bank*v;
      cam={x:side,y,z,ca:cos(tilt),sa:sin(tilt)};
      c.setTransform(1,0,0,1,0,0);
      c.globalAlpha=1;
      c.save();
      if (spec.lake && (shot===0 || shot===9)) {
        // Match the moving original at zero, including the wave phase.
        epvLake.scene(c.canvas,lake,null,true)((seconds+length)/length);
        c.restore();
        return;
      }
      const im=spec.lake?art[shot===8 ? 1 : shot-1]:art[shot];
      const ratio=im.naturalWidth/im.naturalHeight;
      const rot=kind==='orbit' && shot===2?tilt*1.65:tilt;
      const sa=sin(rot),ca=cos(rot);
      const w=max(W*abs(ca)+H*abs(sa),ratio*(H*abs(ca)+W*abs(sa))) *
        (1.035+abs(dolly)*.55+.035*rand(seed+shot))/(1-z);
      const h=w/ratio;
      // Follow the face, animal or instrument on a portrait crop. Keep the
      // original framing on wider screens and allow room for the camera bank.
      const aim=({cloud:[.325,.578,.5,.5],deep:[.43,.488,.46,.45],coast:[.5,.57,.58,.5],
        peaks:[.47,.5,.5,.5],sayan:[.455,.472,.461,.493]})[kind]?.[shot] ?? .5;
      const limit=(w-W*abs(ca)-H*abs(sa))*.465;
      const ox=max(-limit,min(limit,(.5-aim)*w*clamp(1.9-1.4*W/H)-side*F));
      const oy=max(-(h-H*abs(ca)-W*abs(sa))*.46,
        min((h-H*abs(ca)-W*abs(sa))*.46,y*F+(.5-focus)*h));
      const anchor=(a,b)=>[W/2+(ox+(a-.5)*w)*ca-(oy+(b-.5)*h)*sa,
                            H/2+(oy+(b-.5)*h)*ca+(ox+(a-.5)*w)*sa];
      c.save(); c.translate(W/2,H/2); c.rotate(rot); c.translate(ox-w/2,oy-h/2);
      c.drawImage(im,0,0,w,h);
      if (kind==='sayan' && shot===2) {
        c.save();
        c.scale(w/1448,h/1086);
        riverIce();
        c.restore();
      }
      if (kind==='witness' && shot===1 && u>.23) {
        // Two independent sliding leaves, with a view all the way through to the craft.
        const open=ease((u-.23)/.77)*.232;
        const top=.236*h,bottom=.748*h,doorH=bottom-top;
        c.save();
        c.beginPath(); c.rect(.258*w,top,.484*w,doorH); c.clip();
        c.drawImage(art[2],.257*w,top,.486*w,doorH);
        for(const sign of [-1,1]) {
          c.save(); c.beginPath();
          c.rect((sign<0?.25:.5)*w+sign*open*w,top,.25*w,doorH);
          c.clip(); c.drawImage(im,sign*open*w,0,w,h);
          c.restore();
        }
        c.restore();
      }
      c.restore();
      if (spec.lake && shot===5) {
        c.save();
        c.globalAlpha=ease((u-.02)*5)*ease((1-u)*5);
        if (c.globalAlpha>.001) {
          const alpha=c.globalAlpha;
          c.globalAlpha=1;
          panorama(art[12]);
          if (alpha<.999) {
            c.globalAlpha=1-alpha;
            c.translate(W/2,H/2); c.rotate(rot); c.drawImage(im,ox-w/2,oy-h/2,w,h);
          }
        }
        c.restore();
      }
      effects(anchor);
      c.restore();
    }

    // One continuous flight through the waterfall/valley cut. Rendering
    // on both backgrounds would create two silhouettes during the dissolve.
    function eagleFlight(seconds) {
      if (seconds<10.78) return;
      c=first;
      const f=clamp((seconds-10.78)/17.22);
      const depth=1.07-.55*sin(PI*f);
      const bank=.36*cos(7.4*f);
      const x=.143*min(1,W/H)*sin(7.4*f);
      const y=(.048*cos(6.7*f)-.008)*min(1,1.38*U/F);
      cam={x:0,y:0,z:0,ca:1,sa:0};
      c.save();
      c.globalAlpha=ease((seconds-10.78)/1.22)*ease((28-seconds)/1.22);
      wings(x,y,depth,.127*min(1,1.38*U/F),.95*sin(2.23*seconds),bank,'eagle');
      c.restore();
    }

    function swallow(seconds) {
      if (seconds<14 || seconds>38.25) return;
      c=first;
      const travel=seconds-14, outgoing=ease(travel/2.9), returning=ease((seconds-35.1)/2.7);
      const flying=outgoing-returning;
      const a=.83*travel;
      cam={x:0,y:0,z:0,ca:1,sa:0};
      const size=(.040+.022*flying)*min(1,1.52*U/F);
      const x=.071*(1-flying)+flying*(.065*sin(a)+.04*cos(1.8*a));
      const y=(-.025-.076*flying+.038*flying*cos(.8*a))*min(1,1.52*U/F);
      c.save();
      c.globalAlpha=ease(travel/.7)*ease((38.25-seconds)/.95);
      wings(x,y,.65+.079*sin(a)*flying,size,travel*14,.32*cos(a)*flying,'swallow');
      c.restore();
    }

    return fraction => {
      const seconds=(max(0,fraction)%1)*length;
      const w=canvas.clientWidth,h=canvas.clientHeight;
      if (!w || !h) return;
      const scale=min(devicePixelRatio||1,2,2560/max(w,h));
      W=Math.round(w*scale); H=Math.round(h*scale); U=min(W,H); F=max(W*.73,H*.93);
      if (canvas.width!==W || canvas.height!==H) {
        canvas.width=buffer.width=W;
        canvas.height=buffer.height=H;
      }
      const i=route.findLastIndex(row=>seconds>=row[0]);
      const end=route[i+1]?.[0]||length;
      const fade=min(1.22,.36*(end-route[i][0]));
      paint(first,i,seconds);
      if (seconds>end-fade) {
        const next=(i+1)%route.length;
        paint(second,next,next ? seconds : seconds-length);
        first.save();
        first.globalAlpha=ease((seconds-end+fade)/fade);
        first.drawImage(buffer,0,0);
        first.restore();
      }
      if (kind==='peaks') eagleFlight(seconds);
      if (spec.lake) swallow(seconds);
    };
  }
  return {scene};
})();
