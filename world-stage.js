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
    deep: [[0,.14,.085,.045,-.04,.5],[6,.17,-.08,-.12,.12,.49],[13,-.13,.08,.13,-.045,.44],[20,.14,.12,.03,.04,.55]],
    grove: [[0,-.17,.018,.03,0,.55],[6,.12,.052,.05,0,.51],[12,-.07,-.04,.22,.03,.46],[19,.14,-.025,-.09,0,.62]],
    cloud: [[0,-.11,.05,.1,.045,.56],[6,.14,.11,.13,-.06,.51],[12,.13,-.052,.04,.015,.51],[20,.22,.015,-.08,0,.51]],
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

    // Project a rigged bird or butterfly. The wrist lags the shoulder,
    // primaries splay on each downstroke and the tail banks into a turn.
    function wings(x,y,z,size,phase,bank,type) {
      const gold=type==='butterfly', swallow=type==='swallow', eagle=type==='eagle';
      const [cx,cy,k]=project(x,y,z);
      if (cx< -U || cx>W+U || cy< -U || cy>H+U) return;
      const body=gold?'#63381c':eagle?'#4a3023':'#142733';
      const feather=eagle?'#855733':swallow?'#294f65':'#404957';
      const ca=cos(bank),sa=sin(bank);
      const pt=(a,b,d)=>project(x+size*(a*ca-b*sa),y+size*(b*ca+a*sa),z+size*d);
      const width=k*size;
      if (gold) {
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
        return;
      }
      const joint=sin(phase)*(eagle?.13:.62);
      const wrist=sin(phase-.83)*(eagle?.09:.43);
      const fan=(side,r,s) => {
        const theta=r<.47?joint:joint+wrist;
        const stretch=.26;
        const b=r<.47?r*sin(theta):.47*sin(joint)+(r-.47)*sin(theta);
        const v=r<.47?r*cos(theta):.47*cos(joint)+(r-.47)*cos(theta);
        const arc=stretch*(1-r*r)*(.46+.7*sin(PI*r));
        const sweep=.21*-r+r**3*(swallow?.59:.27);
        return pt(side*v,b+.045*s+(s-.43)*arc*(swallow?.58:.38),sweep+(s-.44)*arc);
      };
      for (const side of [-1,1]) {
        const edge=s=>Array.from({length:23},(_,i)=>fan(side,i/22,s));
        shape(edge(0).concat(edge(1).reverse()),body,body,max(.5,width*.012));
        if (width>13) {
          for (let i=1;i<=19;i++) {
            const r=i/20;
            shape([fan(side,r,.06),fan(side,r+.05,.45),fan(side,r+.066,.98),fan(side,r,1.16)],
              feather,body,width*.007);
          }
        }
      }
      const tail=swallow?.58:.4;
      shape([pt(0,0,0),pt(-.14,.184,tail),pt(0,swallow?.072:.18,.27),pt(.14,.184,tail)],body);
      oval(cx,cy,.074*width,.14*width,body,bank);
      const [hx,hy]=pt(0,-.08,-.22);
      oval(hx,hy,width*.052,width*.058,eagle?'#f7e1b5':body,bank);
    }
    function flock(count) {
      for (let i=0;i<count;i++) {
        const n=Math.ceil(i/2), side=i%2?1:-1;
        wings((u-.5)*.45+side*n*.064,-.19+sin(4*u+i)*.022,.87-.042*n,.034,
          12*t+1.3*i,.18*sin(4*u+i),'goose');
      }
    }

    // Textured, curved paper. Each narrow strip has its own projected tangent.
    function page(texture,theta,w,h,back,spread=false) {
      const cols=48;
      const edge=(f,y) => {
        const curl=sin(f*PI)*sin(theta);
        return project(w*(f*cos(theta)+curl*.095),h*y-.28*w*f*sin(theta),.68+.24*h*y-.54*w*(f*sin(theta)+.38*curl));
      };
      const base=[],tip=[];
      for (let i=0; i<=cols; i++) {
        base.push(edge(i/cols,-1)); tip.push(edge(i/cols,1));
      }
      const outline=base.concat([...tip].reverse());
      shape(outline, back?'#614128':'#ecdbb0','#4e341f',1.4);
      if (texture && abs(cos(theta))>.04) {
        const full=texture.naturalWidth, nh=texture.naturalHeight;
        const nw=spread ? min(full/2,nh*w/(2*h)) : full;
        const sx=spread ? full/2-(cos(theta)<0 ? nw : 0) : 0;
        c.save();
        c.beginPath(); for(const p of outline) c.lineTo(p[0],p[1]); c.clip();
        for (let i=0;i<cols;i++) {
          const [x,y]=base[i],[a,b]=base[i+1],[l,m]=tip[i];
          c.save();
          c.transform((a-x)*1.06,(b-y)*1.06,l-x,m-y,x,y);
          c.drawImage(texture,sx+(cos(theta)<0 ? cols-i-1 : i)*nw/cols,0,nw/cols,nh,0,0,1,1);
          c.restore();
        }
        c.restore();
      }
      const [x,y]=base[0],[l,m]=base[cols];
      const shine=c.createLinearGradient(x,y,l,m);
      for (const [f,v] of [[0,'#3821129f'],[.085,'#56231320'],[.26,'#fff4c81c'],[.85,'#b6682420'],[1,'#2e190b4d']]) shine.addColorStop(f,v);
      shape(outline,shine,'#e1b464',.9);
      return outline;
    }
    function book(home,returning=false) {
      const w=min(.184,.25*W/F,.241*H/F),h=w*(home?.897:1.065);
      const open=home?1:ease((u-.23)*2.12);
      // Centre the whole volume, including when it is still closed.
      const saved=cam;
      cam={...cam,x:saved.x*.4+.49*w*(1-open),y:saved.y+.016};
      const k=project(0,0,.68)[2];
      c.save();
      c.shadowBlur=U*.055;
      c.shadowColor='#28190fcc'; c.shadowOffsetY=U*.022;
      const left=min(0,cos(mix(.115,3.034,open)));
      shape([project(left*w,-h,.68-.24*h), project(w,-h,.68-.24*h),
             project(w,h,.68+.24*h), project(left*w,h,.68+.24*h)],'#49281186');
      c.restore();
      page(null,0,w*1.05,h*1.04,true);
      if (open>.5) page(null,mix(.115,3.034,open),w*1.05,h*1.04,true);
      for (let i=0; i<7; i++) {
        const a=.01+i*.013;
        page(null,a,w,h,false);
        if (open>.985) page(null,PI-a,w,h,false);
      }
      // A single unbroken spread. The reverse side of a turning page
      // completes the next spread as it settles over the old left leaf.
      const f=home ? (returning?5:clamp((t-8.82)/5.12)*5) : 0;
      const n=Math.floor(f), turn=ease((frac(f)-.35)/.65);
      const current=home ? (n===5 ? art[6] : art[7+n]) : art[2];
      const next=home && n<5 ? (n===4 ? art[6] : art[8+n]) : current;
      if (open>.985) page(current,PI-.105,w,h,false,true);
      page(next,.105,w,h,false,true);
      if (home && n<5) page(turn<.5?current:next,mix(.105,PI-.105,turn),w,h,false,true);
      if (!home && open<1) {
        const a=mix(.12,3.02,open);
        const face=page(open<.5?cover:current,a,w,h,false,open>=.5);
        if (!cover && open<.5) {
          shape(face,'#293f40','#e4be71',2);
          const [mx,my]=project(w*.48*cos(a),0,.68);
          c.save(); c.translate(mx,my); c.scale(max(.08,cos(a)),1);
          for (let j=0;j<12;j++) {
            c.rotate(PI/6);
            c.beginPath(); c.ellipse(0,-k*w*.19,k*w*.083,k*w*.18,0,0,tau);
            c.strokeStyle='#ecbc62'; c.lineWidth=.9; c.stroke();
          }
          c.restore();
        }
      }
      // A bookmark hanging out below the fore-edge.
      shape([project(.12*w,.92*h,.696),project(.12*w,h*1.28,.696),project(.17*w,h*1.18,.696),
        project(.215*w,h*1.27,.696),project(.215*w,h*.92,.696)],'#9c3225','#5b1a14',.8);
      cam=saved;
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
        if (shot>=2) {
          const f=(shot-2)+u;
          wings(.115*sin(4*f)*min(1,W/H),-.03+.09*cos(f*3),.94-.42*sin(f*PI*.5),.126*min(1,1.2*W/H),sin(t*1.4),.48*sin(f*4.3),'eagle');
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
        peaks:[.47,.5,.5,.5]})[kind]?.[shot] ?? .5;
      const limit=(w-W*abs(ca)-H*abs(sa))*.465;
      const ox=max(-limit,min(limit,(.5-aim)*w*clamp(1.9-1.4*W/H)-side*F));
      const oy=max(-(h-H*abs(ca)-W*abs(sa))*.46,
        min((h-H*abs(ca)-W*abs(sa))*.46,y*F+(.5-focus)*h));
      const anchor=(a,b)=>[W/2+(ox+(a-.5)*w)*ca-(oy+(b-.5)*h)*sa,
                            H/2+(oy+(b-.5)*h)*ca+(ox+(a-.5)*w)*sa];
      c.save(); c.translate(W/2,H/2); c.rotate(rot); c.translate(ox-w/2,oy-h/2);
      c.drawImage(im,0,0,w,h);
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

    function swallow(seconds) {
      if (seconds<14 || seconds>38.25) return;
      c=first;
      const travel=seconds-14, outgoing=ease(travel/2.9), returning=ease((seconds-35.1)/2.7);
      const flying=outgoing-returning;
      const a=.83*travel;
      cam={x:0,y:0,z:0,ca:1,sa:0};
      const size=.040+.022*flying;
      const x=.071*(1-flying)+flying*(.065*sin(a)+.04*cos(1.8*a));
      const y=-.025-.105*flying+.055*flying*cos(.8*a);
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
      if (spec.lake) swallow(seconds);
    };
  }
  return {scene};
})();
