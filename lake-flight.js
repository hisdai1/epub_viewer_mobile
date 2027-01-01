// A lake in the reader's print. Source pixels describe the distant shore.
// The boat, its reflection and the travelling highlights share a world-space
// water plane. Every pose is a function of time, including after a seek.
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
    patch(382, 390, 207, 102, -81, 0, 15, 98);
    patch(473, 385, 124, 111, 301, 0, 25, 77);
    return layer;
  }

  // World coordinates in the boat's local frame. Raised ends, curved ribs,
  // four strakes, thwarts and both rails. Reflect the same hull below water.
  function boat(ctx, project, t, mirror) {
    const ink = '#242d28', rim = '#ecc078';
    const roll = .073*sin(8*t), pitch = .025*sin(6*t+.8);
    const heading = .46 + .085*sin(2*t);
    const x0 = -44 + 2.1*sin(2*t), z0 = 443 + 3.2*cos(3*t);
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
      const [x,y] = point(.98,-1,1), [a,b] = project(3,0,460);
      ctx.beginPath();
      ctx.moveTo(x,y);
      ctx.quadraticCurveTo(x+3,y+22,a,b);
      ctx.strokeStyle = '#504834';
      ctx.lineWidth = .38*scale;
      ctx.stroke();
    }
    ctx.restore();
  }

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
    // Drifting curls from the chimney, thin at the base and dispersing above the trees.
    for (let i=0; i<18; i++) {
      const f = (i/18 + 5*t/tau) % 1;
      const x = 222-13*f+sin(11*f+5*t)*6*f, y = 280-83*f;
      ctx.fillStyle = 'rgba(255,240,193,' + .24*(1-f) + ')';
      ctx.beginPath();
      ctx.ellipse(x,y,1.3+6*f,4+7*f,-.35,0,tau);
      ctx.fill();
    }
    ctx.restore();
  }

  // Glints drifting over the sun's path, small wavelets across the reflection.
  function surface(ctx, project, t) {
    const frac = x => x-Math.floor(x);
    for (let i=0; i<550; i++) {
      const gold = i%3===0, k = frac(i*.618034);
      const z = eye*focal/(10+175*k);
      const u = frac(i*.39277), x = (gold ? 81+(u-.5)*(76+95*k) : u*1050-286)*z/focal;
      const wave = sin(11*t+i*.29+z*.06);
      const [a,b,d] = project(x+1.25*wave,.28*wave,z);
      if (a<335 && b<401) continue;
      ctx.fillStyle = gold ? '#fff3bf' : i%2 ? '#fcf5cc' : '#0e3634';
      ctx.globalAlpha = (gold ? .59 : .24) * (.5+.5*sin((9+i%5)*t+i))**2;
      const length = (.7+frac(i*.841)*4)*Math.sqrt(d)*(1+.5*wave);
      ctx.fillRect(a-length,b,2*length,.24+.24*Math.sqrt(d));
    }
    ctx.globalAlpha = 1;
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
      const y = banner ? (h-height*zoom)/2 : Math.min(0,h/2-zoom*focus);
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
      // Vary phase and wavelength with the distance to the eye. Refract only
      // the water, leaving the print's rocky edge and pine needles sharp.
      for (let i=373; i<550; i+=2) {
        const k = (i-horizon)/182;
        const dx = k*(2.6*sin(i*1.13+11*t)+1.65*cos(i*.42-8*t));
        const dy = k*.64*sin(.9*i-9*t);
        ctx.drawImage(image,0,i+dy,width,2,dx,i,width,2.07);
      }
      boat(ctx,project,t,true);
      surface(ctx,project,t);
      ctx.restore();
      boat(ctx,project,t,false);
      sky(ctx,t);
    };
  }

  // Only an on-screen, unobstructed banner may animate. One preference for
  // all three placements, independent from the full-length player.
  let paused = false;
  try { paused = localStorage.getItem('epv.stillLake')==='1'; } catch (_) {}
  const refresh = new Set();
  let enabled = false;
  function enablePreviews(on) {
    enabled = on;
    for (const update of refresh) update();
  }
  function preview(box, reduce) {
    const launch=box.querySelector('.lake-launch');
    const canvas=document.createElement('canvas'), button=document.createElement('button');
    canvas.className='lake-preview';
    canvas.setAttribute('aria-hidden','true');
    canvas.hidden=true;
    button.type='button';
    button.className='lake-toggle';
    button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor"/></svg>';
    const hit=document.createElement('span');
    hit.className='lake-hit';
    hit.setAttribute('aria-hidden','true');
    hit.onclick=()=>launch.click();
    box.append(canvas,hit,button);
    let active=false, frame, last, seconds=0, visible=false, loading=false, draw;
    const banner={anchor:0};
    function tick(now) {
      if (!active) return;
      if (last==null || now-last>=64) {
        if (last!=null) seconds+=Math.min(150,now-last)/1000;
        last=now;
        banner.anchor=box.id==='inappWelcome'?.5:
          box.matches('.resume') && matchMedia('(max-width:700px)').matches?.28:0;
        draw(seconds/42);
      }
      frame=requestAnimationFrame(tick);
    }
    function sync() {
      const stop=!enabled || paused || reduce.matches;
      hit.hidden=!enabled;
      button.hidden=!enabled || reduce.matches || !draw;
      button.title=stop ? T('הנפש את האיור') : T('השהה את תנועת האיור');
      button.setAttribute('aria-label',button.title);
      button.querySelector('path').setAttribute('d',stop?'M5 3L21 12L5 21Z':'M5 3H10V21H5ZM14 3H19V21H14Z');
      canvas.hidden=button.hidden;
      const on=!stop && !!draw && visible && !document.hidden && !document.querySelector('dialog[open]');
      if (on===active) return;
      active=on;
      cancelAnimationFrame(frame);
      last=null;
      if (on) frame=requestAnimationFrame(tick);
    }
    button.onclick=()=>{
      paused=!paused;
      try { localStorage.setItem('epv.stillLake',paused?'1':'0'); } catch (_) {}
      for (const update of refresh) update();
    };
    function show() {
      if (enabled && visible && !draw && !loading && !reduce.matches) {
        loading=true;
        load().then(source=>{
          if (!enabled) return;
          draw=scene(canvas,source,banner);
          sync();
          if (!canvas.hidden) draw(seconds/42);
        }).catch(()=>{ button.hidden=canvas.hidden=true; }).finally(()=>{ loading=false; });
      }
      sync();
    }
    refresh.add(show);
    reduce.addEventListener('change',show);
    new IntersectionObserver(entries=>{
      visible=entries.at(-1).isIntersecting;
      show();
    }).observe(launch);
    new ResizeObserver(()=>{
      if (draw && !canvas.hidden && !active) draw(seconds/42);
    }).observe(canvas);
    new MutationObserver(sync).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
    document.addEventListener('visibilitychange',sync);
    sync();
  }
  return {load,scene,preview,enablePreviews};
})();
