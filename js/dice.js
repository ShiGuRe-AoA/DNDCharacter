'use strict';

(()=>{
  if(document.documentElement.classList.contains('view-only'))return;
  const $=id=>document.getElementById(id);
  const sheet=document.querySelector('.sheet');
  let physics;
  async function engine(){
    if(physics)return physics;
    const embedded=$('dice-engine');
    if(!embedded)return physics=await import(new URL('js/cannon-es.js',document.baseURI).href);
    const url=URL.createObjectURL(new Blob([embedded.textContent],{type:'text/javascript'}));
    try{return physics=await import(url)}finally{URL.revokeObjectURL(url)}
  }

  const rand=(low,high)=>low+(high-low)*Math.random();
  function simulation(C,dice,width,height){
    const world=new C.World({gravity:new C.Vec3(0,0,-42),allowSleep:true});
    world.solver.iterations=12;
    world.defaultContactMaterial.friction=.38;
    world.defaultContactMaterial.restitution=.38;
    const Z=new C.Vec3(0,0,1);
    const plane=(x,y,normal)=>{
      const wall=new C.Body({mass:0,shape:new C.Plane(),position:new C.Vec3(x,y,0)});
      wall.quaternion.setFromVectors(Z,new C.Vec3(...normal));
      world.addBody(wall);
    };
    plane(0,0,[0,0,1]);
    const cols=Math.min(dice.length,Math.ceil(Math.sqrt(dice.length*width/height)));
    const rows=Math.ceil(dice.length/cols);
    const scale=Math.min(57,width/(Math.max(3,cols)*2.35+1),height/(Math.max(2,rows)*2.35+1));
    const w=width/scale/2-.28,h=height/scale/2-.28;
    for(const sign of [-1,1]){
      plane(sign*w,0,[-sign,0,0]);
      plane(0,sign*h,[0,-sign,0]);
    }
    const bodies=dice.map(({sides,part},index)=>{
      const mesh=DiceModel.solid(sides);
      const vertices=mesh.points.map(v=>new C.Vec3(...v));
      const shape=new C.ConvexPolyhedron({vertices,faces:mesh.faces.map(f=>f.indices.slice())});
      const body=new C.Body({mass:1,shape,linearDamping:.26,angularDamping:.28,
        sleepSpeedLimit:.21,sleepTimeLimit:.23});
      const x=(index%cols-(cols-1)/2)*2.14;
      const y=(Math.floor(index/cols)-(rows-1)/2)*2.18;
      const direction=index%2===0?1:-1;
      body.position.set(x,y,rand(2.6,4.5));
      body.velocity.set(-x*.9+direction*rand(6,12),-y*.85+rand(-9,9),rand(1,5));
      body.angularVelocity.set(rand(-21,21),rand(-20,20),rand(-24,24));
      const u=Math.random(),a=rand(0,2*Math.PI),b=rand(0,2*Math.PI);
      body.quaternion.set(Math.sqrt(1-u)*Math.sin(a),Math.sqrt(1-u)*Math.cos(a),Math.sqrt(u)*Math.sin(b),Math.sqrt(u)*Math.cos(b));
      world.addBody(body);
      return {mesh,body,vertices,part,index,faces:mesh.faces.map(f=>({...f,axis:new C.Vec3(...f.normal)}))};
    });
    const top=die=>DiceModel.upward(die.mesh,die.body.quaternion.conjugate().vmult(Z).toArray());
    return {world,scale,bodies,top};
  }

  function paint(ctx,sim,width,height,mainSize,done){
    ctx.clearRect(0,0,width,height);
    ctx.lineJoin='round';ctx.textAlign='center';ctx.textBaseline='middle';
    const sorted=sim.bodies.slice().sort((a,b)=>a.body.position.z-b.body.position.z);
    for(const die of sorted){
      const {body,vertices,faces,mesh,part,index}=die;
      const {x,y,z}=body.position,q=body.quaternion,r=sim.scale*(1+z*.027);
      const cx=width/2+x*sim.scale,cy=height/2-y*sim.scale;
      const points=vertices.map(v=>q.vmult(v));
      const top=sim.top(die);
      const accent=index>=mainSize;
      const color=accent?34:157;
      ctx.save();
      ctx.translate(cx,cy);
      const shadow=ctx.createRadialGradient(r*.05,r*.14,r*.34,r*.06,r*.16,r*1.12);
      shadow.addColorStop(0,'rgba(4,17,12,'+Math.max(.08,.62/(z+.45))+')');
      shadow.addColorStop(1,'rgba(7,24,18,0)');
      ctx.fillStyle=shadow;ctx.fillRect(-r*1.2,-r*1.15,r*2.5,r*2.5);
      ctx.scale(r,-r);
      for(const face of faces){
        const normal=q.vmult(face.axis);
        if(normal.z<=.001)continue;
        const corners=face.indices.map(i=>points[i]);
        const center=corners.reduce((a,v)=>({x:a.x+v.x/corners.length,y:a.y+v.y/corners.length}),{x:0,y:0});
        const light=Math.max(0,.76*normal.z-.41*normal.x+.5*normal.y);
        const depth=(accent?24:10)+light*(accent?32:24);
        const grad=ctx.createLinearGradient(-.55,.9,.65,-.8);
        grad.addColorStop(0,'hsl('+color+' 50% '+(depth+12)+'%)');
        grad.addColorStop(.52,'hsl('+color+' 57% '+depth+'%)');
        grad.addColorStop(1,'hsl('+color+' 61% '+(depth*.56)+'%)');
        ctx.beginPath();
        corners.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));
        ctx.closePath();
        ctx.fillStyle=grad;ctx.fill();
        ctx.lineWidth=.041;ctx.strokeStyle=accent?'#503313':'#122e24';ctx.stroke();
        ctx.strokeStyle=accent?'#ffe2a7':'#dfc888';ctx.lineWidth=.018;ctx.stroke();
        if(normal.z<.13)continue;
        const axis=corners[1].vsub(corners[0]);axis.normalize();
        const up=normal.cross(axis);
        const label=(value,p,size)=>{
          ctx.save();
          ctx.transform(axis.x,axis.y,-up.x,-up.y,p.x,p.y);
          ctx.scale(size/100,size/100);
          ctx.font='bold 100px Georgia,serif';
          ctx.lineWidth=5;ctx.strokeStyle=accent?'#ffeabb88':'#0b201d99';
          ctx.fillStyle=accent?'#281a0a':'#fff0c9';
          ctx.strokeText(value,0,5);ctx.fillText(value,0,5);
          if(value===6||value===9)ctx.fillRect(-17,46,34,4);
          ctx.restore();
        };
        if(mesh.d===4){
          corners.forEach((v,i)=>label(face.indices[i]+1,{x:v.x*.52+center.x*.48,y:v.y*.52+center.y*.48},.38));
        }else{
          const value=part==='tens'?String(face.value%10)+'0':part==='ones'?face.value%10:face.value;
          label(value,center,({6:.73,8:.51,10:.44,12:.48,20:.36})[mesh.d]);
        }
      }
      ctx.restore();
      if(done){
        const size=Math.min(18,Math.max(13,r*.38));
        const label=part==='tens'?String(top.value%10)+'0':part==='ones'?top.value%10:top.value;
        ctx.fillStyle=accent?'#78430f':'#0d3427';ctx.strokeStyle='#f3d999';ctx.lineWidth=1.5;
        const px=Math.max(size,Math.min(width-size,cx)),py=Math.min(height-size*.8,cy+r*.82);
        ctx.beginPath();ctx.roundRect(px-size,py-size*.74,size*2,size*1.48,8);ctx.fill();ctx.stroke();
        ctx.font='bold '+size+'px system-ui';ctx.fillStyle='#fff5d2';ctx.fillText(label,px,py);
      }
    }
  }

  function throwDice(C,canvas,plan){
    const ctx=canvas.getContext('2d'),width=canvas.clientWidth,height=canvas.clientHeight;
    const ratio=Math.min(devicePixelRatio||1,2);
    canvas.width=width*ratio;canvas.height=height*ratio;ctx.scale(ratio,ratio);
    const sim=simulation(C,plan.dice,width,height);
    const step=1/90,reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
    let elapsed=0,last=performance.now(),remaining=0;
    return new Promise((resolve,reject)=>{
      function frame(now){
        try{
          const skip=reduce||fastForward;
          remaining+=skip?5:Math.min(.09,(now-last)/1000)*1.45;
          last=now;
          let done=false;
          while(remaining>=step){
            sim.world.step(step);remaining-=step;elapsed+=step;
            if(elapsed>2.3)for(const {body} of sim.bodies)body.angularDamping=.94;
            done=elapsed>4.4||sim.bodies.every(d=>d.body.sleepState===C.Body.SLEEPING);
            if(done)break;
          }
          paint(ctx,sim,width,height,plan.mainSize,done);
          if(done)resolve(sim.bodies.map(d=>sim.top(d).value));
          else requestAnimationFrame(frame);
        }catch(error){reject(error)}
      }
      requestAnimationFrame(frame);
    });
  }

  const lines={
    4:'M20 3 38 35H2ZM20 3V23L2 35M20 23 38 35',
    6:'M20 2 37 11V29L20 38 3 29V11ZM3 11 20 20 37 11M20 20V38',
    8:'M20 2 38 21 20 38 2 21ZM2 21H38M20 2 12 21 20 38 28 21Z',
    10:'M20 2 38 18 32 28 20 38 8 28 2 18ZM2 18 11 16 20 25 29 16 38 18M11 16 20 2 29 16M20 25V38',
    12:'M20 2 35 10 38 26 28 37 12 37 2 26 5 10ZM20 9 31 17 27 29H13L9 17ZM5 10 9 17M20 2V9M35 10 31 17M27 29 28 37M12 37 13 29M2 26 13 29M38 26 27 29',
    20:'M20 2 37 11V29L20 38 3 29V11ZM3 11 20 9 37 11 30 26 20 38 10 26 3 11M3 29 10 26 20 9 30 26H10M30 26 37 29M20 2V9'
  };
  const icon=d=>'<svg aria-hidden="true" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round"><path d="'+lines[d===100?10:d]+'"/></svg>';
  const modes={advantage:'优势',normal:'常规',disadvantage:'劣势'};
  const modesHTML=()=>'<div class="dice-choice" aria-label="掷骰方式">'+Object.entries(modes).map(([id,label])=>
    '<button type="button" data-mode="'+id+'" aria-pressed="'+(id==='normal')+'">'+label+'</button>').join('')+'</div>';
  const ui=document.createElement('div');
  ui.id='dice-ui';
  ui.innerHTML='<aside id="dice-tools" aria-label="快捷掷骰">'+
    '<div id="dice-quick" hidden><header>快捷掷骰 <label>数量 <input type="number" min="1" max="10" value="1" inputmode="numeric" id="quick-count"></label></header>'+
    modesHTML()+'<div class="dice-set">'+DiceModel.sides.map(d=>'<button type="button" data-die="'+d+'">'+icon(d)+'d'+d+'</button>').join('')+'</div>'+
    '<small>优势、劣势仅用于单颗 d20</small><button type="button" id="dice-custom">自定义 d20 检定</button></div>'+
    '<button type="button" id="dice-toggle" aria-expanded="false" aria-controls="dice-quick" aria-label="快捷掷骰">'+icon(20)+'<span>掷骰</span></button></aside>'+
    '<dialog id="dice-dialog" aria-labelledby="dice-title"><form id="dice-form">'+
    '<header><div><small>四叶草 · 检定</small><h2 id="dice-title"></h2></div><button type="button" id="dice-close" aria-label="关闭">×</button></header>'+
    '<div id="dice-kind" class="dice-choice"><button type="button" data-kind="ability">属性检定</button><button type="button" data-kind="save">豁免检定</button></div>'+
    modesHTML()+'<section id="dice-preview"><div id="dice-sketch"></div><span id="dice-base"></span></section>'+
    '<label for="dice-extra">额外公式 <small>可选</small></label><input id="dice-extra" autocomplete="off" spellcheck="false" placeholder="例如 1+1d4 或 @pb" maxlength="256">'+
    '<p id="dice-note" aria-live="polite"></p><button type="submit" id="dice-confirm">'+icon(20)+'确认掷骰</button></form></dialog>'+
    '<section id="dice-stage" hidden><canvas aria-hidden="true"></canvas><div id="dice-result" role="status" aria-live="polite"></div></section>';
  document.body.append(ui);
  const dialog=$('dice-dialog'),quick=$('dice-quick'),toggle=$('dice-toggle'),stage=$('dice-stage'),result=$('dice-result');
  for(const type of ['input','change'])ui.addEventListener(type,event=>event.stopPropagation());
  let fastForward=false,busy=false,context,kind,mode,quickMode='normal',lastFocus;
  const sign=n=>n>=0?'+'+n:String(n);
  const pressed=(panel,attr,value)=>panel.querySelectorAll('[data-'+attr+']').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset[attr]===value)));
  function showQuick(open){
    quick.hidden=!open;toggle.setAttribute('aria-expanded',String(open));
    if(open)engine().catch(()=>{});
  }
  toggle.onclick=()=>showQuick(quick.hidden);
  document.addEventListener('pointerdown',e=>{if(!ui.contains(e.target))showQuick(false)});
  function quickCount(){
    return Math.min(10,Math.max(1,Math.floor($('quick-count').valueAsNumber||1)));
  }
  $('quick-count').onchange=()=>{$('quick-count').value=quickCount()};
  $('quick-count').oninput=()=>{
    if(quickCount()>1)quickMode='normal';
    pressed(quick,'mode',quickMode);
    for(const b of quick.querySelectorAll('[data-mode]'))b.disabled=quickCount()>1&&b.dataset.mode!=='normal';
  };
  quick.onclick=event=>{
    const b=event.target.closest('button');
    if(!b)return;
    if(b.dataset.mode){quickMode=b.dataset.mode;pressed(quick,'mode',quickMode)}
    if(b.dataset.die){
      const die=Number(b.dataset.die),count=quickCount();
      showQuick(false);lastFocus=toggle;
      roll(DiceModel.plan({die,count,mode:quickMode}),count+'d'+die);
    }
  };
  $('dice-custom').onclick=()=>openCheck({type:'custom',label:'自定义'});
  function checkValues(){
    if(context.type==='custom')return {base:0,title:'自定义检定'};
    const ability=context.ability,mod=abilityMod(ability);
    const title=context.label+(kind==='save'?'豁免检定':'检定');
    if(kind==='ability')return {base:mod??0,missing:mod===null,title};
    const row=document.querySelector('[data-key="'+(kind==='save'?'save-'+ability:context.key)+'"]');
    const raw=row.querySelector('.derived').value.trim();
    const rank=Number(row.querySelector('.prof').dataset.rank);
    const base=sheetNumber(raw);
    if(raw&&base===null)throw Error('请先检查角色卡上的检定加值');
    const jack=kind==='skill'&&!rank&&modifierEnabled('jack-of-all-trades');
    const fallback=(mod??0)+(jack?Math.floor((keywordValues().pb??0)/2):rank*(keywordValues().pb??0))+
      modifierNumeric(kind==='save'?'saveBonus':'skillBonus');
    return {title,base:base??fallback,missing:base===null&&mod===null};
  }
  function preview(){
    pressed(dialog,'kind',kind);pressed(dialog,'mode',mode);
    const note=$('dice-note'),submit=$('dice-confirm');
    try{
      const {base,title,missing}=checkValues();
      $('dice-title').textContent=title;
      const plan=DiceModel.plan({mode,base,extra:$('dice-extra').value,values:keywordValues()});
      const groups=new Map();
      for(const d of plan.dice)groups.set(d.sides,1+(groups.get(d.sides)||0));
      $('dice-sketch').innerHTML=[...groups].map(([d,n])=>'<span>'+icon(d)+n+'d'+d+'</span>').join('<b>+</b>');
      $('dice-base').textContent='检定加值 '+sign(base)+(plan.fixed?'　额外 '+sign(plan.fixed):'');
      note.textContent=[missing?'属性未填写，调整值按 0 计算':'',mode==='normal'?'':mode==='advantage'?'两颗 d20 取较高值':'两颗 d20 取较低值',
        plan.mainSize<plan.dice.length?'额外骰单独结算':''].filter(Boolean).join(' · ')||'支持四则运算、属性关键词与额外骰子';
      note.classList.remove('dice-error');submit.disabled=false;
      return {plan,title};
    }catch(error){
      note.textContent=error.message;note.classList.add('dice-error');
      $('dice-sketch').textContent='—';$('dice-base').textContent='';submit.disabled=true;
    }
  }
  function openCheck(data){
    if(busy)return;
    lastFocus=document.activeElement;
    context=data;kind=data.type;mode='normal';
    showQuick(false);
    $('dice-title').textContent=data.label+'检定';
    $('dice-extra').value='';
    $('dice-kind').hidden=data.type!=='ability';
    preview();dialog.showModal();engine().catch(()=>{});
  }
  function trigger(el,data){
    el.classList.add('check-trigger');el.setAttribute('role','button');el.tabIndex=0;
    el.setAttribute('aria-haspopup','dialog');el.title='掷骰 · '+data.label;
    el.onclick=()=>openCheck(data);
    el.onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();openCheck(data)}};
  }
  for(const row of sheet.querySelectorAll('[data-ability-row]')){
    const label=row.querySelector('span');
    trigger(label,{type:row.dataset.key.startsWith('save-')?'save':'skill',key:row.dataset.key,
      ability:row.dataset.abilityRow,label:label.textContent.split(' ')[0]});
  }
  for(const article of sheet.querySelectorAll('.ability')){
    const h=article.querySelector('h3');
    trigger(h,{type:'ability',ability:article.querySelector('.score').dataset.ability,label:h.textContent.split(' ')[0]});
  }
  $('dice-close').onclick=()=>dialog.close();
  dialog.onclick=event=>{
    if(event.target===dialog){dialog.close();return}
    const b=event.target.closest('button');
    if(b?.dataset.kind){kind=b.dataset.kind;preview()}
    if(b?.dataset.mode){mode=b.dataset.mode;preview()}
  };
  $('dice-extra').oninput=preview;
  $('dice-form').onsubmit=event=>{
    event.preventDefault();
    const job=preview();if(!job)return;
    dialog.close();roll(job.plan,job.title);
  };
  function place(){
    const rect=sheet.getBoundingClientRect();
    const top=Math.max(0,rect.top,document.querySelector('.chapter-tools').getBoundingClientRect().bottom);
    stage.style.left=Math.max(0,rect.left)+'px';
    stage.style.width=Math.min(innerWidth,rect.width)+'px';
    stage.style.top=Math.min(top,innerHeight*.32)+'px';
    stage.style.bottom=Math.max(0,innerHeight-rect.bottom)+'px';
  }
  function closeRoll(){
    if(busy){fastForward=true;return}
    stage.hidden=true;ui.classList.remove('rolling');
    if(lastFocus?.isConnected)lastFocus.focus({preventScroll:true});
  }
  document.addEventListener('keydown',event=>{
    if(event.key!=='Escape')return;
    if(!stage.hidden)closeRoll();
    else showQuick(false);
  });
  window.addEventListener('resize',()=>{if(!stage.hidden)place()});
  stage.onclick=event=>{if(!result.contains(event.target))closeRoll()};
  function action(label,handler){
    const b=document.createElement('button');
    b.type='button';b.textContent=label;b.onclick=handler;result.append(b);return b;
  }
  async function roll(plan,title){
    if(busy)return;
    busy=true;fastForward=false;place();ui.classList.add('rolling');stage.hidden=false;
    const canvas=stage.querySelector('canvas');
    canvas.width=1;
    result.textContent='正在掷骰…';
    action('直接看结果',()=>{fastForward=true}).focus({preventScroll:true});
    try{
      const faces=await throwDice(await engine(),canvas,plan);
      const {main,kept,base,extraValue,extras,value}=plan.total(faces);
      const text=document.createElement('div'),n=document.createElement('strong'),info=document.createElement('small');
      n.textContent=value;
      const detail=[title,plan.mode==='normal'?main.join(' + '):modes[plan.mode]+' ['+main.join('、')+'] 取 '+kept];
      if(base)detail.push('加值 '+sign(base));
      if(plan.formula!=='0')detail.push('额外 '+plan.formula+' = '+sign(extraValue));
      if(extras.length)detail.push(extras.map(d=>'d'+d.die+' 掷出 '+d.face).join('，'));
      info.textContent=detail.join(' · ');
      text.append(info);result.replaceChildren(n,text);
      action('再掷',()=>roll(plan,title));
    }catch(error){
      console.error(error);
      result.textContent='本次未结算。'+(error.message.includes('除数')?error.message:'请检查骰子资源是否加载成功。');
    }finally{
      busy=false;
      action('收起',closeRoll).focus({preventScroll:true});
    }
  }
})();
