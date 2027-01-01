// Five-beat, 28-second journeys for the subject shelves. Time is absolute:
// scrubbing, reduced motion and offline playback all render the same pose.
'use strict';
window.epvTopics = (() => {
  const {PI,cos,sin,abs,min,max,pow,sqrt} = Math, turn=2*PI;
  const clamp = x => min(1,max(0,x));
  const ease = x => clamp(x)**2*(3-2*clamp(x));
  const frac = x => x-Math.floor(x);
  const noise = i => frac(sin(232.17*i+96)*7412.13);
  const camera = u => u;

  // Cue points, then the four shots. For each painting the attention point
  // is specified in thousandths of width and height. Travel is in percent
  // (dolly, pan, lift), bank in degrees. The fifth beat rejoins the first.
  const plans = {
    chem:       [[4,10,16,23], [501,550,15,0,11],[490,490,14,0,15],[560,540,16,9,2],[525,460,12,-7,-13,4]],
    compass:    [[5,11,17,23], [500,500,6,0,0],[500,490,-9,0,0,4],[488,523,11,7,-12],[500,350,18,0,-16,-9]],
    cradle:     [[4,9,15,22]],
    fern:       [[4,10,16,22], [495,474,14,9,4],[511,425,15,-9,-12,-6],[500,485,20,0,0],[497,547,-15,10,2,6]],
    perception: [[5,10,16,23], [500,461,13,1,0],[505,467,8,0,0],[501,457,0,0,0],[493,604,-8,-12,2]],
    lamp:       [[5,11,17,23], [553,490,12,10,-5],[500,601,14,0,7],[498,532,12,-9,11],[517,582,-11,4,9]],
    astral:     [[4,9,16,22], [493,606,7,0,-16],[522,445,-17,0,16],[498,499,-21,10,-6,13],[514,483,17,-12,2]],
    weave:      [[5,10,16,23], [501,564,9,7,-4],[489,424,12,-9,6],[505,623,18,10,3],[491,470,-15,-8,10]],
    gambit:     [[4,9,15,22], [506,459,12,6,4],[489,498,23,5,12,7],[492,510,-13,14,-6,-9],[494,483,12,-13,1]],
    underice:   [[5,10,15,23], [516,560,17,1,14],[427,476,20,-7,16,-7],[431,549,17,3,-6],[500,480,-19,-6,-15]],
    sphinx:     [[5,10,16,23], [500,433,13,12,-9],[498,518,19,-4,9],[510,521,22,0,-5],[500,506,18,-8,-6,7]],
    voices:     [[5,11,16,23], [271,516,12,10,4],[611,559,13,0,7],[500,545,7,16,0],[499,503,16,0,-4]],
    archive:    [[4,10,16,23], [490,520,14,6,7],[505,504,17,-4,0,-4],[503,511,11,12,-3],[500,502,13,0,0]],
    cello:      [[5,10,15,22], [500,502,12,7,-4],[502,495,18,11,1],[500,503,9,0,1],[502,498,-16,-11,-8]],
    athanor:    [[4,10,16,23], [510,510,13,5,7],[501,518,16,-6,-10,6],[494,506,-8,11,4],[506,513,16,0,8,-7]],
    orrery:     [[5,10,17,23], [500,520,18,3,9],[492,497,12,9,5,9],[502,497,10,0,-9],[500,522,19,-6,-7]],
    graphite:   [[5,10,16,23], [494,527,14,-10,3],[497,485,-12,4,-5],[507,510,11,8,8],[496,561,20,1,13]],
    lunar:      [[4,10,16,23], [499,563,11,10,9],[512,532,16,0,13,-3],[497,507,13,9,-14],[498,475,-11,0,-12]],
    lesson:     [[4,10,16,22], [493,458,11,5,5],[486,504,12,14,1],[508,494,11,0,-8],[496,478,-9,10,-3]],
    shelter:    [[4,10,17,23], [505,558,9,0,-14,-5],[490,514,16,7,3],[502,500,8,-12,8],[500,413,-12,5,-9]],
    foxpage:    [[4,9,15,23], [387,335,6,2,-6],[537,414,8,-9,4,-5],[492,505,18,14,8,12],[500,373,-11,0,-5,-3]],
    leaves:     [[5,11,16,23], [500,518,10,8,2],[500,500,11,-8,2,4],[496,494,8,0,0],[498,521,-11,0,-10]],
    trace:      [[4,10,16,23], [500,511,11,0,6],[500,500,-9,1,3],[494,512,15,9,1],[496,495,-20,0,0,5]],
    radar:      [[5,10,16,22], [497,399,11,12,-4],[502,532,11,6,7],[494,491,9,0,-5],[506,497,-12,7,-11]],
    ferry:      [[5,11,17,23], [358,408,8,-23,2,3],[577,420,8,24,6,-3],[425,365,9,14,-4],[500,513,-13,0,-9,3]],
    eclipse:    [[4,10,16,23], [502,491,14,8,1],[496,508,17,0,-3],[498,490,-15,9,1,8],[494,485,15,-10,6,-6]]
  };

  function scene(canvas,kind,art) {
    const first=canvas.getContext('2d',{alpha:false});
    const buffer=document.createElement('canvas'), second=buffer.getContext('2d',{alpha:false});
    const [times,...shots]=plans[kind];
    let c,W,H,t,u,shot;
    const gold='255,199,103', ice='168,226,255', white='255,250,220';
    const rgba=(color,a)=>'rgba('+color+','+clamp(a)+')';
    function oval(x,y,rx,ry,fill,stroke,width=1,a=0) {
      c.beginPath(); c.ellipse(x,y,rx,ry,a,0,turn);
      if (fill) { c.fillStyle=fill; c.fill(); }
      if (stroke) { c.strokeStyle=stroke; c.lineWidth=width; c.stroke(); }
    }
    function line(x,y,xx,yy,color,width=1) {
      c.strokeStyle=color; c.lineWidth=width;
      c.beginPath(); c.moveTo(x,y); c.lineTo(xx,yy); c.stroke();
    }
    function glow(x,y,r,color=gold,a=.43) {
      const g=c.createRadialGradient(x,y,0,x,y,r);
      g.addColorStop(0,rgba(color,a)); g.addColorStop(.28,rgba(color,a*.48));
      g.addColorStop(1,rgba(color,0));
      c.save(); c.globalCompositeOperation='screen'; c.fillStyle=g; c.fillRect(x-r,y-r,r*2,r*2); c.restore();
    }
    function star(x,y,r,color=white) {
      glow(x,y,r*3,color,.7);
      for(let a=0;a<PI;a+=PI/2) {
        c.save();c.translate(x,y);c.rotate(a);
        c.fillStyle=rgba(color,.88);c.beginPath();c.moveTo(-r,0);c.lineTo(0,-r*.1);
        c.lineTo(r,0);c.lineTo(0,r*.1);c.fill();c.restore();
      }
    }
    // A moving penumbra, from a shutter, a wing, or a passing headlight.
    function shaft(x,width,shade=false,lean=.22) {
      c.save(); c.transform(1,0,lean,1,-375*lean,0);
      const g=c.createLinearGradient(x-width,0,x+width,0);
      const k=shade?'15,23,43':white;
      for(const [p,a] of [[0,0],[.35,.13],[.55,.26],[1,0]]) g.addColorStop(p,rgba(k,a));
      c.globalCompositeOperation=shade?'multiply':'screen';
      c.fillStyle=g; c.fillRect(x-width,0,2*width,750); c.restore();
    }
    function rain(speed=1,n=160) {
      for(let i=0;i<n;i++) {
        const z=.25+.75*noise(i+5),y=840*frac(noise(i+1)+speed*t*z)-45;
        const x=1100*frac(noise(i+12)+.035*sin(t+i))-50-y*.075;
        line(x,y,x-z*2,y+z*32,rgba(ice,.13+.34*z),z*1.55);
      }
    }
    function dust(color,n=85,vy=-.1,wind=23) {
      for(let i=1;i<=n;i++) {
        const z=.17+noise(i+654),p=frac(noise(i+53)+t*vy*z);
        const x=1150*frac(noise(i+37)+t*wind*z/1150)-75+18*sin(i+t*z);
        oval(x,p*750,1.65*z,1.65*z,rgba(color,sin(PI*p)*(.32+.32*sin(i+t*1.5))));
      }
    }
    function ripple(x,y,r,color=white) {
      for(let j=0;j<5;j++) {
        const p=frac(t*.42-j/5);
        oval(x,y,r*p,.22*r*p,null,rgba(color,.65*sin(p*PI)),1.1);
      }
    }
    function fire(x,y,size) {
      const f=1+.12*sin(9*t)+.15*cos(5.4*t);
      glow(x,y,size*5*f,gold,.44);
      c.save(); c.translate(x,y); c.rotate(.14*cos(t*5));
      c.scale(size,size*f); c.fillStyle='#fff2af'; c.beginPath();
      c.moveTo(0,-1.4); c.bezierCurveTo(-.05,-.5,-.95,.2,0,.39);
      c.bezierCurveTo(.68,.16,.1,-.54,0,-1.4); c.fill(); c.restore();
    }

    // A chain of five equal spheres. Only the two outside strings swing.
    // Between impacts the view pushes in to watch a compression pulse pass.
    function cradle() {
      const beat = t<9 ? .5+.5*cos(PI*t/9) : t<15 ? 0 :
        t<22 ? -sin(PI*(t-15)/7) : sin(PI*(t-22)/12);
      const sweep = ease((t-7)/3)-ease((t-13.4)/3);
      const zoom=camera(.63*(1-abs(beat))**2);
      const unit=min(W/960,H/652)*(1+.86*zoom+1.85*camera(sweep));
      const center=beat*154+81*(1-2*clamp((t-9)/6))*sweep;
      const follow=min(1,W/H);
      const focus=center+follow*sweep*60*cos((t-9)*PI/6);
      const sz=max(W/4,H/3)*(1.04+.18*zoom);
      // Keep the arched window and a strip of sunlight on a portrait crop.
      const left=W<H ? -.065*W-.045*zoom*W+(W-4*sz)*.69*camera(sweep) : W/2-2*sz;
      c.drawImage(art[0],left,H/2-1.5*sz,sz*4,sz*3);
      c.save(); c.translate(W/2,H/2);
      c.scale(unit,unit);c.translate(focus,16-85*zoom-65*sweep);
      const R=57, L=408, pivot=-292;
      const grad=(a,b,colors)=>{
        const g=c.createLinearGradient(0,a,0,b);
        colors.forEach((k,i)=>g.addColorStop(i/(colors.length-1),k));
        return g;
      };
      const rod=grad(pivot-13,pivot+10,['#392119','#cf9752','#fff2c1','#794621','#241914']);
      line(-446,pivot,446,pivot,rod,23);
      const pulse=clamp((t-9)/6);
      const px=(pulse-.5)*R*8;
      for(let j=-2;j<=2;j++) {
        const angle=j===-2?-.85*max(beat,0):j===2?.85*max(-beat,0):0;
        const x0=j*R*2,x=x0+L*sin(angle),y=pivot+L*cos(angle);
        const height=L*(1-cos(angle));
        oval(x+45,224,68+height*.22,14+height*.07,rgba('14,8,5',.42-height*.002));
        for(const side of [-1,1]) {
          line(x0+side*11,pivot,x+side*3,y,'#291916',2.2);
          line(x0+side*11-1,pivot,x+side*3-1,y,'#ffdf97',1);
          oval(x0+side*11,pivot,5,6,'#9f7537','#ffe3a0');
        }
        c.save();c.translate(x,y);
        const steel=grad(-R,R,['#1a2026','#9faeba','#ffebc3','#667284','#242937','#171722','#8a562f','#efd299','#4c2d22']);
        oval(0,0,R,R,steel,'#161827',1.5);c.clip();
        const g=c.createRadialGradient(-18,-19,4,0,0,R);
        ['#fdfbde21','#130c1438','#01031596','#fff8dc6e'].forEach((v,i)=>g.addColorStop([0,.63,.94,1][i],v));
        c.fillStyle=g;c.fillRect(-R,-R,R*2,R*2);
        c.save(); c.translate(-19-x*.032,-25-height*.05); c.rotate(-.33+.28*angle);
        for(let row=0;row<3;row++) for(let a=0;a<3;a++){
          c.fillStyle=rgba(white,.82-.13*a);
          c.fillRect(-16+a*10+row*row,-16+row*10,8,8);
        }
        c.restore();
        glow(-25,-30,25,white,.69);
        oval(17,38,13,2.3,'#ffc57caa',null,1,-.42);
        if (sweep>0) {
          oval(0,0,R-3,R-3,rgba('21,45,64',.82*sweep));
          for(let k=-8;k<=8;k++) {
            const offset=6*k,dx=offset+x-px;
            const compress=Math.exp(-dx*dx/1400);
            const hh=sqrt(R*R-offset*offset);
            const xx=offset-compress*dx*.34;
            line(xx,-hh,xx,hh,rgba(ice,sweep*(.09+.46*compress)),1.35);
          }
          glow(px-x,0,65,gold,.97*sweep);
        }
        c.restore();
      }
      c.restore();
    }

    function compass() {
      // Sweep a graphite point at fixed radius, first around the origin and
      // then between consecutive intersections on its circumference.
      const q=shot===0 ? clamp(t/4.5) : 1+6*clamp((t-5)/5.6);
      // Use the illustrated drafting desk beneath a smaller square of cotton paper.
      if(W/H>=.91)c.drawImage(art[1],0,0,1000,750);
      c.save();c.translate(500,375);c.rotate(-.028);
      c.shadowColor='#22130cd1';c.shadowBlur=15;c.shadowOffsetY=9;
      c.drawImage(art[0],-267,-265,534,530);
      c.restore();
      for (let i=0;i<144;i++){
        const a=turn*i/144, r=i%6?230:221;
        line(500+r*cos(a),375+r*sin(a),500+235*cos(a),375+235*sin(a),'#58371d9c',i%6?.8:1.8);
      }
      oval(500,375,235,235,null,'#73523592',1);
      oval(500,375,240,240,null,'#73523592',1.5);
      for(let j=0;j<6;j++){
        const a=j*PI/3;
        line(500,375,500+223*cos(a),375+223*sin(a),'#6a4e3042',1);
      }
      const radius=204;
      for(let j=0;j<=min(6,Math.floor(q));j++) {
        const a=(j-1)*PI/3, x=500+(j?radius*cos(a):0), y=375+(j?radius*sin(a):0);
        const from=j?a+2*PI/3:0,theta=from+(j?2*PI/3:turn)*clamp(q-j);
        c.beginPath(); c.arc(x,y,radius,from,theta);
        c.strokeStyle='rgba(37,30,28,.78)'; c.lineWidth=1.8;c.stroke();
        if(j<6 && q>=j+1)continue;
        c.save(); c.globalAlpha=j===0?1:clamp(10*(q-j))*clamp(10*(j+1-q));
        const tx=x+radius*cos(theta),ty=y+radius*sin(theta);
        const cx=(x+tx)/2+45*sin(theta),cy=(y+ty)/2-45*cos(theta);
        c.save(); c.shadowColor='#55270377';c.shadowBlur=13;c.shadowOffsetY=12;
        for(const [sx,sy] of [[x,y],[tx,ty]]) {
          line(cx,cy,sx,sy,'#402715',12);line(cx-2,cy-2,sx,sy,'#d29647',8);
          line(cx-4,cy-4,sx-2,sy-2,'#ffe4a0',2);
          oval(sx,sy,4,4,'#363137');
        }
        c.restore();oval(cx,cy,16,16,'#b68641','#563918',3);oval(cx,cy,8,8,'#e3c288','#74572d',2);
        line(cx-6,cy+2,cx+6,cy-2,'#514030',2);
        star(cx-9,cy-8,6);c.restore();
      }
    }

    function harmonograph() {
      const cycles=shot===1?4:39;
      for (let j=0;j<120;j++){
        const a=j*turn/120;
        const r=j%10?332:320;
        line(500+r*cos(a),375+.91*r*sin(a),500+341*cos(a),375+311*sin(a),'#f2c5879e',j%10?1:2);
      }
      oval(500,375,344,314,null,'#dfb97190',1);
      glow(292+94*cos(t),265,208,gold,.13);
      const pos=a=>[500+303*sin(a)*Math.exp(-a*.0036),377+251*sin(1.027*a+.3)*Math.exp(-a*.0031)];
      const end=turn*(shot===1?0:3)+turn*cycles*u;
      c.lineCap='round';
      for (const tail of [false,true]) {
        c.beginPath();
        for(let a=tail?max(0,end-.75):0;a<end;a+=.035) c.lineTo(...pos(a));
        c.lineTo(...pos(end)); c.lineWidth=tail?3:1.38; c.strokeStyle=tail?'#fff7cc':'#e6af5fbc'; c.stroke();
      }
      const [x,y]=pos(end);
      line(495,-70,x,y,'#58331e',7);line(493,-70,x-1,y,'#ffe6a2',2);
      glow(x,y,46,gold,.7);star(x,y,9);
    }

    // Effects use coordinates on the 1000 × 750 illustrated plane. They move
    // with the lens, independently of its focal point and the viewer's crop.
    function animate() {
      const s=shot, p=ease(u), wave=sin(t*2.3);
      switch(kind) {
        case 'chem':
          if(s<2) {
            for(let i=1;i<=24;i++){
              const v=frac(t*.17+noise(i)),r=(1+6*noise(i+10))*(s?2.4:.57);
              const x=500+(noise(i+50)-.5)*(s?540:232)+sin(t+i)*7, y=(s?751:604)-v*(s?730:310);
              oval(x,y,r,r,rgba(ice,.08),rgba(white,.68*sin(PI*v)),1.1);
              oval(x-r*.39,y-r*.45,r*.24,r*.18,rgba(white,.75*sin(PI*v)));
            }
            glow(500,s?566:431,68,ice,.5+.23*wave);
          } else if(s===2) {
            for(let j=0;j<32;j++){
              const f=ease(2.1*u-j/31);
              const x=246+j*15,y=452-j*3;
              oval(x+cos(t*4+j)*(1-f)*120,y-(1-f)*(220+90*sin(j+t)),5,5,rgba(ice,.79));
              if(f>.8)line(x,y,x+15,y-3,rgba(white,5*(f-.8)),3);
            }
          } else {shaft(130+805*p,160);star(196+655*p,526-p*331,15);}
          break;
        case 'compass':
          if(s<2) {
            compass();shaft(270+390*p,264);
            if(!s && t<0) {
              // The dome's brass oculus falls into register with the pivot.
              const r=17+345*ease(-t/6);
              c.save();c.globalAlpha=ease(-t/.72);
              oval(500,375,r,r,null,'#4d321c',14);
              oval(500,375,r,r,null,'#c28b46',11);
              oval(500,375,r-4,r-4,null,'#ffe092',1.9);
              for(let j=0;j<48;j++){
                const a=j*turn/48+t*.28;
                line(500+(r-4)*cos(a),375+(r-4)*sin(a),500+(r+3)*cos(a),375+(r+3)*sin(a),'#74401b',1.5);
              }
              star(500+r*cos(t),375+r*sin(t),18);c.restore();
            }
          }
          if(s===2) {dust(gold);glow(449,423-52*p,85,gold,.43+.2*wave);}
          if(s===3) {
            const x=501,y=215;
            for(let i=0;i<6;i++){
              const a=i*PI/3;
              glow(x+154*cos(a),y+114*sin(a),110,ice,.22+.19*cos(t*2-i));
            }
            shaft(750-p*580,120,false,-.48);
          }
          break;
        case 'fern':
          if(s<2) {
            shaft(190+p*675,360,true);star(s?515:395,s?188:287,9+wave*5);
            dust(white,68,-.052,-14);
          } else if(s===2) {
            // The two guard cells flank the stomatal aperture.
            oval(499,365,3+25*p,113+24*p,'#17250edb','#bad64c88',3);
            glow(499,363,180,'187,240,89',.37*p);
          } else {
            for(let i=0;i<25;i++){
              const a=i*turn/25+.38*t;
              const x=497+289*cos(a),y=360+208*sin(a)-55*cos(a);
              oval(x,y,20,10,'#498224c5','#9cb444ca',2,a+.5*PI);
              oval(x-4,y-4,6,3,'#bfd8668e',null,1,a+.5*PI);
            }
          }
          break;
        case 'perception':
          if(!s) {rain(.47);shaft(960-900*p,182);}
          if(s===1||s===2) {
            const lit=s===1?p:1-p;
            // A rim and foot made out of reflected light, inside the two profiles.
            c.save();c.globalAlpha=lit*.7;
            const x=s===1?495:546;
            oval(x,206,88,10,rgba(white,.48),rgba(white,.96),2);
            oval(x,494,73,9,rgba(gold,.48),rgba(white,.96),2);
            glow(x,297,275,gold,.46+.28*wave);
            star(x+65*sin(t*2),206,11+6*wave);c.restore();
            glow(x,374,172,white,.18+.15*sin(t*3));
          }
          if(s===3){shaft(940-925*u,210,false,-.3);rain(.3,25);}
          break;
        case 'lamp':
          if(!s) {fire(623,263,10);dust(gold,93,-.04,46);}
          if(s===1) {fire(492,472,20);fire(519,467,25);}
          if(s===2) {fire(517,332,10);glow(565,575,135+20*wave,gold,.34+.12*wave);}
          if(s===3) {fire(555,365,20);shaft(865-800*u,157,true,-.4);}
          break;
        case 'astral':
          if(s<2){shaft(330+260*sin(.76*t),215,false,-.46);dust(ice,110,-.045,15);}
          if(s===2) {glow(540,410,118,gold,.38+.21*wave);dust(white,145,.052,-65);}
          if(s===3) {ripple(501,555,339,ice);star(495,187,8+4*wave);dust(ice,55,-.057,-24);}
          break;
        case 'weave':
          if(!s) {shaft(340+220*sin(.76*t),320,true);dust(gold);}
          if(s===1) {glow(493,484,80,gold,.48+.16*wave);star(471,396,5+4*wave);}
          if(s===2) {
            const y=515+14*wave;
            line(151,y,863,y,'#934221',4);line(151,y-2,863,y-2,'#ffd388',1.8);
            const x=500-364*cos(turn*u);
            oval(x,y,83,17,'#622e1e','#c28c51',3);oval(x,y-1,47,9,'#ecb35e','#351b0d',4);
            glow(x,y,75,gold,.42);
          }
          if(s===3) {
            shaft(298+113*cos(t),238,true);
            for(let j=0;j<6;j++){
              const a=j*PI/3+.1*wave;
              oval(470+41*cos(a),564+22*sin(a),27,8,rgba(white,.27+.17*wave),null,1,a);
            }
          }
          break;
        case 'gambit':
          if(!s) {glow(481,531,107,'255,51,19',.36+.23*wave);shaft(880-720*p,138);}
          if(s===1) {
            for(let j=0;j<17;j++){
              const v=frac(u*1.6-j/32);
              const x=382+357*v,y=763-348*sqrt(v);
              glow(x,y,28,gold,.68);oval(x,y,6,4,'#fff5ad');
            }
          }
          if(s===2) {shaft(1010-1200*frac(u*2),172,true);dust(gold,145,.034,-180);}
          if(s===3) {glow(805,296,67,'255,70,38',.48+.42*wave);shaft(1010-1110*p,228,true);}
          break;
        case 'underice':
          if(s<2) dust(white,160,s?.24:.19,s?-22:30);
          if(s===2) {ripple(575,561,319);fire(466,471,11);}
          if(s===3) {glow(512,268,167,gold,.27+.13*wave);ripple(514,474,214);dust(ice,130,-.083,35);}
          break;
        case 'sphinx':
          if(!s) {dust(white,148,.12,96);shaft(732-652*p,212,true,-.55);}
          if(s===1) {
            const gap=45*p,x=628;
            c.drawImage(art[2],x-gap,147,gap*2+.1,380);
            for(const sign of [-1,1]){
              c.save();c.beginPath();c.rect(sign<0?-100:x,0,sign<0?x+100:555,750);c.clip();
              c.drawImage(art[1],sign*gap,0,1000,750);c.restore();
            }
            glow(x,344,111,gold,.3+.24*wave);dust(white,146,.09,-124);
          }
          if(s===2) {
            for(let i=0;i<6;i++){
              const a=ease(6*u-i);glow(643,498-i*46,55,gold,.67*a);
            }
          }
          if(s===3) {for(let j=0;j<3;j++) {
            const x=500+(j-1)*342*ease(2*u-j*.22),y=457-181*p;
            line(500,456,x,y,rgba(gold,.72),1.8);star(x,y,12);
          }}
          break;

        case 'voices':
          if(!s){glow(515,238,207,gold,.26+.13*wave);ripple(269,549,30);shaft(360+190*sin(t*1.3),104,false,.29);dust(white,76,-.043,22);}
          if(s===1) {ripple(492,437,164);glow(499,479,93,gold,.49+.18*wave);}
          if(s===2) {
            for(let j=0;j<8;j++){
              const g=frac(.51*t-.062*j);
              c.beginPath();c.moveTo(g*1000-130,760);
              c.quadraticCurveTo(g*1000+151,571,g*1000-55,385);
              c.lineWidth=1.6;c.strokeStyle=rgba(gold,.52*sin(g*PI));c.stroke();
            }
          }
          if(s===3) {shaft(930-870*p,176);ripple(501,531,142);glow(503,387,152,white,.41*p);}
          break;
        case 'archive':
          if(!s){rain(.35,62);glow(259,229,232,gold,.42+.12*wave);}
          if(s===1){
            const x=382+183*p,y=363+29*wave;
            c.save();oval(x,y,99,99,'#00000002','#3c2a1f',5);c.clip();
            c.translate(x,y);c.scale(1.48,1.48);c.drawImage(art[1],-x,-y,1000,750);
            c.restore();oval(x,y,100,100,null,'#ffc985b0',1.8);glow(x-61,y-62,30);
          }
          if(s===2){dust(gold,166,-.062,117);shaft(1020-1220*p,283,true,-.32);}
          if(s===3){
            const x=-135+1340*ease((u-.28)/.49);
            c.save();oval(491,306,260,174,'#00000001');c.clip();
            const g=c.createLinearGradient(0,177,0,257);
            g.addColorStop(0,'#233041');g.addColorStop(.7,'#c6a572');g.addColorStop(1,'#151421');
            oval(x,166,142,62,g,'#fbdeb5',2);
            oval(x,159,113,49,null,'#4f596999',1.5);
            oval(x,159,65,27,'#2b3641','#ccb19788',2);
            star(x+69,215,10);
            c.restore();shaft(180+681*p,134);
          }
          break;
        case 'cello':
          if(!s) {shaft(511+232*sin(.69*t),184);dust(gold,86,-.047,15);}
          if(s===1) {star(250+512*p,375+wave*25,11);shaft(180+670*u,96);}
          if(s===2) {
            for(let j=0;j<34;j++){
              const v=frac(t*.37+noise(j));
              const x=510+138*(noise(j+24)-.5)+v*(80*sin(j)+33*wave),y=344+330*v*v;
              oval(x,y,1.4,2.1,rgba(white,.8*sin(v*PI)));
              if(j<3)glow(x,y,14,white,.8*sin(v*PI));
            }
            glow(509,354,123,gold,.28+.11*sin(t*7));
          }
          if(s===3) {glow(485,291,254,gold,.34+.1*wave);dust(gold,135,-.053,28);}
          break;
        case 'athanor':
          if(!s) {
            const y=287+235*frac(.29*t);
            oval(522,y,7,10,rgba(white,.37),rgba(white,.65));star(519,y-4,5);
            glow(345,469,188,'255,118,42',.39+.15*sin(t*5));
          }
          if(s===1) {
            for(let i=0;i<25;i++){
              const q=frac(t*.31+noise(i)),r=(3+sin(i))*q*3;
              oval(527+cos(i+t)*132,570-261*q,r,r,null,rgba(gold,.66*sin(PI*q)),1.65);
            }
            shaft(155+654*p,250,true);
          }
          if(s===2){
            for(let i=0;i<8;i++){
              const q=frac(t*.23+i*.125);
              glow(565+95*cos(t+q*6),484-358*q,74+70*q,white,sin(q*PI)*.13);
            }
            ripple(516,503,212);
          }
          if(s===3) {
            for(let j=0;j<28;j++){
              const a=turn*j/28, r=41+195*ease(u*2-noise(j)*.85);
              line(503+40*cos(a),376+40*sin(a),503+r*cos(a),376+r*sin(a),'#ff6a36b8',1.8);
            }
            glow(501,372,260,gold,.37+.2*wave);
          }
          break;
        case 'orrery':
          if(!s){shaft(713+215*sin(t*.54),217);dust(gold);}
          if(s===1||s===2){
            for(let i=1;i<=7;i++){
              const a=i*turn/7+(s===1?.75*t:(1-p)*i*.58);
              const x=500+207*cos(a),y=397+122*sin(a);
              glow(x,y,21,gold,.5+.31*sin(i+t));
              oval(x,y,6,4,'#fbca78','#59371b',1.5);star(x,y,4+p*6);
            }
          }
          if(s===3){dust(gold,125,-.072,41);shaft(221+p*523,187);}
          break;
        case 'graphite':
          if(!s) {
            const q=ease(t/4);
            for(const i of [-1,1])line(500+i*279,618,500+i*279*(1-q),618-271*q,'#363434aa',1.35);
            shaft(353+94*sin(t),186,true,-.5);
          }
          if(s===1){
            for(let i=0;i<43;i++) {
              const x=184+5*i;
              line(x,255+i*3,x+38*ease(2*u-i/43),255+i*3-16*ease(2*u-i/43),'#25232880',.86);
            }
            dust('60,58,54',90,.12,34);
          }
          if(s===2){
            for(let j=0;j<3;j++){
              const a=ease(4*u-j);
              glow(379+j*105,326,58,white,a*.62);glow(410+j*67,516,34,white,.43*a);
            }
            shaft(780-628*u,134);
          }
          if(s===3){ripple(504,570,214);rain(.41,134);}
          break;
        case 'lunar':
          if (!s || s===3) {
            // A cold band of earthshine rims the lunar horizon. Keep the
            // background stars behind the station's silhouette.
            const g=c.createLinearGradient(0,0,0,290);
            g.addColorStop(0,'#06142c');g.addColorStop(.46,'#17273d');g.addColorStop(1,'#0b162700');
            c.save();c.globalCompositeOperation='screen';c.fillStyle=g;c.fillRect(0,0,1000,290);
            for(let i=0;i<162;i++){
              const x=noise(i+27)*1000, y=noise(i+90)*154;
              if(s===3 && y>20 && y<116 && x>127 && x<895)continue;
              const r=.4+noise(i+50);
              oval(x,y,r,r,rgba(ice,.31+.51*noise(i)));
            }
            c.restore();
          }
          if(!s) {
            const x=196+78*(t+4);
            shaft(x,310,true,-.56);
            // A sunlit edge crossing the crater and the concealed seam.
            c.save();c.beginPath();c.rect(0,308,1000,442);c.clip();
            shaft(x-163,73,false,-.56);c.restore();
            star(486+147*sin(t*.38),441,8+4*wave);
          }
          if(s===1) {
            for(let j=0;j<75;j++){
              const q=frac(t*.42+noise(j)),x=491+238*q*noise(j+18);
              oval(x,554-214*q*(1-q)*noise(j+7),1.7,1.6,rgba(white,sin(PI*q)*.59));
            }
            glow(496,396,141,gold,.39+.2*wave);
          }
          if(s===2) {
            for(let j=0;j<8;j++) for(const k of [-1,1]){
              const x=498+k*(36+j*34),y=342-j*28,a=ease(8*u-j);
              glow(x,y,38+j*7,white,.65*a);oval(x,y,3+j,2,rgba(white,a));
            }
          }
          if(s===3){glow(495,419-103*p,153,ice,.38+.17*wave);star(355+347*u,170,6+wave*3);}
          break;

        case 'lesson':
          if(s===0||s===3) {
            const q=s===0?t:min(2.4,t-16);
            const x=s===0?322:245,y=s===0?471:375;
            c.save();c.translate(x,y);c.scale(s===0?1.19:.81,s===0?.41:.36);
            for(let j=0;j<3;j++) {
              const a=q*4+j*turn/3;
              line(0,0,63*cos(a),63*sin(a),'#b9ad9bc9',11);
            }
            oval(0,0,9,9,'#674834','#ffeec2',3);c.restore();
            shaft(511+262*sin(t*.56),121);
          }
          if(s===1){shaft(80+910*u,97,false,.06);star(510,483,9+6*wave);}
          if(s===2){glow(494,521,120,white,.23+.16*wave);dust(gold,110,-.07,12);}
          break;
        case 'shelter':
          if(!s) {
            shaft(604+259*sin(.61*t),396,true);
            const x=496+58*cos(t),y=272+262*ease(t/3);
            line(x,y,x+45*cos(t),y+17,'#43391d',2);
          }
          if(s===1) {rain(.87,183);shaft(245+498*u,386,true);}
          if(s===2) {c.save();c.beginPath();c.moveTo(520,159);c.lineTo(905,366);c.lineTo(899,469);
            c.lineTo(147,469);c.lineTo(146,329);c.closePath();c.clip();rain(1.34,371);c.restore();}
          if(s===3) {shaft(95+p*752,230,false,-.51);dust(white,85,.18,-30);}
          break;
        case 'foxpage': {
          if(!s){
            const q=t<0 ? -.68*ease(-t/4.4) : ease(t/3);
            if(t<0){
              const f=ease(-t/5);
              c.save();c.translate(754-433*f,71+398*f);
              c.rotate(-.5+.21*wave);c.scale(f,f);
              c.fillStyle='#fff7d9';c.beginPath();c.moveTo(0,0);c.lineTo(-164,-46);c.lineTo(-121,4);
              c.lineTo(-146,46);c.closePath();c.fill();
              line(0,0,-121,4,'#956637',1.4);c.restore();
            }
            star(754-327*q,71+105*q,14+5*wave);
            glow(485+211*cos(t),254,94,gold,.54+.21*wave);
            line(743-327*q,77+105*q,802-327*q,46+105*q,'#ffc45aa1',2);
          }
          if(s===1){shaft(796-538*p,130);star(503+67*wave,470,11);}
          if(s===2){
            for(let j=0;j<64;j++){
              const a=t*.7+turn*noise(j),v=frac(.39*t+noise(j+77)),r=164+v*445;
              oval(500+r*cos(a),356+r*sin(a),5*v,5*v,rgba('255,221,111',sin(v*PI)));
            }
            star(575+100*sin(t),243+62*cos(t),19);
          }
          if(s===3){dust(gold,161,.072,-56);glow(507,401,198,gold,.3+.11*wave);}
          break;
        }
        case 'leaves':
          if(s===1){
            for(let i=0;i<12;i++){
              const a=t*.77+i*turn/12;
              glow(504+84*cos(a),190+84*sin(a),25,[gold,ice,'248,84,50'][i%3],.56);
            }
          } else {
            const x=s===2?497:453;
            if(s===2||s===3) {
              // Trace the lobes of the same leaf first in gold, then in green.
              const y=s===2?337:451, r=s===2?102:48;
              c.save();c.translate(x,y);
              c.scale(r,r);c.lineWidth=1.9/r;c.strokeStyle=s===2?'#ffeab2':'#c2fc79';
              c.beginPath(); c.moveTo(0,1.04); c.lineTo(0,1-1.94*ease(2*u)); c.stroke();
              for(const sign of [-1,1]) for(let j=0;j<2;j++){
                const v=ease(3*u-j-.52),hy=.53-j*.43;
                line(0,hy,sign*v*(.86-.27*j),hy-.49*v,c.strokeStyle,1.55/r);
              }
              c.restore();
            }
            glow(x,s===3?451:369,140,s===3?'188,244,87':gold,.3+.19*wave);
            shaft(164+638*p,122);
          }
          break;
        case 'trace':
          if(s===1||s===3)harmonograph();
          else if(s===2) {star(358+358*p,397-36*wave,10);shaft(100+811*p,136);}
          else {glow(507,386,94,gold,.38+.19*wave);star(503,375,10+7*wave);}
          break;
        case 'radar':
          if(!s){rain(.56);shaft(368+348*sin(.79*t),160,false,-.56);}
          if(s===1){
            const n=u;
            c.beginPath();
            for(let i=0;i<=390*n;i++){
              const a=i/390;
              let y=562+1.7*sin(i*1.24)+1.7*sin(i*.24);
              for(let j=1;j<=3;j++){
                const intact=j===2&&s===1?1-ease((u-.68)/.21):1;
                y-=(j===2?76:15+11*j)*Math.exp(-((a-j/4)**2)*2250)*intact;
              }
              c.lineTo(264+i,y);
            }
            c.lineWidth=2.2;c.strokeStyle='#512b2a';c.stroke();
            const y=255+299*ease((u-.29)*2.3);
            oval(459,y,7,11,rgba(ice,.47),'#e7ffffa6',1.4);glow(456,y-4,20,ice,.6);
          }
          if(s===3) {
            rain(.34,88);
            const y=424-408*p;
            oval(499,y,8,13,rgba(ice,.46),'#e7ffffbf',1.6);
            glow(496,y-4,22,ice,.7);glow(489,499,47,gold,.49+.27*wave);
          }
          if(s===2) {rain(.36,74);glow(484,376,117,'255,70,41',.28+.22*wave);}
          break;
        case 'ferry':
          if(s<2){ripple(505,603+12*wave,284,ice);shaft(440+262*sin(t*.55),267,true);}
          if(s===2){rain(.72,93);ripple(443,564,301);}
          if(s===3){
            for(let i=0;i<26;i++){
              const x=202+600*noise(i),y=64+189*noise(i+67),r=1+3*abs(sin(t+i));
              star(x,y,r);star(x+3*wave,743-y,r*.76);
            }
            ripple(488,520,292,ice);
          }
          break;
        case 'eclipse':
          if(!s) {
            for(let i=-2;i<=2;i++)shaft(512+104*i+92*sin(.45*t),87,true,-.48);
            const x=372+67*sin(.63*t),y=287+41*cos(.63*t);
            glow(x,y,110,gold,.61);
            star(x,y,14+7*wave);
            oval(367+55*sin(.66*t),286,86,92,'#18152788','#f4c574bf',2);
          }
          if(s===1){shaft(864-786*p,378,true,.57);dust(gold,126,.048,-22);}
          if(s===2){dust(white,146,.024,-190);glow(546,319,141,ice,.52+.13*wave);}
          if(s===3){
            const a=sin(PI*p)**5;
            line(381,369,878,192,rgba(white,.81*a),3);star(381,369,5+29*a);
            glow(381,369,127,gold,.68*a);dust(ice,89,-.03,-114);
          }
          break;
      }
    }

    // The return pass and the opening use a single continuous camera path.
    // They share a clock through zero, so no dissolve is needed at the seam.
    function paint(target,index,seconds) {
      c=target;
      shot=index%4;
      t=index===4?seconds-28:seconds;
      const begin=shot ? times[shot-1] : times[3]-28;
      u=clamp((t-begin+1)/(times[shot]-begin+1));
      c.save();
      if(kind==='cradle') {
        t=seconds;
        cradle();
        c.restore();
        return;
      }
      const [ax,ay,dolly,dx,dy,roll=0]=shots[shot];
      const f=camera(.62*u+.38*ease(u))-.5;
      const a=f*roll*PI/180;
      const needX=abs(W*cos(a))+abs(H*sin(a)),needY=abs(H*cos(a))+abs(W*sin(a));
      let scale=max(needX/1000,needY/750)*(1.069+abs(dolly)/190+f*dolly/100);
      if (kind==='compass' && shot<2 && W/H<.91) {
        // Leave enough desk around the rosette to see the whole construction.
        c.drawImage(art[1],-.07*W,0,H*4/3,H);
        c.fillStyle='rgba(43,25,13,.4)';c.fillRect(0,0,W,H);
        scale=W/630*(1+.05*f);
      }
      const offset=(d,gap)=>gap<=0?0:max(-gap,min(gap,d));
      const x=offset(500-ax-f*10*dx, .49*(1000-needX/scale));
      const y=offset(375-.75*ay-f*7.5*dy, .49*(750-needY/scale));
      c.translate(W/2,H/2);c.rotate(a);c.scale(scale,scale);c.translate(x-500,y-375);
      if(kind!=='compass'||shot>=2) c.drawImage(art[shot],0,0,1000,750);
      animate();
      c.restore();
    }
    return fraction=>{
      const seconds=28*frac(max(0,fraction));
      const w=canvas.clientWidth,h=canvas.clientHeight;
      if(!w||!h)return;
      const d=min(devicePixelRatio||1,2,2560/max(w,h));
      W=Math.round(w*d); H=Math.round(h*d);
      if(canvas.width!==W||canvas.height!==H){
        canvas.width=buffer.width=W;
        canvas.height=buffer.height=H;
      }
      const index=1+times.findLastIndex(cue=>seconds>=cue);
      paint(first,index,seconds);
      const fade=1.07;
      if(kind!=='cradle' && index<4 && seconds>times[index]-fade) {
        paint(second,index+1,seconds);
        first.save(); first.globalAlpha=ease((seconds-times[index]+fade)/fade);
        first.drawImage(buffer,0,0);first.restore();
      }
    };
  }
  return {has:kind=>Object.hasOwn(plans,kind),scene};
})();
