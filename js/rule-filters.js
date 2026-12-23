'use strict';

// The same filters run on the pack index in the standalone reader and the character dialog.
const RuleFilters=(()=>{
  const unknown='未标明';
  const split=value=>String(value||'').split(/[、，,/]/).map(s=>s.trim()).filter(Boolean);
  const number=v=>{const [n,d=1]=String(v).split('/');return Number(n)/Number(d)};
  const cr=['0','1/8','1/4','1/2',...Array.from({length:30},(_,i)=>String(i+1))];
  // Allocate 52% to CR 0–5, 16% to 5–10 and 32% to 10–30.
  const crStops=cr.map((_,i)=>i<=8?i*6.5:i<=13?52+(i-8)*3.2:68+(i-13)*1.6);
  const moves=['飞行','游泳','掘穴','攀爬'];
  const types=['异怪','野兽','天族','构装','龙类','元素','妖精','邪魔','巨人','类人','怪兽','泥怪','植物','亡灵'];
  const sizes=['微型','小型','中型','大型','巨型','超巨型'];
  const sizeTags=v=>sizes.filter(s=>String(v||'').split('/').includes(s));
  function creatureTypes(text){
    const base=String(text||'').split(/[（(]/)[0];
    return types.filter(t=>base.includes(t));
  }
  function movement(text){
    const raw=String(text||'').replaceAll('掘地','掘穴');
    const tags=moves.filter(t=>raw.includes(t));
    return tags.length?tags:['无特殊移动'];
  }
  function baseSpeed(text){
    const match=String(text||'').match(/^(?!飞行|游泳|掘穴|掘地|攀爬)\D*?(\d+)/);
    return match?Number(match[1]):null;
  }
  // PHB24 equipment headings are omitted from the individual quick-reference rows.
  const simple=new Set('短棒 匕首 巨棒 手斧 标枪 轻锤 硬头锤 长棍 镰刀 矛 飞镖 轻弩 短弓 投石索'.split(' '));
  const martial=new Set('战斧 链枷 长柄刀 巨斧 巨剑 戟 骑枪 长剑 巨锤 钉头锤 长矛 刺剑 弯刀 短剑 三叉戟 战镐 战锤 鞭 吹箭筒 手弩 重弩 长弓 火铳 手铳'.split(' '));
  function weaponKind(r){
    return r.fields.武器类型||(simple.has(r.zh)?'简易武器':martial.has(r.zh)?'军用武器':unknown);
  }
  function properties(text){
    const tags=split(String(text||'').replace(/（[^）]*）|\([^)]*\)/g,'')).filter(t=>t!=='—'&&t!=='-');
    return tags.length?tags.map(t=>t==='多用'?'可双手':t):['无词条'];
  }
  function armorKinds(r){
    const kind=r.fields.护甲种类||({'敏捷':'轻甲','上限2':'中甲','固定':'重甲','加值':'盾牌'})[r.armor?.dex_mode];
    return r.zh==='布甲'?['布衣','轻甲']:[kind||unknown];
  }
  const cache=new WeakMap();
  function model(lib,kind,library){
    if(!cache.has(lib))cache.set(lib,new Map());
    const models=cache.get(lib);
    if(models.has(kind))return models.get(kind);
    const pool=kind?lib.rows.filter(r=>r.kind===kind):lib.rows;
    const groups=[];
    const text=library.collate.compare;
    const field=k=>r=>r.fields[k];
    const parent=r=>lib.ids.get(r.parent_id)?.zh;
    const ordered=order=>(a,b)=>{
      const pos=x=>order.includes(x)?order.indexOf(x):order.length;
      return pos(a)-pos(b)||text(a,b);
    };
    function choices(key,title,get,order=[],format=x=>x,note=''){
      const data=new Map(),seen=new Set();
      for(const r of pool){
        const raw=get(r);
        const tags=(Array.isArray(raw)?raw:[raw]).filter(x=>x!=null&&x!=='').map(String);
        if(!tags.length)tags.push(unknown);
        data.set(r,tags);
        for(const v of tags)seen.add(v);
      }
      if(!seen.size||seen.size===1&&seen.has(unknown))return;
      const cmp=typeof order==='function'?order:ordered(order);
      const options=[...seen].sort((a,b)=>Number(a===unknown)-Number(b===unknown)||cmp(a,b));
      groups.push({key,title,options,format,note,data});
    }
    function range(key,title,get,options,stops,ticks,unit=''){
      const data=new Map(pool.map(r=>[r,get(r)]));
      groups.push({key,title,data,options,stops,ticks,unit,range:true});
    }
    const level=()=>choices('level','等级',r=>r.level,[],v=>v===unknown?v:v+' 级');
    const size=()=>choices('size','体型',r=>sizeTags(r.fields.体型),sizes);
    switch(kind){
      case 'spell':
        choices('caster','施法职业',r=>r.fields.职业?split(r.fields.职业):(r.classes||[]).map(id=>lib.ids.get(id)?.zh));
        choices('level','法术环阶',r=>r.level,[],v=>v==='0'?'戏法':v+' 环');
        choices('school','学派',field('学派'));
        break;
      case 'monster': {
        range('cr','挑战等级 CR',r=>number(r.fields.挑战等级),cr,crStops,[0,2,4,6,8,13,23,33]);
        choices('type','生物种类',r=>creatureTypes(r.fields.类型),types);
        const max=Math.max(120,...pool.map(r=>baseSpeed(r.fields.速度)||0));
        const speed=Array.from({length:Math.ceil(max/5)+1},(_,i)=>String(i*5));
        range('speed','基础移动速度',r=>baseSpeed(r.fields.速度),speed,speed.map((_,i)=>100*i/(speed.length-1)),[0,4,8,12,16,20,speed.length-1],'尺');
        choices('move','特殊移动',r=>movement(r.fields.速度),moves);
        size();break;
      }
      case 'weapon':
        choices('weapon','武器类型',weaponKind,['简易武器','军用武器']);
        choices('property','武器词条',r=>properties(r.fields.词条),
          ['触及','弹药','可双手','灵巧','轻型','双手','投掷','装填','重型','无词条'],undefined,'“可双手”对应规则书中的“多用”。');
        choices('mastery','精通属性',field('精通'));break;
      case 'armor':
        choices('armor','护甲种类',armorKinds,['布衣','轻甲','中甲','重甲','盾牌'],undefined,'布衣可查到布甲，按规则布甲也属于轻甲。');
        choices('stealth','隐匿劣势',r=>r.fields.隐匿==='劣势'?'有劣势':r.fields.隐匿==='—'?'无劣势':unknown,['有劣势','无劣势']);break;
      case 'item':
        choices('rarity','稀有度',field('稀有度'),library.byRarity);
        choices('category','物品类别',field('类别'));
        choices('attune','同调',field('同调'));break;
      case 'class':
        choices('die','生命骰',field('生命骰'));
        choices('ability','施法属性',r=>({wis:'感知',cha:'魅力',int:'智力'})[r.fields.施法属性]||'无');break;
      case 'subclass':choices('parent','所属职业',lib.className);break;
      case 'feature':choices('parent','所属职业',parent);level();break;
      case 'subfeature':level();choices('parent','所属子职业',parent);break;
      case 'lore':choices('parent','所属子职业',parent);break;
      case 'term':choices('group','术语分组',field('分组'));break;
      case 'feat':choices('group','专长分组',field('分组'),library.byFeatGroup);break;
      case 'option':choices('parent','所属职业',lib.className);choices('group','选项分组',field('分组'));break;
      case 'species':size();choices('species','生物类型',field('生物类型'));break;
      case 'background':
        choices('skill','技能熟练',r=>String(r.fields.技能熟练||'').replaceAll('生存','求生').replaceAll('医疗','医药')
          .match(/运动|特技|巧手|隐匿|奥秘|历史|调查|自然|宗教|驯兽|洞悉|医药|察觉|求生|欺瞒|威吓|表演|游说/g));
        break;
      case 'gift':choices('group','赠礼分组',field('分组'));break;
      case '':choices('kinds','词条分类',r=>r.kind,[...library.labels.keys()],k=>library.labels.get(k));break;
    }
    if(kind){
      // Source restrictions survive category changes, even when that category has no matches.
      groups.push(...model(lib,'',library).filter(g=>g.key!=='kinds'));
    }else{
      const books=new Map(pool.map(r=>[r.book,library.rank(r)]));
      choices('book','来源书',r=>r.book,(a,b)=>books.get(a)-books.get(b)||text(a,b));
      choices('source','来源类别',r=>r.source_group);
      choices('edition','版次',r=>r.edition,['2024','2014']);
    }
    models.set(kind,groups);
    return groups;
  }
  // All selected is stored as no constraint, including records without that field.
  function normalize(groups,input){
    const active={};
    for(const {key,range,options} of groups){
      const value=input?.[key];
      if(!Array.isArray(value))continue;
      if(range){
        const lo=options.indexOf(value[0]),hi=options.indexOf(value[1]);
        if(lo>=0&&hi>=lo&&(lo!==0||hi!==options.length-1))active[key]=[options[lo],options[hi]];
      }else{
        const subset=options.filter(v=>value.includes(v));
        if((subset.length||!value.length)&&subset.length<options.length)active[key]=subset;
      }
    }
    return active;
  }
  function match(groups,values){
    const checks=[];
    for(const g of groups){
      const set=values[g.key];
      if(!set)continue;
      if(g.range){
        const [lo,hi]=set.map(number);
        checks.push(r=>{const n=g.data.get(r);return n!=null&&n>=lo&&n<=hi});
      }else{
        const allowed=new Set(set);
        checks.push(r=>g.data.get(r)?.some(v=>allowed.has(v)));
      }
    }
    return r=>checks.every(check=>check(r));
  }
  function shared(values){
    return Object.fromEntries(Object.entries(values).filter(([k])=>['book','edition','source'].includes(k)));
  }
  function legacy(kind,facets,lib){
    const names={spell:['level','caster'],monster:['cr','size'],item:['rarity','category'],subclass:['parent'],
      feature:['parent','level'],subfeature:['parent','level'],term:['group'],feat:['group'],option:['group'],weapon:['mastery'],species:['size']};
    const out={};
    for(const [i,k] of (names[kind]||[]).entries()){
      const v=facets?.[i];
      if(v)out[k]=k==='cr'?[v,v]:k==='caster'?[lib.ids.get(v)?.zh||v]:k==='size'?split(v):[v];
    }
    return out;
  }
  const el=(tag,cls='',text)=>{
    const n=document.createElement(tag);if(cls)n.className=cls;
    if(text!=null)n.textContent=text;
    if(tag==='button')n.type='button';
    if(tag==='input'||tag==='select')n.dataset.saveSkip='';
    return n;
  };
  function slider(group,draft,update){
    const {options,stops,ticks,key,title,unit}=group;
    const section=el('section','rf-range'),bar=el('div','rf-row'),fields=el('div','rf-bounds');
    section.dataset.filter=key;bar.append(el('h3','',title),fields);
    const track=el('div','rf-track'),line=el('div','rf-line');
    const labels=el('div','rf-scale');
    const last=options.length-1;
    const pos=draft[key]?.map(v=>options.indexOf(v))||[0,last];
    const inputs=[],selects=[];
    function draw(){
      for(const i of [0,1]){
        const value=options[pos[i]];
        selects[i].value=value;inputs[i].value=stops[pos[i]];
        inputs[i].setAttribute('aria-valuetext',value+unit);
      }
      track.style.setProperty('--lo',stops[pos[0]]+'%');
      track.style.setProperty('--hi',stops[pos[1]]+'%');
      track.classList.toggle('rf-overlap',pos[0]===pos[1]);
    }
    function set(i,target){
      pos[i]=i===0?Math.max(0,Math.min(target,pos[1])):Math.min(last,Math.max(pos[0],target));
      draft[key]=pos.map(j=>options[j]);draw();update();
    }
    const closest=value=>stops.reduce((best,x,j)=>Math.abs(x-value)<Math.abs(stops[best]-value)?j:best,0);
    for(const i of [0,1]){
      const label=title+(i?'上限':'下限');
      const select=el('select');select.setAttribute('aria-label',label);
      for(const v of options)select.add(new Option(v+unit,v));
      select.onchange=()=>set(i,select.selectedIndex);
      if(i)fields.append(el('span','','至'));
      fields.append(select);selects.push(select);
      const input=el('input');input.type='range';input.min='0';input.max='100';input.step='0.01';
      input.setAttribute('aria-label',label+'滑块');
      input.oninput=()=>set(i,closest(input.valueAsNumber));
      input.onkeydown=e=>{
        const idx=pos[i];
        const to={ArrowLeft:idx-1,ArrowRight:idx+1,ArrowDown:idx-1,ArrowUp:idx+1,Home:0,End:last,PageUp:idx+5,PageDown:idx-5};
        if(Object.hasOwn(to,e.key)){e.preventDefault();set(i,to[e.key])}
      };
      inputs.push(input);
    }
    for(const i of ticks){
      const point=el('span','',options[i]);point.style.left=stops[i]+'%';labels.append(point);
    }
    labels.setAttribute('aria-hidden','true');
    line.append(el('i','rf-fill'),el('i','rf-knob low'),el('i','rf-knob high'));
    track.append(...inputs,line,labels);
    // Use the nearest thumb for track taps. A coincident pair separates in either direction.
    let dragging,origin;
    function position(e){
      const rect=line.getBoundingClientRect();
      return (e.clientX-rect.left)*100/rect.width;
    }
    // A rapid drag shouldn't start kinetic scrolling and consume the next tap in the dialog.
    track.addEventListener('touchstart',e=>{
      if(e.cancelable&&e.touches.length===1)e.preventDefault();
    },{passive:false});
    track.onpointerdown=e=>{
      if(e.button!==0||!e.isPrimary)return;
      e.preventDefault();track.setPointerCapture(e.pointerId);
      const x=position(e);origin=x;
      dragging=pos[0]===pos[1]&&Math.abs(x-stops[pos[0]])<3?null:Number(x>(stops[pos[0]]+stops[pos[1]])/2);
      if(dragging!=null){inputs[dragging].focus({preventScroll:true});set(dragging,closest(x))}
    };
    track.onpointermove=e=>{
      if(!track.hasPointerCapture(e.pointerId))return;
      const x=position(e);
      if(dragging==null){
        if(Math.abs(x-origin)<0.5)return;
        dragging=Number(x>origin);inputs[dragging].focus({preventScroll:true});
      }
      set(dragging,closest(x));
    };
    draw();section.append(bar,track);return section;
  }
  function choiceGroup(group,draft,update){
    const {key,title,options,format,note}=group;
    const collapsed=['book','edition','source'].includes(key)||options.length>32;
    const section=el(collapsed?'details':'section','rf-group');
    section.dataset.filter=key;
    const header=el('div','rf-row'),amount=el('span','rf-amount');
    const all=el('button','','全选'),invert=el('button','','反选');
    const caption=el('h3','',title);
    if(collapsed){
      const summary=el('summary','rf-row');summary.append(caption,amount);section.append(summary);
      section.open=!!draft[key];header.append(el('span','rf-subtitle','选择'+title));
    }else header.append(caption,amount);
    header.append(all,invert);section.append(header);
    const chips=el('div','rf-chips'),inputs=[];
    function sync(){
      const selected=inputs.filter(input=>input.checked).map(input=>input.value);
      amount.textContent=selected.length===options.length?'全部':selected.length+' / '+options.length;
      all.disabled=selected.length===options.length;
      draft[key]=selected;
    }
    for(const v of options){
      const label=el('label','rf-chip'),input=el('input');
      input.type='checkbox';input.value=v;input.checked=!draft[key]||draft[key].includes(v);
      input.onchange=()=>{sync();update()};
      label.append(input,el('span','',format(v)));chips.append(label);inputs.push(input);
    }
    all.onclick=()=>{for(const input of inputs)input.checked=true;sync();update()};
    invert.onclick=()=>{for(const input of inputs)input.checked=!input.checked;sync();update()};
    if(options.length>20){
      const search=el('input','rf-search');search.type='search';search.placeholder='查找'+title;
      search.setAttribute('aria-label',search.placeholder);
      search.oninput=()=>{
        const q=search.value.trim().toLowerCase();
        for(const chip of chips.children)chip.hidden=!chip.textContent.toLowerCase().includes(q);
      };
      section.append(search);
    }
    section.append(chips);if(note)section.append(el('p','rf-note',note));
    sync();return section;
  }
  function open({groups,values,rows,title,apply}){
    if(document.getElementById('filter-dialog'))return;
    const dialog=el('dialog');dialog.id='filter-dialog';
    dialog.setAttribute('aria-labelledby','rf-title');
    dialog.innerHTML='<div class="rf-head"><div><h2 id="rf-title"></h2><p>同组满足任一项，组间同时满足</p></div>'+
      '<button type="button" aria-label="关闭筛选" class="rf-x">×</button></div>'+
      '<div class="rf-body"></div><div class="rf-footer"><button type="button" class="rf-reset">重置筛选</button>'+
      '<button type="button" class="rf-cancel">取消</button><button type="button" class="rf-apply" aria-live="polite"></button></div>';
    const find=selector=>dialog.querySelector(selector);
    find('h2').textContent=title+'筛选';
    const body=find('.rf-body'),ok=find('.rf-apply');
    let draft={...values};
    function update(){
      const allowed=match(groups,normalize(groups,draft));
      let count=0;
      for(const r of rows)if(allowed(r))count++;
      ok.textContent='查看 '+count.toLocaleString('en-US')+' 条';
    }
    function draw(){
      body.replaceChildren();
      for(const g of groups)body.append((g.range?slider:choiceGroup)(g,draft,update));
      body.scrollTop=0;update();
    }
    find('.rf-reset').onclick=()=>{draft={};draw()};
    find('.rf-cancel').onclick=find('.rf-x').onclick=()=>dialog.close();
    ok.onclick=()=>{dialog.close();apply(normalize(groups,draft))};
    dialog.addEventListener('click',e=>{
      const b=dialog.getBoundingClientRect();
      if(e.target===dialog&&(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom))dialog.close();
    });
    // Filtering in the character editor must not trigger its auto-save listeners.
    for(const event of ['input','change'])dialog.addEventListener(event,e=>e.stopPropagation());
    dialog.onclose=()=>dialog.remove();
    draw();document.body.append(dialog);dialog.showModal();
  }
  return {model,normalize,match,shared,legacy,open,creatureTypes,baseSpeed,movement,properties,armorKinds,weaponKind,cr,crStops};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=RuleFilters;
