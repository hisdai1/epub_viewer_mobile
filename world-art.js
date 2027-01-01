// A small illustrated archipelago generated on the device. Only the title selects
// a palette and a repeatable arrangement. No library, covers or requests here.
'use strict';
window.epvWorldArt = (() => {
  const { sin, cos, PI, sqrt, min, max } = Math, tau = PI * 2;
  // Zenith, horizon, mountains, shore, water, shadow, stone, roof, enamel, sun.
  const inks = {
    coast: '327595 ffe6ba 66989a 244b57 267685 113f52 f4dcc0 bb4431 26a8ad f79258',
    peaks: '415e7b fde1ae 6f8580 193c42 316065 193344 c9bf9c 384664 b24c32 f4a759',
    dunes: '406c86 fddcab c58458 85493e ac673e 623932 f4bd6d 07636a d5502e fff5bf',
    orbit: '081130 a27682 673f67 272849 1a2745 171938 c3ad9f 277994 e97746 f3c392',
    grove: '62968a f8e7b5 69977e 1c544d 377765 173e40 f5ca84 b65135 227873 f69547',
    deep:  '06212e 63bfbc 256673 133344 105462 082736 cea06a 307773 42dddf fff6bd',
    brass: '24384e f5c481 93615b 512f3f 333955 281f36 fdc984 975138 50b2a0 ffdf8f',
    cloud: '396192 ffe2c8 8f92ba 28466c 55729f 212e56 ffd991 c14e49 d1974c fffad1',
    port:  '397288 ffe5bd 77918d 294851 255368 193949 e5c38e 1f7479 c55935 f99a58',
  };
  function describe(title) {
    const name = String(title || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().trim();
    let seed = 41;
    for (const c of name) seed = (Math.imul(31, seed) + c.codePointAt(0)) >>> 0;
    const film = /אני זוכר את למוריה|\bi remember lemuria\b/.test(name);
    const kind = film || /למורי|אדמה|פנים כדור הארץ|הארץ החלול|יבשות|עמקים|גביש|תהום|אטלנטי|מערה|lemuria|underground|crystal|atlantis/.test(name) ? 'deep'
      : /מצרי|פירמיד|פרעו|חולית|מדבר|חניכה|שערים|עתיק|קדומ|היסטוריה|egypt|desert|pyramid|dune\b/.test(name) ? 'dunes'
      : /^ami\b|^[עא]מי( |$)|ים התיכון|אוקיאנוס|חוף|ספינה|מסע|מסעות|המים|נמל|סירה|island|ocean|coast|\bsea\b/.test(name) ? 'coast'
      : /טרנסילבנ|מגילה|שלג|יער|נגרות|אנטארקט|טבע|חיות|מלאכה|דרקון|רישום|הרים|עץ|טירה|זאב|transylvan|forest|castle|mountain/.test(name) ? 'peaks'
      : /כוכב|גלק|אסטרל|עב.מ|מכונה|כוחות|ארכיון|חללית|רוזוול|דיפלומטיה|יקום|חלל|חוצנ|קוסמי|אסטרו|פלנט|זמן|משחק|space|star|galax|planet|cosmos/.test(name) ? 'orbit'
      : /אלכימי|מתמטי|פיזיק|כימי|זהב|סמלים|מאגי|סוד|חותם|הרמטי|מטוטלת|אלכימ|alchem|gold|math|science/.test(name) ? 'brass'
      : /נפש|מוות|בריאה|החיים|חלום|מחשב|הכרה|העולם|חזון|מלאכים|dream|heaven|angel/.test(name) ? 'cloud'
      : /יוג|בודה|ויפאס|סוטרה|נשמה|תודעה|מדיט|רוח|מזרח|הודו|הארה|אלוה|טאו|חכמה|סאוויט|אורובינדו|שמבאלה|הדרכה|אג.נדה|חינוך|היפנו|שאלות|האם$|דרך|yoga|soul|spirit|india|buddha|tao\b/.test(name) ? 'grove' : 'port';
    return { kind, seed, film, key: kind + '-' + seed };
  }

  function random(seed) {
    return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  }
  const colour = (a, b, n) => 'rgb(' + a.map((v,i) => Math.round(v + (b[i] - v) * n)).join(',') + ')';
  const rgb = v => 'rgb(' + v.join(',') + ')';

  // A full turn, with the altitude, approach, and focal length travelling on
  // separate periodic curves. Faces are culled from the camera's true position.
  function scene(canvas, { seed, kind }) {
    const g = canvas.getContext('2d', { alpha: false });
    const rand = random(seed);
    const [sky, mist, ridge, bank, lake, dark, ivory, roof, bright, sun] =
      inks[kind].split(' ').map(hex => hex.match(/../g).map(c => parseInt(c,16)));
    const night = kind === 'orbit' || kind === 'deep', sand = kind === 'dunes';
    const turn = rand() * tau, light = (rand() < .5 ? -1 : 1)*(.155 + rand()*.12);
    const paper = document.createElement('canvas');
    paper.width = paper.height = 192;
    const brush = paper.getContext('2d'), grain = brush.createImageData(192,192);
    const noise = random(10);
    for (let i=0; i<grain.data.length; i+=4) {
      const lum = noise() < .5 ? 12 : 255;
      grain.data.set([lum,lum*.97,lum*.82,noise()*17], i);
    }
    brush.putImageData(grain,0,0);
    const texture=g.createPattern(paper,'repeat');
    const height = .86 + .22 * rand(), spin = rand() < .5 ? -1 : 1;
    const approach=.6+rand()*.57, climb=4.1+rand()*2.55;
    const peaks = Array.from({ length: 4 }, (_, i) => {
      const points = [];
      for (let k = 0; k < 1200; k++) {
        const a = k * tau / 1200 + turn + i;
        const y = (.19 + .046 * sin(9*a) + .05 * sin(16*a) + .018 * cos(34*a) +
          .008 * cos(107*a) + .014 * rand()) * (1 - i * .235);
        points.push(y * (sand ? .46 : kind === 'peaks' ? .91 : .64));
      }
      return points;
    });
    const stars = Array.from({length: 420}, () => [tau*rand(),.04 + rand()*.6,rand()]);
    const waves = Array.from({length: 1700}, () => {
      const a = tau * rand(), r = 4 + 48 * rand() ** 1.6;
      return [r*cos(a), r*sin(a), .025 + rand()**3 * .54, a];
    });
    const islands = [], flotilla = [];
    const polar = (x,z,r,a) => [x + r*sin(a), z + r*cos(a)];
    function island(x, z, r, main) {
      const objects = [], sides = main ? 60 : 29;
      const rim = Array.from({length: sides}, (_, i) => {
        const a = i*tau/sides;
        const [u,v] = polar(x,z,r*(.9+.13*rand()),a);
        return [u,v, .43 + .17*rand()];
      });
      const size = r / 4.6;
      if (main || rand()>.46) objects.push({ x,z, size: size*height, style:main ? kind : 'hut', angle:turn });
      else for (let j=0;j<11;j++) {
        const [u,v]=polar(x,z,r*rand()*.49,rand()*tau);
        objects.push({x:u,z:v,size:(1+rand()*2.4)*size,style:'tree',angle:j,tone:rand()});
      }
      const count = main ? 7 + Math.floor(rand()*4) : 3;
      for (let i = 0; i < count; i++) {
        const a = tau*i/count + turn;
        const [u,v] = polar(x,z,.59*r,a);
        objects.push({ x:u, z:v, size:size*(.26+rand()*.23), style: main && i%3===0 && !['coast','orbit'].includes(kind) ? kind : 'hut', angle:a });
      }
      for (let i = 0; i < (main ? 78 : 20); i++) {
        const a = rand()*tau;
        const [u,v] = polar(x,z,(.7+.16*rand())*r,a);
        objects.push({ x:u,z:v, size:(.48+rand()**2*1.42)*size, style:'tree', angle:a, tone:rand() });
      }
      islands.push({x,z,r,rim,objects,main});
    }
    island(0,0,4.6,true);
    for (let i=0;i<13;i++) {
      const a = turn + i*tau/13;
      island(...polar(0,0, i%3 ? 31+rand()*8 : 11.8, a), 1.4 + rand()*1.6, false);
    }
    for (let i=0;i<9;i++) flotilla.push([6.3+rand()*3.8,i*tau/9,.4+rand()*.7]);

    let w,h,f,horizon,yaw,theta,D,eye,cp,sp,cy,sy,unit,detail;
    const depth = (x,z) => D - x*sy - z*cy;
    // Camera space depth and the local projected scale travel with each point.
    function project(x,y,z) {
      const d = depth(x,z), rel = eye-y;
      const k = f / max(.05, d*cp + rel*sp);
      return [w*.5 + (x*cy - z*sy)*k, h*.5 + (rel*cp-d*sp)*k, k];
    }
    function shape(points, fill, stroke, width = .6) {
      g.beginPath();
      for (const p of points) g.lineTo(p[0],p[1]);
      if (fill) {
        g.closePath();
        g.fillStyle = fill;
        g.fill();
      }
      if (stroke) {
        g.strokeStyle = stroke;
        g.lineWidth = width*unit;
        g.stroke();
      }
    }
    const oval = (x,y,rx,ry,fill,tilt=0) => {
      g.fillStyle=fill;
      g.beginPath();
      g.ellipse(x,y,rx,ry,tilt,0,tau);
      g.fill();
    };
    function wash(y,end,c1,c2) {
      const gradient = g.createLinearGradient(0,y,0,end);
      gradient.addColorStop(0,c1);
      gradient.addColorStop(1,c2);
      g.fillStyle=gradient;
      g.fillRect(0, max(0,y), w, end-max(0,y)+1);
    }
    function background() {
      const az = light-yaw, sx = w*.5 + f*Math.tan(az)/cp;
      const sy = horizon - f * (night ? .168 : .156);
      const r = f * (night ? .066 : .052);
      if (horizon > 0) {
        wash(min(0,horizon-h*.65),horizon,rgb(sky),rgb(mist));
        if (night) for (const [a,e,k] of stars) {
          if (cos(a-yaw) < .55) continue;
          const x=w*.5+f*Math.tan(a-yaw);
          oval(x,horizon-e*f,(k+.35)*unit,(k+.35)*unit,'#ffedcbbb');
        }
        if (cos(az) > .35) {
          const glow=g.createRadialGradient(sx,sy,0,sx,sy,r*2.8);
          glow.addColorStop(0,'#fff3d878'); glow.addColorStop(1,'#ffcc6b00');
          oval(sx,sy,r*2.8,r*2.8,glow);
          if (kind === 'orbit') oval(sx,sy,1.7*r,.25*r,'#f2c98fc7',-.33);
          oval(sx,sy,r,r,rgb(sun));
          for (let j=0;j<19;j++) {
            const q=sin(j*23.1);
            const u=r*sqrt(1-q*q);
            shape([[sx-u,sy+r*q],[sx+u,sy+r*q]],null,'#ffeab641',(1+j%3));
          }
          if (kind === 'orbit') {
            oval(sx,sy+r*.13,1.65*r,.1*r,'#fff4b380',-.33);
            oval(sx+r*1.65,sy-r*.89,r*.11,r*.11,'#f0b282');
          }
        }
        for (let j=0;j<peaks.length;j++) {
          const layer=peaks[j], line=[[0,horizon+1]];
          const left = Math.atan(w*.5*cp/f);
          for (let i=Math.floor((yaw-left)*1200/tau);i<=Math.ceil((yaw+left)*1200/tau);i++) {
            const a = i*tau/1200-yaw;
            line.push([w*.5 + f*Math.tan(a)/cp, horizon-layer[(i+2400)%1200]*f/cos(a)]);
          }
          line.push([w,horizon+1]);
          const ink=colour(mist,ridge,.24+j*.235);
          shape(line,ink);
          if (!sand && j < 2) {
            for (let k=2;k<line.length-1;k++) {
              const p=line[k-1], q=line[k], b=max(0,(horizon-q[1]-.123*f)*.39);
              if (b>0 && p[1]>q[1]) shape([p,q,[q[0]-b*.43,q[1]+b]],'#fff2cd88');
            }
          }
        }
      }
      wash(horizon,h,colour(mist,lake,.18),colour(lake,dark,.42));
      g.lineCap='round';
      for (const [x,z,len,a] of waves) {
        if (depth(x,z)<2) continue;
        const [u,v,k]=project(x,0,z);
        if (u < -k || u>w+k || v>h) continue;
        const gleam = cos(az)>.4 && Math.abs(sx-u)<f*(.02+.12*Math.abs(sin(7*a)));
        g.strokeStyle=gleam?'#ffe291a8':a<PI?'#fff4cb35':'#09223328';
        g.lineWidth = max(.4*unit,.021*k);
        g.beginPath(); g.moveTo(u,v); g.lineTo(u+k*len*(.88+.25*sin(3*theta+a)),v); g.stroke();
      }
    }

    function tree(o) {
      const [x,y,k] = project(o.x,.48,o.z), r = k*o.size;
      const c = o.tone>.84 && !night ? colour(bright,sun,.46) : colour(dark,bank,.3+.68*o.tone);
      g.fillStyle=rgb(dark);
      g.fillRect(x-.023*r,y-r*.82,.046*r,.86*r);
      if (kind==='coast' || sand) {
        for (let j=-3;j<=3;j++) {
          const u=x+j*r*.106, v=y-r*(1.08-.046*j*j);
          shape([[x,y-r*.79],[u,v],[(x+u)*.5,y-.99*r+.013*j*j*r]],c);
        }
      } else if (kind==='grove') {
        oval(x,y-r*.6,r*.34,r*.41,c);
        oval(x+r*.08,y-r*.7,r*.24,r*.31,'#f9d57835');
      } else {
        const layers=detail && r>22*unit ? 6:3;
        for (let i=0;i<layers;i++) {
          const b=y-r*(.1+i*.69/layers), top=b-r*(.23+.69/layers), a=r*(.216-.156*i/layers);
          shape([[x-a,b],[x,top],[x+a,b],[x,b+r*.05]], c);
          if (detail) shape([[x-a,b],[x,top],[x,b-r*.13]], '#fff6c01f');
        }
      }
    }

    function tower({x,z,angle,size:s,style}) {
      const main = s>.8, count= sand?4 : style==='peaks'?6 : main?12:8;
      const step=tau/count, tilt=sand?turn+.45:angle;
      const wall=colour(ivory,mist,.11);
      const centre = project(x,.48,z), k=centre[2]*s;
      const fine=detail && k>16*unit;
      const point=(i,r,y)=>project(x+sin(i*step+tilt)*s*r,.48+y*s,z+cos(i*step+tilt)*s*r);
      function tier(bottom, top, lo, hi, pigment, panes=0) {
        const roofline=[];
        for (let i=0;i<count;i++) {
          const a=(i+.5)*step+tilt;
          const face=D*cos(yaw-a)-x*sin(a)-z*cos(a)-lo*s*cos(step/2);
          const p=point(i,hi,top), q=point(i+1,hi,top);
          roofline.push(p);
          const slope=(lo-hi)*cos(step/2)/(top-bottom);
          if (face+slope*(eye-.48-bottom*s)<=0) continue;
          const b=point(i,lo,bottom), c=point(i+1,lo,bottom);
          const lit=.23+.31*(1-cos(a-2.4))+.08*cos(a*2);
          const fill=colour(dark,pigment,min(.995,lit+.1));
          shape([p,q,c,b],fill,main?'#271c2544':fill,.45);
          if (panes && k>7*unit && face>0) {
            const at=(u,v)=>point(i+u,lo+(hi-lo)*v,bottom+(top-bottom)*v);
            for(let j=0;j<panes;j++) {
              const v=j/panes, t=(j+1)/panes;
              const glass = (i+j)%4===1 || night ? '#ffdc85':rgb(dark);
              const l=v+.17/panes, r=t-.17/panes;
              shape([at(l,.1),at(l,.69),at((l+r)/2,.88),at(r,.69),at(r,.1)],glass,fine?wall:null,.68);
              if (fine) {
                shape([at(l,.55),at(r,.55)],null,fill,.85);
                shape([at((l+r)/2,.1),at((l+r)/2,.8)],null,fill,.75);
              }
            }
          }
          if (fine && hi<lo && hi<.1) {
            shape([p,b],null,'#ffe6a770',.85);
            if (sand) for (let n=1;n<=19;n++) {
              const l=n/20;
              shape([point(i,lo*l,top*(1-l)), point(i+1,lo*l,top*(1-l))],null,'#562e1b42',.7);
            }
          }
        }
        if (hi>0 && eye>.48+top*s) shape(roofline,rgb(pigment));
      }
      if (style==='brass') {
        tier(0,.64,1.68,1.47,roof);
        tier(.64,2.15,1.42,1.42,ivory,1);
        tier(2.15,2.44,1.62,1.62,bright);
        tier(2.44,2.94,1.31,.51,roof);
        const [u,v]=point(0,0,4.27);
        g.save();
        g.translate(u,v);
        g.rotate(-.37);
        for (let j=0;j<4;j++) {
          g.beginPath();
          g.ellipse(0,0,1.44*k,k*(.12+.27*j),theta+j*.87,0,tau);
          g.lineWidth=max(.72*unit,.052*k); g.strokeStyle=rgb(dark); g.stroke();
          g.lineWidth=max(.55*unit,.031*k); g.strokeStyle=rgb(sun); g.stroke();
        }
        for (let j=0;j<24;j++) {
          const a=j*tau/24+theta;
          oval(cos(a)*k*1.44,sin(a)*k*1.44,.043*k,.043*k,rgb(sun));
        }
        oval(0,0,.53*k,.53*k,rgb(bright));
        oval(-.12*k,-.16*k,.22*k,.22*k,'#ffefbd70');
        g.restore();
        return;
      }
      if (style==='hut') {
        tier(0,.24,1.29,1.29,ivory);
        tier(.24,1.22,1.09,1.09,ivory,1);
        tier(1.22,1.35,1.24,1.24,bright);
        tier(1.35,sand?1.46:1.93+.47*cos(angle*6),1.26,sand?1.16:0,cos(angle)>.2 ? roof : bank);
        return;
      }
      if (sand) {
        tier(0,2.94,2.46,.001,ivory);
        tier(2.63,3,.302,.001,sun);
        return;
      }
      tier(0,.22,1.68,1.61,ivory);
      tier(.22,.4,1.52,1.49,roof);
      const lighthouse=style==='coast', tall=style==='peaks';
      const floors=lighthouse?5:style==='grove'?3:2;
      const R=i=>lighthouse ? .76-.072*i : 1.26-.18*i;
      let y=.4;
      for (let i=0;i<floors;i++) {
        const dy=lighthouse ? .85 : tall?1.44:.93;
        const r=R(i);
        tier(y,y+dy,r,lighthouse?R(i+1):r,lighthouse && i%2 ? roof:ivory,lighthouse?0:main?2:1);
        y+=dy;
        if (!lighthouse) {
          tier(y,y+.12,r+.12,r+.12,bright);
          tier(y+.12,y+.41,r+(style==='grove' ? .55 : .24),r-.14,roof);
          y+=.41;
        }
      }
      if (style==='orbit' || style==='port') {
        for (let i=0;i<5;i++) {
          const a=i*PI/10,b=(i+1)*PI/10;
          tier(y+sin(a),y+sin(b),cos(a),cos(b),roof);
        }
        y++;
      } else if (lighthouse) {
        tier(y,y+.14,.86,.86,dark);
        tier(y+.14,y+.94,.52,.52,sun,1);
        tier(y+.94,y+1.5,.65,0,roof);
        y+=1.5;
      } else {
        const dy=tall?2.14:style==='deep'?2.9:1.2;
        tier(y,y+dy,R(floors-1),0,style==='deep'?bright:roof);
        y+=dy;
      }
      const [u,v]=point(0,0,y);
      if (style==='orbit') {
        g.save();
        g.translate(u,v-k*.52);
        g.rotate(.53);
        for (let j=0;j<4;j++) {
          g.beginPath();
          g.ellipse(0,0,k*.94,k*(.11+.18*j),j+theta,0,tau);
          g.lineWidth=max(.8*unit,k*.027); g.strokeStyle=rgb(sun); g.stroke();
        }
        oval(0,0,k*.34,k*.34,rgb(sun)); g.restore();
      } else {
        shape([[u,v],[u,v-.87*k]],null,rgb(dark),1);
        const len=.69*k*cos(yaw+.6);
        shape([[u,v-.84*k],[u+len,v-(.76+.11*sin(8*theta))*k],[u+len*.8,v-.62*k],[u+len,v-.45*k],[u,v-.53*k]],rgb(bright));
        oval(u,v-.9*k,.044*k,.044*k,'#ffdf92');
      }
    }

    function land({x,z,r,rim,objects,main}) {
      if (depth(x,z)<r) return;
      const [u,v,k]=project(x,0,z);
      if (u < -2*r*k || u>w+2*r*k || v < 0 || v-2*r*k>h) return;
      detail=main;
      const band=scale=>rim.map(([a,b,t])=>project(x+(a-x)*scale,scale>1?0:t,z+(b-z)*scale));
      const shore=band(1.14), plateau=band(1);
      if (!sand) {
        for (let j=0;j<14;j++) {
          const m=1.16+j*.023;
          const ripple=band(m).map(([u,v])=>[u,v+unit*sin(theta*4+j*1.7)]);
          shape(ripple,null,j%3?'#0a273637':'#fff2bf72',j%3?1.4:.7);
        }
      }
      shape(band(1.19),'#fff1bc52','#fff0c1ab',.85);
      shape(shore,rgb(dark));
      for (let i=0;i<rim.length;i++) {
        const j=(i+1)%rim.length;
        const ink=colour(dark,ivory,.22+.15*sin(i*21));
        shape([plateau[i],plateau[j],shore[j],shore[i]],ink,ink);
      }
      shape(plateau,colour(bank,ivory,.22),colour(bank,sun,.4),1);
      objects.sort((a,b)=>depth(b.x,b.z)-depth(a.x,a.z));
      for (const o of objects) {
        const [bx,by,bk]=project(o.x,.5,o.z);
        const [tx,ty]=project(o.x+o.size*.51,.49,o.z+o.size*.42);
        const r=bk*o.size*(o.style==='tree' ? .14 : .68);
        oval((tx+bx)/2,(ty+by)/2,Math.hypot(tx-bx,ty-by)*.57+r,r*.68,'#0a1c2966',Math.atan2(ty-by,tx-bx));
      }
      for(const o of objects) o.style==='tree' ? tree(o) : tower(o);
    }

    function sail(x,z,s) {
      const [u,v,k]=project(x,.04,z), r=s*k, air=kind==='deep'||kind==='orbit';
      if (u < -r || u > w+r || v>h+2*r) return;
      if (kind==='cloud') {
        const y=v-k*(2.3+sin(theta+z)*1.4);
        oval(u,y,r*.47,r*.59,rgb(roof));
        oval(u,y,r*.29,r*.59,rgb(sun));
        oval(u,y,r*.13,r*.59,rgb(roof));
        for (const sign of [-1,1]) shape([[u+sign*r*.23,y+r*.48],[u+sign*r*.12,y+r*.8]],null,rgb(dark),1);
        g.fillStyle=rgb(dark); g.fillRect(u-r*.13,y+r*.77,r*.26,r*.19);
        return;
      }
      if (air) {
        const y=v-k*(2.6+sin(theta+z)*1.2);
        oval(u,y,r*.82,r*.145,rgb(dark));
        oval(u,y-.09*r,.52*r,.17*r,rgb(bright));
        oval(u,y,r*.74,r*.027,rgb(sun));
        return;
      }
      shape([[u-r*.62,v-r*.18],[u+r*.62,v-r*.18],[u+r*.38,v],[u-r*.34,v]],rgb(dark));
      shape([[u,v],[u,v-r*1.36]],null,rgb(dark),1);
      shape([[u+.04*r,v-r*1.33],[u+.56*r,v-.29*r],[u+.04*r,v-r*.22]],'#fff1c5');
      shape([[u-.03*r,v-r*1.08],[u-.46*r,v-.21*r],[u-.03*r,v-r*.23]],rgb(bright));
    }

    return fraction => {
      const scale=min(window.devicePixelRatio||1, 2, 2560/max(canvas.clientWidth,canvas.clientHeight,1));
      w=Math.round(canvas.clientWidth*scale)||canvas.width;
      h=Math.round(canvas.clientHeight*scale)||canvas.height;
      if (canvas.width!==w || canvas.height!==h) { canvas.width=w; canvas.height=h; }
      unit=max(.55,min(w,h)/740);
      theta=(fraction%1)*tau;
      yaw=spin*(theta-.21*sin(theta));
      D=19.9+4.05*cos(theta+approach);
      eye=4.1+climb*(1-cos(theta));
      const aim=2.46+.53*sin(theta)+(sand?-.86:.34);
      const pitch=Math.atan((eye-aim)/D);
      cp=cos(pitch); sp=sin(pitch); cy=cos(yaw); sy=sin(yaw);
      f=min(1.48*h,1.62*w)*(1+.075*sin(theta));
      horizon=h*.5-f*sp/cp;
      background();
      const queue=islands.slice();
      if (!sand) for (const [r,a,s] of flotilla) {
        const [x,z]=polar(0,0,r,a-.65*sin(theta));
        queue.push({x,z,s});
      }
      queue.sort((a,b)=>depth(b.x,b.z)-depth(a.x,a.z));
      for(const obj of queue) {
        g.globalAlpha=1-min(.73,max(0,(depth(obj.x,obj.z)-24)*.018));
        if (obj.r) land(obj); else sail(obj.x,obj.z,obj.s);
      }
      g.globalAlpha=1;
      g.fillStyle=texture;
      g.fillRect(0,0,w,h);
    };
  }

  function poster(spec) {
    const still=document.createElement('canvas');
    still.width=1120;
    still.height=564;
    scene(still,spec)(0);
    return still.toDataURL('image/jpeg',.94);
  }
  return { describe, scene, poster };
})();
