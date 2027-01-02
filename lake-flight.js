// A lake in the reader's print. Source pixels describe the distant shore.
// The boat, its reflection and the ripples it sends out share a water plane.
// Every pose is a function of time, including after a seek.
'use strict';
window.epvLake = (() => {
  const { sin, cos, PI } = Math, tau = PI * 2;
  const width = 1650, height = 550, horizon = 368, focal = 860, eye = 38, axis = 560;
  let prepared;

  function load() {
    if (!prepared) {
      const source = new Image();
      source.src = 'icons/lake.jpg';
      prepared = source.decode().then(() => backdrop(source)).catch(error => {
        prepared = null;
        throw error;
      });
    }
    return prepared;
  }

  // Extend the neighbouring texture under moving subjects once, offscreen.
  // No pixel readback (the reader also works from file:).
  function backdrop(image) {
    const layer = document.createElement('canvas');
    layer.width = width;
    layer.height = height;
    const ctx = layer.getContext('2d');
    ctx.drawImage(image, 0, 0);
    function patch(x, y, w, h, dx, dy, feather, sample = w) {
      const tile = document.createElement('canvas');
      tile.width = w;
      tile.height = h;
      const c = tile.getContext('2d');
      c.drawImage(image, x+dx, y+dy, sample, h, 0, 0, w, h);
      c.globalCompositeOperation = 'destination-in';
      for (const [a,b] of [[w,0],[0,h]]) {
        const edge = c.createLinearGradient(0,0,a,b);
        const f = feather / (a+b);
        edge.addColorStop(0, 'transparent');
        edge.addColorStop(f, 'black');
        edge.addColorStop(1-f, 'black');
        edge.addColorStop(1, 'transparent');
        c.fillStyle = edge;
        c.fillRect(0,0,w,h);
      }
      ctx.drawImage(tile, x, y);
    }
    patch(747, 84, 45, 23, -51, 0, 6);
    patch(716, 111, 40, 22, -28, -14, 6);
    patch(773, 106, 38, 23, -22, 2, 6, 24);
    // Restore the pine behind the printed smoke. Keep the chimney lip and
    // the first few pixels of the plume as a fixed point of attachment.
    patch(204, 217, 22, 36, 34, 0, 5);
    patch(213, 238, 21, 35, 24, 0, 4);
    patch(382, 390, 207, 102, -81, 0, 15, 98);
    patch(473, 385, 124, 111, 301, 0, 25, 77);
    return layer;
  }

  // World coordinates in the boat's local frame. Raised ends, curved ribs,
  // four strakes, thwarts and both rails. Reflect the same hull below water.
  function boat(ctx, project, t, mirror, hull) {
    const ink = '#242d28', rim = '#ecc078';
    const roll = .073*sin(8*t), pitch = .025*sin(6*t+.8);
    const {x0,z0,heading} = hull;
    const heave = .55*sin(9*t) + .18*sin(14*t);
    const scale = project(x0,0,z0)[2];
    const point = (u, side, h) => {
      const x = (29+7.5*h)*u, z = side * (10 - 9.65*u*u) * (.72 + .28*h);
      const y = h * (5.8+4.3*u**4) + 1.9*u**4 + pitch*x + (roll+.12)*z + heave;
      const p = project(x0+x*cos(heading)-z*sin(heading),mirror ? -y : y,z0+z*cos(heading)+x*sin(heading));
      if (mirror) {
        p[0] += 2.1*sin(p[1]*2 + 12*t);
        p[1] += .65*cos(p[0]+15*t);
      }
      return p;
    };
    const row = (side,h,from=-1,to=1) =>
      Array.from({length:33}, (_,i) => point(from+(to-from)*i/32,side,h));
    function draw(pts, fill, stroke=ink, weight=.55) {
      ctx.beginPath();
      for (const [x,y] of pts) ctx.lineTo(x,y);
      if (fill) {
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = scale*weight;
        ctx.stroke();
      }
    }
    ctx.save();
    ctx.lineCap = ctx.lineJoin = 'round';
    if (mirror) ctx.globalAlpha = .29;
    // The far side and the floor seen through the gunwales.
    if (!mirror) {
      draw(row(1,1).concat(row(-1,1,1,-1)), '#3c392b');
      draw(row(1,.97).concat(row(1,.17,1,-1)), '#80512d');
      for (let i=-8; i<=8; i++) {
        const u = i/9;
        draw([point(u,1,1),point(u,1,.2),point(u,-1,.2)], null, '#cc914f',.82);
        draw([point(u+.02,1,1),point(u+.02,1,.2)], null, ink,.56);
      }
      for (const u of [-.61,-.18,.25,.66]) {
        draw([point(u,1,.76),point(u+.1,1,.76),point(u+.1,-1,.76),point(u,-1,.76)], '#bf8548');
        draw([point(u,1,.79),point(u,-1,.79)], null, rim,.43);
      }
      draw(row(1,1),null,rim,.89);
    }
    const tones = ['#28332c','#543f28','#80522d','#a76a35'];
    for (let n=0; n<4; n++) {
      const low = n/4, high = low+.25;
      draw(row(-1,low).concat(row(-1,high,1,-1)),tones[n],ink,.43);
      draw(row(-1,high-.06,-.83,.95),null,'#f9bc7066',.27);
    }
    if (!mirror) {
      for (let i=0; i<100; i++) {
        const u = .94*sin(i*61), h = .5+.45*cos(71*i);
        draw([point(u-.04,-1,h),point(u+.04,-1,h+.01)],null,i%3 ? '#28231873' : '#eaba7780', .22);
      }
      draw([point(-.85,-1,0),point(-.85,-1,1.16)],null,ink,1.8);
      draw([point(-.84,-1,0),point(-.84,-1,1.16)],null,rim,.48);
    }
    draw(row(-1,1),null,ink,1.4);
    draw(row(-1,1.04),null,rim,.58);
    for (const u of [-.96,.985]) {
      const post = [point(u,-1,.07),point(u,-1,1.17)];
      draw(post,null,ink,1.85);
      draw(post,null,'#ba844a',.68);
    }
    if (!mirror) {
      const [x,y] = point(.98,-1,1), [a,b] = project(3,0,hull.mooring+17);
      ctx.beginPath();
      ctx.moveTo(x,y);
      ctx.quadraticCurveTo(x+3,y+22,a,b);
      ctx.strokeStyle = '#504834';
      ctx.lineWidth = .38*scale;
      ctx.stroke();
    }
    ctx.restore();
  }

  // A soft edge that survives reduction to a narrow shelf banner.
  function smokeBrush() {
    const wisp = document.createElement('canvas');
    wisp.width = wisp.height = 48;
    const brush = wisp.getContext('2d');
    const mist = brush.createRadialGradient(24,24,0,24,24,24);
    mist.addColorStop(0,'#fff0c1');
    mist.addColorStop(.48,'#ffedbde6');
    mist.addColorStop(.76,'#ffeec033');
    mist.addColorStop(1,'#ffeec000');
    brush.fillStyle = mist;
    brush.fillRect(0,0,48,48);
    return wisp;
  }

  let wisp;
  function sky(ctx,t) {
    ctx.save();
    ctx.fillStyle = '#203c3ad9';
    for (const [i,dx,dy,size] of [[0,0,0,1],[1,-34,26,.77],[2,22,21,.74]]) {
      const wing = sin((31+i)*t+i);
      ctx.save();
      ctx.translate(771+dx+130*sin(t),85+dy+12*sin(2*t)-27*sin(t)+2*wing);
      ctx.scale(size*(1+.17*sin(t)),size);
      ctx.beginPath();
      for (const side of [1,-1]) {
        ctx.moveTo(0,2.5);
        ctx.quadraticCurveTo(6*side,-4-4*wing,15*side,-4-9*wing);
        ctx.quadraticCurveTo(8*side,-7-4*wing,0,-1);
      }
      ctx.fill();
      ctx.restore();
    }
    // Let curls travel upward through the column. The breeze gains leverage
    // with height and all phases meet again at the end of the loop.
    if (!wisp) wisp = smokeBrush();
    for (let i=0; i<48; i++) {
      const f = i/48, curl = 14*f-9*t, eddy = 31*f-17*t;
      const drift = 6.4*sin(curl)+2.3*sin(eddy)+3*sin(3*f-2*t);
      const x = 222-21*f*f+f*drift, y = 272-76*f;
      const r = 2.6+7*f+1.25*sin(PI*f)*cos(eddy);
      ctx.globalAlpha = .92*(1-f*f)/(1+1.7*f);
      ctx.drawImage(wisp,x-r,y-r,2*r,2*r);
    }
    ctx.restore();
  }

  // Compose the reflection at print resolution first. Subpixel strips drawn
  // directly on a small banner mostly disappear when the browser rescales it.
  let reflection;
  function refract(ctx, image, t) {
    if (!reflection) {
      const layer = document.createElement('canvas');
      layer.width = width;
      layer.height = height-horizon;
      reflection = layer.getContext('2d', {alpha:false});
    }
    const water = reflection.canvas;
    // Cover the exposed ends of displaced rows even on the first frame.
    reflection.drawImage(image,0,-horizon);
    for (let i=0; i<water.height; i++) {
      const depth = Math.sqrt(i/water.height);
      // Waves spread farther apart towards the viewer. The two trains
      // travel at different speeds, both periodic at the loop boundary.
      const phase = Math.log1p(i/45);
      const a = 37*phase-13*t, b = 63*phase-17*t;
      const dx = depth*(3*sin(a)+1.6*cos(b));
      const dy = depth*(1.85*cos(a)+.95*sin(b));
      const y = Math.min(height-1,horizon+i+dy);
      reflection.drawImage(image,0,y,width,1,dx,i,width,1);
    }
    ctx.drawImage(water,0,horizon);
  }

  // Short, tapered crests in the direction of the wind. Pair a shaded
  // trough with the sky reflected on its lip, warmer on the sun's path.
  function surface(ctx, t) {
    const frac = x => x-Math.floor(x);
    for (let i=0; i<340; i++) {
      const k = frac(i*.618034), u = frac(i*.39277);
      const along = i%4===0 ? 640+(u-.5)*(85+108*k) : 120+u*1300;
      const phase = (9+i%5)*t+i*2.37;
      const wave = sin(phase);
      const x = along+(7+12*k)*wave;
      const y = 375+178*k+(1+4*k)*cos(phase);
      const gold = Math.abs(along-640) < 39+38*k;
      const length = (7+18*frac(i*.841))*(.5+k)*(1+.34*wave);
      const h = (.55+1.8*k)*(1+.26*cos(phase));
      const bend = h*sin(phase+i);
      const light = (.5+.5*sin(phase+2.1*i))**2;
      ctx.globalAlpha = (.11+.23*light)*(.52+k);
      ctx.fillStyle = gold ? '#b45d27' : '#103b3a';
      ctx.beginPath();
      ctx.moveTo(x-length,y);
      ctx.quadraticCurveTo(x,y+bend+2*h,x+length,y);
      ctx.quadraticCurveTo(x,y+bend,x-length,y);
      ctx.fill();
      ctx.globalAlpha = (gold ? .86 : .48)*light;
      ctx.fillStyle = gold ? '#fffacd' : '#fff2bd';
      ctx.beginPath();
      ctx.moveTo(x-length*.83,y);
      ctx.quadraticCurveTo(x,y+bend-2*h,x+length*.83,y);
      ctx.quadraticCurveTo(x,y+bend,x-length*.83,y);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // Each rise of the moored hull sends a wave out across the water plane.
  // Project it like the boat so it foreshortens as the camera descends.
  function wake(ctx, project, t, hull) {
    const {x0,z0,heading} = hull;
    const scale = project(x0,0,z0)[2], ca = cos(heading), sa = sin(heading);
    ctx.save();
    ctx.lineCap = 'round';
    for (let n=0; n<3; n++) {
      const age = ((9*t/tau+n)%3)/3;
      const radius = 10+65*age;
      const strength = sin(PI*age)**.8;
      ctx.beginPath();
      for (let j=0; j<=96; j++) {
        const a = j*tau/96;
        const r = radius + .9*sin(5*a+8*t)+.6*cos(9*a-4*t);
        const u = (r+21)*cos(a), v = r*sin(a);
        const [x,y] = project(x0+u*ca-v*sa,0,z0+u*sa+v*ca);
        if (j===0 || sin(4*a+3*age)<-.68) ctx.moveTo(x,y);
        else ctx.lineTo(x,y);
      }
      ctx.globalAlpha = strength*.38;
      ctx.strokeStyle = '#133c38';
      ctx.lineWidth = scale*1.95;
      ctx.stroke();
      ctx.globalAlpha = strength*.85;
      ctx.strokeStyle = '#ffdf9c';
      ctx.lineWidth = scale*.81;
      ctx.stroke();
    }
    ctx.restore();
  }

  function scene(canvas, image, banner, offscreen) {
    const ctx = canvas.getContext('2d', {alpha:false});
    return fraction => {
      const boxW = offscreen ? canvas.width : canvas.clientWidth, boxH = offscreen ? canvas.height : canvas.clientHeight;
      if (!boxW || !boxH) return;
      const pixel = offscreen ? 1 : Math.min(devicePixelRatio, 2560/Math.max(boxW,boxH));
      const w = Math.round(boxW*pixel), h = Math.round(boxH*pixel);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const t = fraction % 1 * tau, climb = banner ? 0 : (1-cos(t))/2, pass = banner ? 0 : sin(t);
      const vertical = Math.max(0,Math.min(1,(1.42-w/h)/.84));
      const zoom = banner ? Math.max(w/width,h/height) :
        Math.max(w/1070,h/524) * (1 + .28*climb);
      // The portrait composition visits the sun, rowboat and cabin in turn.
      const aim = axis - 53*vertical - (139+130*vertical)*climb + (46+48*vertical)*pass;
      const focus = 281 + 34*climb - 12*pass;
      const x = banner ? (w-width*zoom)*banner.anchor : Math.min(0,w/2-zoom*aim);
      // On panoramic shelves keep at least a quarter of the frame for water.
      const y = banner ? Math.min((h-height*zoom)/2, .75*h-horizon*zoom) : Math.min(0,h/2-zoom*focus);
      const lateral = 29*pass - 24*climb;
      const rise = 13*climb - 5*pass;
      const advance = 96*climb + 31*pass;
      const project = (u,v,z) => {
        const d = focal/(z-advance);
        return [axis+(u-lateral)*d, horizon+(eye+rise-v)*d, d];
      };
      ctx.setTransform(zoom,0,0,zoom,x,y);
      ctx.drawImage(image,0,0);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(111,421);
      for (const [a,b] of [[240,399],[263,385],[434,380],[600,369],[1650,369],
        [1650,550],[530,550],[405,516],[350,535],[295,492],[200,507]]) ctx.lineTo(a,b);
      ctx.closePath();
      ctx.clip();
      // Move the mooring farther out on shallow banners. Invert the projection
      // at three quarters of the visible water so the wake still fits below it.
      const waterDepth = (h-y)/zoom-horizon;
      const mooring = banner ? Math.max(443,eye*focal/(.75*waterDepth)) : 443;
      const hull = {mooring, x0:-44+2.1*sin(2*t), z0:mooring+3.2*cos(3*t), heading:.46+.085*sin(2*t)};
      refract(ctx,image,t);
      boat(ctx,project,t,true,hull);
      surface(ctx,t);
      wake(ctx,project,t,hull);
      ctx.restore();
      boat(ctx,project,t,false,hull);
      sky(ctx,t);
    };
  }

  // Only an on-screen, unobstructed banner may animate. One preference for
  // all three placements, independent from the full-length player.
  let still = false;
  const refresh = new Set();
  function setStill(on) {
    still = on;
    for (const update of refresh) update();
  }
  function preview(box, reduce) {
    const launch=box.querySelector('.lake-launch');
    const canvas=document.createElement('canvas');
    canvas.className='lake-preview';
    canvas.setAttribute('aria-hidden','true');
    canvas.hidden=true;
    const hit=document.createElement('span');
    hit.className='lake-hit';
    hit.setAttribute('aria-hidden','true');
    hit.onclick=()=>launch.click();
    box.append(canvas,hit);
    let active=false, frame, last, seconds=0, visible=false, loading=false, draw;
    const banner={anchor:0};
    function align() {
      // The print's percentage keeps the chimney in frame on narrow screens.
      banner.anchor=(parseFloat(getComputedStyle(box,'::before').backgroundPositionX) || 0)/100;
    }
    function paint() {
      draw(seconds/42);
    }
    function tick(now) {
      if (!active) return;
      if (last==null || now-last>=64) {
        if (last!=null) seconds+=Math.min(150,now-last)/1000;
        last=now;
        paint();
      }
      frame=requestAnimationFrame(tick);
    }
    function sync() {
      // Hiding the overlay restores the original print, including on first load.
      canvas.hidden=still || reduce.matches || !draw;
      const on=!canvas.hidden && visible && !document.hidden && canvas.clientWidth>0 && !document.querySelector('dialog[open]');
      if (on===active) return;
      active=on;
      cancelAnimationFrame(frame);
      last=null;
      if (on) frame=requestAnimationFrame(tick);
    }
    function show() {
      if (visible && !draw && !loading && !still && !reduce.matches) {
        loading=true;
        load().then(source=>{
          if (still || reduce.matches) return;
          align();
          draw=scene(canvas,source,banner);
          sync();
          if (!canvas.hidden) paint();
        }).catch(()=>{ canvas.hidden=true; }).finally(()=>{ loading=false; });
      }
      sync();
    }
    refresh.add(show);
    reduce.addEventListener('change',show);
    new IntersectionObserver(entries=>{
      visible=entries.at(-1).isIntersecting;
      show();
    }).observe(box);
    new ResizeObserver(()=>{
      align();
      sync();
      if (draw && !canvas.hidden && !active) paint();
    }).observe(canvas);
    new MutationObserver(sync).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
    document.addEventListener('visibilitychange',sync);
    sync();
  }
  return {load,scene,preview,setStill};
})();
