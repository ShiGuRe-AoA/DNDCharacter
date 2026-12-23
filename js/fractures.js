'use strict';

// Render the actual sheet through a tiled displacement map. No copies of
// form elements, text, portraits or user data are needed for the fragments.
function createSheetFractures(sheet){
  const paper=sheet.querySelector('.content');
  const saves=sheet.querySelector('.death-controls');
  const toggle=sheet.querySelector('#fracture-toggle');
  const ns='http://www.w3.org/2000/svg';
  const svg=document.createElementNS(ns,'svg');
  svg.setAttribute('width','0');svg.setAttribute('height','0');
  svg.style.position='absolute';
  svg.setAttribute('aria-hidden','true');
  svg.innerHTML='<defs><filter id="sheet-break" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%">'+
    '<feImage x="0" y="0" preserveAspectRatio="none"/><feTile result="offsets"/>'+
    '<feDisplacementMap in="SourceGraphic" in2="offsets" xChannelSelector="R" yChannelSelector="G" result="pieces"/>'+
    '<feImage x="0" y="0" preserveAspectRatio="none"/><feTile result="edges"/>'+
    '<feComposite in="pieces" in2="offsets" operator="in" result="ink"/>'+
    '<feComposite in="edges" in2="ink" operator="atop" result="fragments"/>'+
    '<feFlood flood-color="white" result="controls"/>'+
    '<feComposite in="SourceGraphic" in2="controls" operator="in" result="intact"/>'+
    '<feMerge><feMergeNode in="fragments"/><feMergeNode in="intact"/></feMerge>'+
    '</filter></defs>';
  sheet.append(svg);
  const images=svg.querySelectorAll('feImage'),safe=svg.querySelector('feFlood');
  let level=0,clear=false,frame=0,pattern='';

  function makeTile(stage,w,h,gutter){
    let seed=73;
    const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    const wave=()=>random()*2-1;
    const canvas=()=>{
      const el=document.createElement('canvas');el.width=w+2*gutter;el.height=h;
      const ctx=el.getContext('2d');
      ctx.translate(gutter,0);
      return ctx;
    };
    const art=canvas(),map=canvas();
    const broken=stage===3;
    const size=broken?94:110;
    // Leave space for the tips of rotated pieces beyond their centre shift.
    const spread=Math.min(72,gutter);
    const distance=(broken?176:102)+spread;
    if(stage===1){
      map.fillStyle='#808000';map.fillRect(0,0,w,h);
      // Tapering hairline fractures that radiate out from two points in the paper.
      function crack(x,y,angle,length,weight){
        const steps=Math.ceil(length/13);
        const line=new Path2D();
        line.moveTo(x,y);
        for(let i=0;i<steps;i++){
          const dir=angle+wave()*.48;
          x+=Math.cos(dir)*length/steps;
          y+=Math.sin(dir)*length/steps;
          line.lineTo(x,y);
          if(weight>1&&i===Math.floor(steps*.4))crack(x,y,dir+(random()>.5 ? .73 : -.73),length*.4,.78);
        }
        art.lineWidth=weight;
        art.strokeStyle='#582b22cd';art.stroke(line);
        art.save();art.translate(-1,1);art.lineWidth=.85;art.strokeStyle='#fff7cc';art.stroke(line);art.restore();
      }
      for(const [x,y] of [[.14*w,.26*h],[.88*w,.73*h]]){
        for(let i=0;i<11;i++)crack(x,y,i*.57+wave()*.13,50+random()*Math.min(w*.33,144),.8+random()*1.8);
      }
      return {art,map,distance:0};
    }
    // The transparent area between pieces reveals the page itself.
    const sites=[];
    // A loose field of larger pieces, with smaller shards at impact points.
    for(let y=size*.5;y<h;y+=size)for(let x=0;x<w+size;x+=size){
      sites.push([x+wave()*size*.46,y+wave()*size*.46]);
    }
    for(const [u,v] of [[.16,.22],[.83,.61],[.43,.9]]){
      const x=u*w,y=v*h;
      for(let i=0;i<(broken?26:15);i++){
        const angle=random()*Math.PI*2,r=6+random()**1.6*size*1.3;
        sites.push([x+Math.cos(angle)*r,y+Math.sin(angle)*r*.79]);
      }
    }

    // Clip a cell at the perpendicular bisectors of its neighbours. Wrap
    // vertically so the paper can grow as the player adds more entries.
    function cell(x,y){
      const limit=2*size;
      let poly=[[-limit,-limit],[limit,-limit],[limit,limit],[-limit,limit]];
      for(const [a,b] of sites){
        const dx=a-x,dy=b-y-Math.round((b-y)/h)*h;
        const mid=(dx*dx+dy*dy)/2;
        if(!mid||mid>limit*limit*2)continue;
        const next=[];
        let p=poly.at(-1),s=p[0]*dx+p[1]*dy-mid;
        for(const q of poly){
          const t=q[0]*dx+q[1]*dy-mid;
          if((s<=0)!==(t<=0))next.push([p[0]+(q[0]-p[0])*s/(s-t),p[1]+(q[1]-p[1])*s/(s-t)]);
          if(t<=0)next.push(q);
          p=q;s=t;
        }
        poly=next;
      }
      return poly;
    }

    function shard(poly,cx,cy){
      const radius=Math.max(...poly.map(([x,y])=>Math.hypot(x,y)));
      const angle=wave()*(broken ? .47 : .16);
      const squeeze=broken ? .64+random()*.28 : .88+random()*.10;
      const edge=Math.max(0,Math.min(1,1-Math.min(cx,w-cx)/130));
      const outward=(cx<w/2?-1:1)*edge*edge*spread;
      const dx=wave()*(broken?16:5)+outward*(broken ? .66 : .48),dy=wave()*(broken?17:6);
      const a=Math.cos(angle),b=Math.sin(angle);
      const vertices=poly.map(([x,y])=>[(x*a-y*b)*squeeze,(x*b+y*a)*squeeze]);
      const path=new Path2D();
      const [firstX,firstY]=vertices.at(-1);
      path.moveTo(firstX,firstY);
      for(let i=0;i<vertices.length;i++){
        const [x,y]=vertices[i],[u,v]=vertices.at(i-1);
        const n=Math.floor(Math.hypot(x-u,y-v)/10);
        for(let k=1;k<n;k++)path.lineTo(u+(x-u)*k/n+wave()*1.25,v+(y-v)*k/n+wave()*1.25);
        path.lineTo(x,y);
      }
      path.closePath();
      // Red and green encode the inverse transform from each displaced
      // shard to the original ink on the sheet, in CSS pixels.
      function channel(red,m,n,offset){
        const scale=distance/(m*m+n*n);
        const start=-.5-offset/distance,end=start+1;
        const gradient=map.createLinearGradient(start*m*scale,start*n*scale,end*m*scale,end*n*scale);
        gradient.addColorStop(0,'black');gradient.addColorStop(1,red?'#f00':'#0f0');
        map.fillStyle=gradient;map.fill(path);
      }
      const dark=broken?random()*.48:random()*.32;
      const inset=broken?2:1.2;
      for(const shift of [-h,0,h]){
        const x=cx+dx,y=cy+dy+shift;
        if(y+radius<0||y-radius>h)continue;
        map.save();map.translate(x,y);
        map.fillStyle='black';map.fill(path);
        map.globalCompositeOperation='lighter';
        channel(true,a/squeeze-1,b/squeeze,-dx);
        channel(false,-b/squeeze,a/squeeze-1,-dy);
        map.restore();

        art.save();art.translate(x,y);
        art.lineJoin='round';
        art.lineWidth=broken?5:2;art.strokeStyle='#140e10';art.stroke(path);
        art.save();art.translate(0,inset*1.6);art.strokeStyle='#653a29';art.lineWidth=inset;art.stroke(path);art.restore();
        art.save();art.clip(path);
        art.clearRect(-radius,-radius,2*radius,2*radius);
        const shade=art.createLinearGradient(-radius*.6,-radius,radius*.6,radius);
        shade.addColorStop(0,'rgba(255,237,185,.13)');
        shade.addColorStop(1,'rgba(57,19,12,'+dark+')');
        art.fillStyle=shade;art.fill(path);
        art.lineWidth=inset*3;art.strokeStyle='#65301f99';art.stroke(path);
        art.translate(inset,inset);art.lineWidth=inset;art.strokeStyle='#fff2c5ed';art.stroke(path);
        art.restore();art.restore();
      }
    }
    for(const [x,y] of sites){
      const polygon=cell(x,y);
      // Split some larger cells along a long diagonal for sharp splinters.
      if(polygon.length>=5&&random()<(broken ? .72 : .44)){
        const cut=Math.floor(polygon.length/2);
        shard(polygon.slice(0,cut+1),x,y);
        shard([polygon[0],...polygon.slice(cut)],x,y);
      }else shard(polygon,x,y);
    }
    return {art,map,distance};
  }

  function draw(){
    frame=0;
    if(!level||clear||!paper.offsetWidth)return;
    const w=paper.offsetWidth;
    const room=(document.documentElement.clientWidth-w)/2;
    const gutter=level===1?0:Math.max(0,Math.min(112,Math.floor(room)-6));
    const h=w<650?760:984;
    const key=[level,w,gutter].join('-');
    if(pattern!==key){
      const {art,map,distance}=makeTile(level,w,h,gutter);
      const filter=svg.querySelector('filter');
      filter.setAttribute('x',-gutter/w);
      filter.setAttribute('width',1+2*gutter/w);
      filter.setAttribute('y',level===1?'0':'-5%');
      filter.setAttribute('height',level===1?'100%':'110%');
      [map,art].forEach((ctx,i)=>{
        images[i].setAttribute('x',-gutter);
        images[i].setAttribute('width',ctx.canvas.width);images[i].setAttribute('height',h);
        images[i].setAttribute('href',ctx.canvas.toDataURL());
      });
      svg.querySelector('feDisplacementMap').setAttribute('scale',distance);
      pattern=key;
    }
    sheet.classList.add('fractured');
    const box=saves.getBoundingClientRect(),origin=paper.getBoundingClientRect();
    for(const [attr,value] of Object.entries({x:box.left-origin.left,y:box.top-origin.top,width:box.width,height:box.height})){
      safe.setAttribute(attr,Math.round(value));
    }
  }
  function refresh(){
    if(frame){cancelAnimationFrame(frame);frame=0}
    toggle.hidden=level<2;
    toggle.setAttribute('aria-pressed',String(clear));
    toggle.textContent=clear?'恢复碎裂':'查看原卡';
    if(level&&!clear)frame=requestAnimationFrame(draw);
    else sheet.classList.remove('fractured');
  }
  toggle.addEventListener('click',()=>{clear=!clear;refresh()});
  function scheduleDraw(){
    if(level&&!clear&&!frame)frame=requestAnimationFrame(draw);
  }
  if(typeof ResizeObserver==='function'){
    const layout=new ResizeObserver(scheduleDraw);
    for(const el of [document.body,paper,saves,sheet.querySelector('#core'),sheet.querySelector('.grid.combat')])layout.observe(el);
  }else window.addEventListener('resize',scheduleDraw);
  return n=>{
    if(n===level)return;
    level=n;clear=false;
    refresh();
  };
}
