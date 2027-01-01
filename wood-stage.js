// Painted plates in a 1448 x 1086 camera gate. Tool paths, light and moving
// parts are in plate coordinates. No integration from the previous frame:
// a backwards seek, resize or reduced-motion start gives the same pose.
'use strict';
window.epvWood = (() => {
  const {sin,cos,min,max,PI,exp} = Math, tau=2*PI;
  const sat = x => min(1,max(0,x));
  const ease = x => (x=sat(x),x*x*(3-2*x));
  const lerp = (a,b,t) => a+(b-a)*t;
  const frac = x => x-Math.floor(x);
  const rand = i => frac(43758.5453*sin(i*13.787+1.6));
  const camera = u => u;
  const width=1448,height=1086;

  // Arrival, focus at entry/exit, magnification, duration of the incoming dissolve.
  const routes={
    joinery:[
      [0, 728,536,1, 698,566,1.27,1.35],
      [5, 668,589,1.13, 614,583,1.41,1.15],
      [9, 724,543,1, 720,545,1.24,1.05],
      [16, 721,626,1.01, 783,438,1.41,1.2],
      [22, 714,679,1.03, 742,512,1.65,1.45]
    ],
    finish:[
      [0, 682,518,1.16, 780,613,1.04,1.5],
      [8, 570,551,1.04, 933,593,1.12,1.1],
      [14, 595,543,1.22, 724,543,1.06,1.15],
      [21, 724,564,1.02, 697,403,1.28,1.45]
    ],
    turning:[
      [0, 700,550,1, 777,557,1.17,1.15],
      [8, 628,557,1.12, 786,520,1.04,1.3],
      [14, 724,543,1, 724,543,1.3,1.1],
      [21, 724,543,1, 724,543,1.49,1.25]
    ]
  };
  function scene(canvas,kind,art) {
    const route=routes[kind];
    const main=canvas.getContext('2d',{alpha:false});
    const buffer=document.createElement('canvas');
    // Keep both layers on the same raster backend during seeks and dissolves.
    const next=buffer.getContext('2d',{willReadFrequently:main.getContextAttributes?.().willReadFrequently});
    let c,W,H,t,u,im,scale,ax,ay;

    function path(d) {
      c.clip(new Path2D(d));
    }
    function shine(x,y,r,a,color='#ffcd6c') {
      if(a<=0) return;
      const g=c.createRadialGradient(x,y,0,x,y,r);
      g.addColorStop(0,color);g.addColorStop(.28,color+'70');g.addColorStop(1,color+'00');
      c.save();c.globalCompositeOperation='screen';c.globalAlpha=sat(a);
      c.fillStyle=g;c.fillRect(x-r,y-r,2*r,2*r);c.restore();
    }
    function sweep(x,y,tilt,r,a,span=2400) {
      c.save();c.translate(x,y);c.rotate(tilt);
      const g=c.createLinearGradient(-r,0,r,0);
      g.addColorStop(0,'#ffd79200');g.addColorStop(.4,'#ffd79287');
      g.addColorStop(.57,'#fff6d6');g.addColorStop(1,'#ffda9600');
      c.globalCompositeOperation='screen';c.globalAlpha=sat(a);
      c.fillStyle=g;c.fillRect(-r,-span/2,2*r,span);c.restore();
    }
    function tint(color,alpha,blend='multiply') {
      c.save();c.globalCompositeOperation=blend;c.globalAlpha=sat(alpha);
      c.fillStyle=color;c.fillRect(0,0,width,height);c.restore();
    }
    function draw(image=im) {
      c.drawImage(image,0,0,width,height);
    }
    // Backlit sawdust travels independently at different depths. Near particles
    // leave frame before respawning. Offset in the lens changes with parallax.
    function motes(n,power) {
      c.save();c.globalCompositeOperation='screen';c.fillStyle='#ffe3a2';
      for(let i=0;i<n;i++){
        const z=.3+.78*rand(i+951);
        const k=1/z;
        const x=rand(i+6)*1770-160+35*sin(t*.69+i)+(724-ax)*(k-1);
        const y=frac(rand(i+133)-t*.009*k)*1490-205+15*cos(.71*t+i)+(543-ay)*(k-1);
        const r=(.48+rand(i+1426)*.67)*k;
        const a=(.46+.36*sin(i*27.79+t*2.21))*power;
        c.globalAlpha=sat(a);
        c.beginPath();c.arc(x,y,r,0,tau);c.fill();
        if (r>2.1 && i%3===0) shine(x,y,r*5,a*.64);
      }
      c.restore();
    }
    function shoot(ctx,i,seconds) {
      const [start,x0,y0,z0,x1,y1,z1]=route[i];
      const end=route[i+1]?.[0]||28;
      t=seconds; c=ctx; im=art[i];
      u=sat((t-start)/(end-start));
      const f = camera(.54*u+.46*ease(u));
      scale=max(W/width,H/height)*lerp(z0,z1,f);
      const focus=(size,viewport,p)=>max(viewport/(2*scale),min(size-viewport/(2*scale),p));
      // Track the new tool, rather than leaving it outside a phone crop.
      let target=lerp(x0,x1,f);
      if(i===0 && kind==='turning') {
        const narrow=sat((1.35-W/H)*1.6);
        target=lerp(target,lerp(245,1260,ease(f*1.17)),narrow);
      } else if(i===0 && kind==='finish') {
        target+=sat(1.2-W/H)*355*f;
      }
      ax=focus(width,W,target);
      ay=focus(height,H,lerp(y0,y1,f));
      c.save();
      c.setTransform(scale,0,0,scale,W/2-scale*ax,H/2-scale*ay);
      c.imageSmoothingEnabled=true;
      if(!(i===0 && kind==='turning') && !(i===1 && kind==='finish')) draw();
      if (kind==='joinery') joinery(i);
      if (kind==='finish') finishing(i);
      if (kind==='turning') turning(i);
      c.restore();
    }

    // The front cheek moves diagonally along the pins. At full insertion the
    // traced seam disappears into the continuous illustration, including the end grain.
    const cheek = 'M222 253 L724 310 720 356 653 330 653 450 722 429 722 526 653 499 653 618 723 604 723 701 653 670 653 784 723 773 723 869 653 829 654 937 225 619Z';
    function fit() {
      const pushed=.82*ease((t-9.16)/2.6)+.18*ease((t-12.18)/.23);
      const dx=-62*(1-pushed),dy=-dx*.47;
      if(dx<-.02){
        c.save(); path(cheek);
        // Recesses behind the maple pins catch progressively less light.
        c.fillStyle='#402111';c.fillRect(210,210,540,760);
        c.globalAlpha=.31;draw();c.restore();
        c.save(); c.translate(dx,dy);path(cheek);draw();c.restore();
      }
      const dt=t-12.41;
      if(dt>0 && dt<.43) {
        c.save();c.translate(0,3.8*sin(dt*61)*exp(-dt*10));
        path('M996 1018 L1294 772 1422 702 1450 705 1450 866 1292 949 1065 1049Z');
        draw();c.restore();
      }
      c.save();path('M222 254 L723 310 1421 189 1420 590 723 965 225 620Z');
      sweep(390+u*685,570,.29,139,.15+.14*pushed);
      shine(720,333,95,.8*exp(-3.6*dt*dt));c.restore();
      motes(144,.85);
    }

    // The pull and the front travel on the drawer rails, closer to the lens
    // than the canopy. The front hides the changing view onto the interior.
    function drawer() {
      const lift=1-ease((u-.02)/.57);
      if(lift>0){
        const top=717-192*lift, factor=1-.145*lift;
        // Reveal bare bench below the lip. The two layers meet behind the
        // rail, so the original handle cannot show through as it moves.
        c.save();
        c.beginPath();c.rect(0,top+21,width,height);c.clip();
        c.globalAlpha=ease(lift*8);draw(art[5]);c.restore();
        c.save();
        c.translate(724,top);c.scale(factor,factor);c.translate(-724,-717);
        const shadow=c.createLinearGradient(0,998,0,1064);
        shadow.addColorStop(0,'#1c0c04db');shadow.addColorStop(1,'#1c0c0400');
        c.fillStyle=shadow;c.fillRect(107,998,1225,66);
        path('M95 738 L130 738 143 717 1300 716 1315 738 1350 738 1338 1009 106 1012Z');
        draw();shine(615,843,70,.55*ease(lift*5));c.restore();
      }
      shine(827,383,78,.65+.2*sin(t*4.1));
      sweep(400+330*u,286,.81,131,.115);
      motes(211,.96);
    }

    function joinery(i){
      if(i===0) {
        motes(224,1);
        sweep(399+140*u,413,-.91,164,.12);
        shine(765,372,53,.4+.38*cos(u*8.3));
        shine(609+u*90,626,27,.49*ease(u*4));
      } else if(i===1) {
        // Slide the sole along the board. The workpiece below the sole is stationary.
        const travel=58-121*ease(u);
        c.save();c.beginPath();c.rect(0,0,width,919);c.clip();
        c.translate(travel,0);draw();
        shine(390,239,134,.51+.21*sin(5*u));
        sweep(852+u*270,655,.18,47,.25,500);
        c.restore();
        motes(112,.83);
      } else if(i===2) fit();
      else if(i===3) drawer();
      else {
        // Warm light from the workshop; foliage casts moving slivers across the path.
        c.save();path('M482 381 Q742 319 1022 372 L1024 696 484 689Z');
        sweep(511+390*u,491,.17,147,.33);shine(767,533,340,.19+.18*u);
        c.restore();
        motes(239,1);
        shine(199+155*u,191,302,.2+.14*sin(5*u));
      }
    }

    // The pad pivots about the elbow. Its contact point follows the slope
    // of the board. The glossy layer underneath is progressively uncovered.
    const arm = 'M1151 -5 Q1070 60 1086 90 L1108 159 1071 219 Q1018 224 987 210 Q959 201 931 237 Q879 233 838 293 L760 347 Q739 371 732 406 L681 501 Q632 533 585 622 Q570 680 608 685 Q656 694 777 685 L891 683 Q942 679 953 610 Q1055 557 1095 541 Q1246 482 1255 353 L1324 246 Q1410 251 1455 86 L1455 -5Z';
    function oil(){
      const p=ease(u*.99+.05);
      const dx=424*p-201,dy=.355*dx-12*sin(p*tau);
      const edge=754+dx;
      draw(art[4]);
      c.save();
      path('M0 364 L1448 665 1448 1086 970 1086 207 649 194 623 146 609 141 516 41 510 35 553 0 532Z');
      // The reflection moves with the view, but the dry part stays matte.
      sweep(260+p*605,530,.035,84,.31);
      c.save();
      c.beginPath();c.moveTo(edge+130,421+dy);c.lineTo(width+10,416+dy);
      c.lineTo(width+10,1090);c.lineTo(edge-302,1090);
      c.bezierCurveTo(edge-250,854+dy,edge-193,768+dy,edge-92,672+dy);
      c.closePath();c.clip();
      draw(art[5]);
      c.restore();
      c.translate(dx+769,dy+675);c.scale(1,.24);
      const shadow=c.createRadialGradient(0,0,20,0,0,247);
      shadow.addColorStop(0,'#281100de');shadow.addColorStop(1,'#33110000');
      c.fillStyle=shadow;c.fillRect(-247,-247,494,494);
      c.restore();
      c.save();
      c.translate(edge,681+dy);
      c.rotate(.115-.208*p);
      c.scale(1.22,1.22);c.translate(-754,-681);
      path(arm);draw();c.restore();
      shine(589+dx,676+dy,67,.41);
      motes(99,.75);
    }
    function finishing(i){
      if(i===0){
        c.save();
        path('M727 221 L1177 221 1448 759 1448 941 730 940Z');
        sweep(1130-293*u,534,.04,135,.28);
        shine(1019-163*u,449,119,.2);
        c.restore();
        shine(739,53,68,.38+.31*sin(u*7));
        motes(216,.86);
      } else if(i===1) oil();
      else if(i===2){
        const delta=sin(PI*(u-.5));
        sweep(746+512*delta,607,.32,251,.28);
        // First hint of trees in the dark eye, seen upside down.
        c.save();
        c.beginPath();c.ellipse(720,524,213,105,-.025,0,tau);c.clip();
        c.globalAlpha=.57*ease((u-.23)/.45);
        c.translate(720,524);c.scale(.34,-.32);c.translate(-724,-540+67*delta);
        draw(art[3]);c.restore();
      } else {
        shine(726,407,173,.36+.18*sin(u*6));
        for(let j=0;j<55;j++){
          const d=frac(rand(949+j)+t*.125);
          c.save();
          c.translate(722+sin(j*913)*d*775,596+462*d*d);
          c.globalAlpha=.42*sin(PI*d)**2;
          c.lineWidth=.72+d*2.3;
          c.strokeStyle='#ffe999';c.beginPath();
          c.ellipse(0,0,8+48*d,1+d*6,0,0,PI);c.stroke();c.restore();
        }
        motes(178,1);
      }
    }

    // The tool silhouettes belong to the lit bench plate. A second plate
    // supplies the bare bench behind them during the seven changes of light.
    const tools=[
      'M382 747 L652 729 675 873 377 862Z',
      'M720 767 L1010 663 1038 685 1031 712 821 825 737 826Z',
      'M829 837 L988 738 1070 671 1112 694 1094 725 881 839Z',
      'M900 849 L1047 767 1145 690 1182 711 1162 741 969 855Z',
      'M993 864 L1110 787 1204 713 1245 737 1210 775 1030 875Z',
      'M1065 876 L1171 799 1307 712 1336 749 1310 786 1112 883Z',
      'M15 768 Q177 576 292 623 L393 826 215 877 10 817Z'
    ];
    function mornings() {
      const day=t*7/7.1;
      draw(art[4]);
      for(let k=0;k<tools.length;k++){
        c.save();c.globalAlpha=ease((day-k+.06)/.43);
        path(tools[(k+6)%7]);draw(art[0]);c.restore();
      }
      const phase=sat(day/7)*7;
      const cycle=sin(PI*phase)**2;
      tint('#354168',.24*cycle);
      c.save();c.globalAlpha=.21;
      c.translate(260*sin(phase*.84)-176,0);
      c.transform(1,0, .46+.17*cos(phase*.89),1,0,0);
      c.fillStyle='#351f19';
      for(let j=-3;j<9;j++)c.fillRect(182*j,0,13,1086);
      c.restore();
      sweep(464+420*ease(u),442,-.59,165,.13+.08*cycle);
      shine(429+u*440,770,94,.36);
      motes(229,.79);
    }

    function turning(i){
      if(i===0) mornings();
      else if(i===1) {
        // Rack focus past the visor to the lip before the spindle starts.
        sweep(90+134*u,344,-.19,46,.35,840);
        shine(610+u*214,204,146,.42);
        shine(900,112+u*580,54,.56);
        motes(187,1);
      } else if(i===2) {
        // Integrate a constant angular velocity followed by a smooth brake.
        // Spin the interior about the centre of the lip. The light reflected
        // from the shop window and the specular highlight stay in shop space.
        const q=sat((t-16.6)/2.55);
        const turns=min(2.6,max(0,t-14))+2.55*(q-q*q*q+.5*q**4);
        const angle=tau*.328*turns;
        c.save();c.translate(711,499);c.scale(1,1.012);
        c.beginPath();c.arc(0,0,416,0,tau);c.clip();
        c.rotate(angle);c.scale(1.006,1.006/1.012);c.translate(-711,-499);
        draw();c.restore();
        shine(446,158,91,.55+.18*cos(angle));
        shine(880,734,210,.23+.10*sin(angle));
        motes(110,.65);
      } else {
        // Raking light catches the annular ridges as we enter the centre.
        const r=507*(1-ease(u))+37;
        const g=c.createRadialGradient(724,543,0,724,543,r+149);
        g.addColorStop(0,'#ffa85600');g.addColorStop(max(.001,(r-75)/(r+149)),'#ffb45400');
        g.addColorStop(r/(r+149),'#ffe2974a');g.addColorStop(1,'#ffb45400');
        c.fillStyle=g;c.fillRect(0,0,width,height);
        sweep(266+u*746,485,.49,95,.14);
      }
    }

    return fraction=>{
      const seconds=(max(0,fraction)%1)*28;
      if(!canvas.clientWidth||!canvas.clientHeight)return;
      const ratio=min(2,devicePixelRatio||1,2560/max(canvas.clientWidth,canvas.clientHeight));
      W=Math.round(canvas.clientWidth*ratio); H=Math.round(canvas.clientHeight*ratio);
      if(canvas.width!==W||canvas.height!==H||buffer.width!==W||buffer.height!==H){
        canvas.width=buffer.width=W; canvas.height=buffer.height=H;
      }
      const i=route.findLastIndex(row=>seconds>=row[0]);
      const j=(i+1)%route.length;
      const end=route[j][0]||28;
      shoot(main,i,seconds);
      const fade=route[j][7], progress=(seconds-end+fade)/fade;
      if(progress<=0)return;
      // Reveal the next scene through the shaving, eye, workshop window or
      // bowl. The aperture is in world coordinates until it fills the lens.
      const portal=kind==='joinery' ? [null,[653,600],null,[811,384],[732,516]][i] :
                   kind==='finish' ? [null,null,[720,524],null][i] :
                   [null,null,[711,499],[724,543]][i];
      if(portal){
        const x=W/2+(portal[0]-ax)*scale,y=H/2+(portal[1]-ay)*scale;
        const radius=Math.hypot(max(x,W-x),max(y,H-y));
        const soft=radius*.29, outer=(radius+soft)*ease(progress);
        const mask=next.createRadialGradient(x,y,0,x,y,outer);
        mask.addColorStop(max(0,1-soft/outer),'#fff');
        mask.addColorStop(1,'#fff0');
        shoot(next,j,j?seconds:seconds-28);
        next.save();next.globalCompositeOperation='destination-in';
        next.fillStyle=mask;next.fillRect(0,0,W,H);next.restore();
      }else shoot(next,j,j?seconds:seconds-28);
      main.save();
      main.globalAlpha=portal?ease(progress*4):ease(progress);
      main.drawImage(buffer,0,0);main.restore();
    };
  }
  return {scene};
})();
