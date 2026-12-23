'use strict';

// Helpers shared with the unit tests. The page uses the editor's RuleLibrary index.
const Rulebook = (() => {
  const library=typeof module!=='undefined'&&module.exports?require('./rules-library.js'):RuleLibrary;
  const {collate,rank:priority,byFeatGroup,byRarity}=library;
  const labels=new Map([['','全部词条'],...library.labels]);
  const icons={
    '':'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
    class:'M20 3Q4 2 5 16Q19 20 20 3ZM3 21l12-12',
    spell:'M11 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2zM19 2v5M16.5 4.5h5',
    monster:'M6 11Q2 6 3 3l5 4 4-2 4 2 5-4q1 3-3 8l-1 6-5 4-5-4zM8 12l1.5 1m5 0 1.5-1m-5 5h2',
    item:'M7 4h10l5 6-10 11L2 10zM2 10h20M7 4l5 17 5-17',
    feat:'M12 3l3 6 6 1-4.5 4.5 1 6L12 18l-5.5 2.5 1-6L3 10l6-1z',
    species:'M16 20q-6 1-8-4Q3 13 3 4q9 2 11 6M19 3v5c0 3-2 4-4 5m-7-3 10 11',
    background:'M6 4h12a2 2 0 0 1 2 2v11H8v1a2 2 0 0 1-4 0V6a2 2 0 0 1 4 0v11m2 4h8a2 2 0 0 0 2-2v-2M11 8h6m-6 4h4',
    term:'M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1v14',
    weapon:'M21 3l-1 6-11 9-3-3L15 4zM4 12l8 8M3 21l4-4',
    armor:'M12 3l8 3v5q0 6-8 10-8-4-8-10V6zM12 7v10',
    subclass:'M6 3v15q0 2 2 2h7M6 8h10M13 5l3 3-3 3m0 6 3 3-3 3',
    feature:'M4 18q1-9 13-15h4l-1 7-5 1 3 2q-5 5-13 6M3 22l12-12',
    subfeature:'M12 20V9M4 3q8 0 8 7Q4 10 4 3ZM20 8q-8 0-8 7 8 0 8-7ZM7 21h10',
    option:'M4 4h16v16H4zM8 12l3 3 6-7',
    lore:'M6 3v18M6 5q3-2 7 0t7 0v10q-3 2-7 0t-7 0',
    gift:'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12ZM17 4v6m-3-3h6'
  };
  const kinds=[...labels].map(([kind,title])=>[kind,title,icons[kind]]);
  const packs = ['2014','2024','third'];
  const nameKey = value => String(value||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  function numericTier(value){
    const [n,d=1]=value.split('/');
    return Number(n)/Number(d);
  }
  function state(hash){
    const params=new URLSearchParams(hash.replace(/^#/,''));
    const raw=params.get('packs')?.split(',')??['2024'];
    return {
      packs:packs.filter(p=>raw.includes(p)),kind:labels.has(params.get('kind'))?params.get('kind'):'',
      book:params.get('book')||'',q:(params.get('q')||'').slice(0,64),full:params.has('full'),saved:params.has('saved'),
      facets:[params.get('a')||'',params.get('b')||''],entry:params.get('entry')||''
    };
  }
  function address(s){
    const params=new URLSearchParams();
    if(s.packs.join(',')!=='2024')params.set('packs',s.packs.join(','));
    for(const k of ['kind','book','q','entry'])if(s[k])params.set(k,s[k]);
    for(const k of ['full','saved'])if(s[k])params.set(k,'1');
    if(s.facets?.[0])params.set('a',s.facets[0]);
    if(s.facets?.[1])params.set('b',s.facets[1]);
    return params.size?'#'+params:'';
  }
  function tableRows(lines){
    const cells=lines.map(line=>line.split('|').map(s=>s.trim()));
    // The source has a spanning "每环法术位" cell followed by the individual spell levels.
    if(cells.length>2 && /每环法术位/.test(cells[0].at(-1)) &&
        cells[0].length+cells[1].length-1===cells[2].length){
      const row=cells.splice(1,1)[0];
      cells[0].splice(-1,1,...row);
    }
    return cells;
  }
  function results(lib,filters,favorites,bodyMatches){
    const basic=filters.q?lib.find(filters.q):lib.rows;
    let all=basic;
    if(bodyMatches?.size){
      const names=new Set(basic.map(r=>r.id));
      all=basic.concat(lib.rows.filter(r=>bodyMatches.has(r.id)&&!names.has(r.id))).sort((a,b)=>priority(a)-priority(b));
    }
    const scoped=all.filter(r=>(!filters.book||r.book===filters.book)&&(!filters.saved||favorites.has(r.id)));
    const counts=new Map([['',scoped.length]]);
    for(const r of scoped)counts.set(r.kind,(counts.get(r.kind)||0)+1);
    const subset=filters.kind?scoped.filter(r=>r.kind===filters.kind):scoped;
    if(!filters.q)subset.sort(lib.orderFor(filters.kind,filters.facets?.[1]));
    return {counts,subset};
  }
  return {kinds,labels,packs,state,address,tableRows,collate,nameKey,results,priority,numericTier,byFeatGroup,byRarity};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Rulebook;

if(typeof document!=='undefined')(() => {
  const {kinds,labels,state,address,collate,nameKey,priority}=Rulebook;
  const $=id=>document.getElementById(id);
  const query=$('query'),book=$('book'),kind=$('kind'),full=$('full'),reader=$('reader'),list=$('results'),entry=$('entry');
  const packInputs=[...document.querySelectorAll('#packs input')];
  const mobile=matchMedia('(max-width:720px)'),compact=matchMedia('(max-width:480px)');
  const packs=new Map(),bodies=new Map(),categories=new Map();
  const key='dnd.rulebook.saved.v1';
  let saved=new Set(),filters=state(location.hash),lib,available=[],active,shown=0,matched=[],counts,fullHits;
  let revision=0,readVersion=0,searchVersion=0,typing,feedback,previous,fullRequest,readRequest;
  const count=n=>n.toLocaleString('en-US');
  const node=(tag,value,cls)=>{
    const el=document.createElement(tag);
    if(value!=null)el.textContent=value;
    if(cls)el.className=cls;
    return el;
  };
  function icon(id,d){
    const ns='http://www.w3.org/2000/svg';
    const el=document.createElementNS(ns,'svg'),shape=document.createElementNS(ns,d?'path':'use');
    el.setAttribute('class','icon');el.setAttribute('aria-hidden','true');el.setAttribute('viewBox','0 0 24 24');
    shape.setAttribute(d?'d':'href',d||'#'+id+'-icon');
    el.append(shape);return el;
  }
  const button=(text,fn,cls)=>{
    const el=node('button',text,cls);el.type='button';el.onclick=fn;return el;
  };
  const message=(where,text,action,fn)=>{
    const box=node('div',null,'empty');box.append(icon('book'),node('p',text));
    if(action)box.append(button(action,fn));
    where.replaceChildren(box);
  };
  function notify(text){
    clearTimeout(feedback);$('announce').textContent=text;$('announce').hidden=false;
    feedback=setTimeout(()=>$('announce').hidden=true,2500);
  }
  function notice(text,fn){
    const target=$('notice');target.hidden=!text;target.textContent=text;
    if(fn)target.append(button('重试',fn));
  }
  function loadSaved(){
    try{
      const ids=JSON.parse(localStorage.getItem(key)||'[]');
      if(Array.isArray(ids))saved=new Set(ids.filter(id=>typeof id==='string'));
    }catch{}
    $('saved-count').textContent=count(saved.size);
  }
  function saveLabel(){
    const on=saved.has(active?.id);
    $('save').setAttribute('aria-pressed',String(on));
    $('save').querySelector('span').textContent=on?'已收藏':'收藏';
    $('saved-count').textContent=count(saved.size);
  }
  function reset(){
    filters=state('');syncControls();load();
  }
  function syncControls(){
    query.value=filters.q;full.checked=filters.full;
    for(const el of packInputs)el.checked=filters.packs.includes(el.value);
    kind.value=filters.kind;
    $('saved').setAttribute('aria-pressed',String(filters.saved));
    $('query-help').textContent=filters.full?'输入至少 2 个字后点击搜索':mobile.matches?'可搜索名称、书名或关键词':'按 / 快速搜索';
  }
  function setURL(push=false){
    const url=location.pathname+location.search+address(filters);
    if(push&&url!==location.pathname+location.search+location.hash)history.pushState({detail:true,fromEntry:!!state(location.hash).entry},'',url);
    else history.replaceState(filters.entry?history.state:null,'',url);
  }
  function selectKind(value){
    filters.kind=value;filters.facets=['',''];kind.value=value;change();
  }
  for(const [k,label,path] of kinds){
    const btn=button('',()=>selectKind(k));
    const num=node('span','–','number');btn.append(icon('',path),node('span',label),num);
    btn.dataset.kind=k;
    if(['weapon','feature'].includes(k))$('categories').append(node('hr'));
    $('categories').append(btn);categories.set(k,{btn,num});
    kind.add(new Option(label,k));
  }
  const option=(select,label,values,current)=>{
    select.replaceChildren(new Option(label,''));
    for(const [id,name] of values)select.add(new Option(name,id));
    select.value=current;
    if(select.selectedIndex<0)select.selectedIndex=0;
    return select.value;
  };
  function bookOptions(){
    const books=new Map();
    for(const r of lib.rows)if(!books.has(r.book))books.set(r.book,r);
    const options=[...books].sort((a,b)=>priority(a[1])-priority(b[1])||collate.compare(a[0],b[0])).map(([book])=>[book,book]);
    filters.book=option(book,'全部来源书',options,filters.book);
  }
  function facets(){
    const field=k=>r=>String(r.fields[k]??'').trim();
    const parent=r=>lib.ids.get(r.parent_id)?.zh||'';
    const tier=r=>r.level==null?'':String(r.level);
    const level=['全部等级',tier,v=>v+' 级'];
    const presets={
      spell:[['全部环阶',tier,v=>v==='0'?'戏法':v+' 环'],['施法职业',r=>r.classes||[],id=>{const c=lib.ids.get(id);return c.zh+' '+c.edition}]],
      monster:[['挑战等级',field('挑战等级')],['全部体型',field('体型')]],
      item:[['全部稀有度',field('稀有度')],['全部类别',field('类别')]],
      subclass:[['所属职业',lib.className]],feature:[['所属职业',parent],level],subfeature:[['所属子职业',parent],level],
      term:[['术语分组',field('分组')]],feat:[['专长分组',field('分组')]],option:[['选项分组',field('分组')]],
      weapon:[['精通属性',field('精通')]],species:[['全部体型',field('体型')]]
    };
    const box=$('facets');box.replaceChildren();
    const pool=lib.rows.filter(r=>r.kind===filters.kind);
    const checks=[];
    for(const [i,[name,get,label]] of (presets[filters.kind]||[]).entries()){
      const keys=[...new Set(pool.flatMap(get).filter(Boolean))];
      const values=keys.filter(v=>name!=='施法职业'||lib.ids.has(v)).map(v=>[v,label?label(v):v]);
      if(name==='全部环阶'||name==='挑战等级')values.sort((a,b)=>Rulebook.numericTier(a[0])-Rulebook.numericTier(b[0]));
      else if(name==='全部稀有度')values.sort((a,b)=>Rulebook.byRarity(a[0],b[0]));
      else if(name==='专长分组')values.sort((a,b)=>Rulebook.byFeatGroup(a[0],b[0]));
      else if(name==='施法职业')values.sort(([a],[b])=>{
        const x=lib.ids.get(a),y=lib.ids.get(b);
        return collate.compare(x.zh,y.zh)||priority(x)-priority(y);
      });
      else values.sort((a,b)=>collate.compare(a[1],b[1]));
      if(!values.length){filters.facets[i]='';continue}
      const select=node('select');select.setAttribute('aria-label',name);
      filters.facets[i]=option(select,name,values,filters.facets[i]);
      select.onchange=()=>{filters.facets[i]=select.value;change()};
      box.append(select);
      if(filters.facets[i])checks.push(r=>[get(r)].flat().includes(filters.facets[i]));
    }
    box.hidden=!box.children.length;
    return checks;
  }
  const tierText=r=>r.level==null?'':r.kind==='spell'?(r.level===0?'戏法':r.level+' 环'):r.level+' 级';
  function subline(r,inResults=false){
    const f=r.fields,par=lib.ids.get(r.parent_id);
    let detail=par?.zh;
    if(r.kind==='spell'){
      const showClass=inResults&&filters.kind==='spell'&&!filters.facets[1];
      const caster=showClass?lib.className(r)+(/[、,，]/.test(f.职业)?'等':''):'';
      detail=[caster,f.学派].filter(Boolean).join(' · ');
    }
    if(r.kind==='monster')detail='CR '+f.挑战等级;
    if(r.kind==='item')detail=f.稀有度;
    if(r.kind==='feat')detail=f.分组;
    if(r.kind==='subclass'||r.kind==='option')detail=lib.className(r);
    return [tierText(r),detail,r.book].filter(Boolean).join(' · ');
  }
  function link(r){
    const el=node('a');
    el.href=address({...filters,entry:r.id});
    el.dataset.id=r.id;
    el.onclick=event=>{
      if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||event.button!==0)return;
      event.preventDefault();
      if(!document.body.classList.contains('reading'))previous=el;
      filters.entry=r.id;setURL(true);show(r,true);
    };
    return el;
  }
  function batch(){
    $('more-results')?.remove();
    const stop=Math.min(shown+50,matched.length);
    for(;shown<stop;shown++){
      const r=matched[shown],el=link(r),line=node('span',null,'line'),name=node('b',r.zh);
      if(saved.has(r.id)){const pin=icon('bookmark');pin.classList.add('pinned');name.append(pin)}
      const version=r.pack==='third'?'第三方':'DND'+r.pack;
      line.append(name,node('span',filters.kind?version:labels.get(r.kind),'type'));
      el.append(line,node('small',subline(r,true)));
      if(active===r)el.setAttribute('aria-current','true');
      list.append(el);
    }
    if(shown<matched.length){
      const more=button('显示更多 · 还有 '+count(matched.length-shown)+' 条',batch,'more');
      more.id='more-results';list.append(more);
    }
  }
  function render(){
    if(!lib)return;
    const checks=facets();
    const subset=Rulebook.results(lib,filters,saved,fullHits);
    counts=subset.counts;
    matched=subset.subset.filter(r=>checks.every(fn=>fn(r)));
    for(const [k,{btn,num}] of categories){
      btn.setAttribute('aria-pressed',String(k===filters.kind));num.textContent=count(counts.get(k)||0);
    }
    $('list-title').textContent=filters.saved?'我的收藏':labels.get(filters.kind);
    $('count').textContent=count(matched.length)+' 条';
    $('saved').setAttribute('aria-pressed',String(filters.saved));
    list.replaceChildren();list.scrollTop=0;shown=0;batch();
    if(!matched.length){
      const hint=!filters.packs.length?'请先勾选资源包。':filters.saved?(saved.size?'当前筛选下没有收藏。请检查资源包或分类。':'在词条页点击“收藏”，下次就能在这里找到它。'):'没有匹配的词条，试试其他名称或资源包。';
      message(list,hint,'重置筛选',reset);
    }
    const chosen=lib.ids.get(filters.entry);
    if(filters.entry&&!chosen&&available.length===filters.packs.length){
      notice('当前资源包中没有此链接对应的词条。请检查勾选的资源包。');
      filters.entry='';
    }
    setURL();show(chosen||matched[0],!!chosen);
  }
  function change(){
    filters.entry='';setURL();render();
  }
  async function search(restore=false){
    clearTimeout(typing);fullRequest?.abort();
    const version=++searchVersion;
    if(!restore){filters.entry='';filters.q=query.value.trim();filters.full=full.checked}
    if(!lib){setURL();return}
    fullHits=null;
    if(available.length===filters.packs.length)notice('');
    if(filters.full&&filters.q&&available.length){
      if(filters.q.length<2||!/[\p{L}\p{N}]/u.test(filters.q)){
        notice('正文搜索需要至少两个字。当前只显示索引匹配。');
      }else{
        $('count').textContent='检索正文中…';
        fullRequest=new AbortController();
        try{
          const url=new URLSearchParams({packs:available.join(','),q:filters.q});
          const res=await fetch('/api/rules/search?'+url,{signal:fullRequest.signal});
          if(!res.ok)throw Error();
          const {ids}=await res.json();
          if(version!==searchVersion)return;
          fullHits=new Set(ids);
        }catch{
          if(version!==searchVersion)return;
          notice('正文搜索暂时不可用，当前只显示索引匹配。',()=>search(true));
        }
      }
    }
    if(version===searchVersion)render();
  }
  function getPack(id){
    if(!packs.has(id))packs.set(id,fetch('/api/rules/pack/'+id).then(async res=>{
      if(!res.ok)throw Error();
      const rows=await res.json();
      if(!Array.isArray(rows)||!rows.length||rows.some(r=>r.pack!==id))throw Error();
      return rows;
    }).catch(e=>{packs.delete(id);throw e}));
    return packs.get(id);
  }
  async function load(){
    const token=++revision;
    searchVersion++;readVersion++;fullRequest?.abort();readRequest?.abort();clearTimeout(typing);
    lib=null;active=null;notice('');closeReader();
    $('reading-tools').hidden=true;$('facets').hidden=true;entry.replaceChildren();list.replaceChildren();
    $('count').textContent='正在载入…';book.disabled=kind.disabled=true;
    for(const {btn,num} of categories.values()){btn.disabled=true;num.textContent='–'}
    const pending=await Promise.allSettled(filters.packs.map(getPack));
    if(token!==revision)return;
    const failed=filters.packs.filter((id,i)=>pending[i].status==='rejected');
    available=filters.packs.filter(p=>!failed.includes(p));
    if(failed.length){
      notice(failed.map(p=>p==='third'?'第三方资源':'DND'+p).join('、')+' 载入失败。',load);
      if(!available.length){$('count').textContent='未能载入';message(list,'暂时无法连接规则库。','重新载入',load);return}
    }
    try{
      lib=RuleLibrary.build({schema:'dnd-local-rules',version:2,records:pending.flatMap(p=>p.value||[])},{selected:available,remote:true});
      bookOptions();kind.disabled=book.disabled=false;
      for(const {btn} of categories.values())btn.disabled=false;
      await search(true);
    }catch{
      packs.clear();notice('规则索引载入异常，请重新载入。',load);$('count').textContent='载入失败';
    }
  }

  function marked(el,text){
    const q=fullHits?.size&&filters.q;
    if(!q){el.append(text);return}
    const source=text.toLowerCase(),term=q.toLowerCase();
    let from=0,start;
    while((start=source.indexOf(term,from))!==-1){
      el.append(text.slice(from,start),node('mark',text.slice(start,start+term.length)));
      from=start+term.length;
    }
    el.append(text.slice(from));
  }
  function bilingual(el,text){
    const match=text.match(/^([\u3400-\u9fff0-9：、·… ]{2,26})\s*([A-Z][\w'’ ,\-]{1,70})$/);
    if(match){marked(el,match[1].trim());el.append(node('span',match[2]))}
    else marked(el,text);
  }
  function table(lines){
    const cells=Rulebook.tableRows(lines);
    const keys=cells.every(row=>row.length===2)&&cells.length>1&&cells.every(row=>/^[\u3400-\u9fff]+[A-Z]/.test(row[0]));
    const head=!keys&&cells.length>1&&!/^(\d|AC |HP |力量 |速度 )/.test(cells[0][0]);
    const scroll=node('div',null,'table-scroll'),table=node('table');
    if(keys)table.className='keys';
    if(cells[0].length>6)table.className='wide';
    cells.forEach((row,i)=>{
      const tr=node('tr');
      row.forEach((value,j)=>{
        const th=keys?j===0:head&&i===0;
        const cell=node(th?'th':'td');
        if(th){cell.scope=keys?'row':'col';bilingual(cell,value)}
        else marked(cell,value);
        tr.append(cell);
      });
      table.append(tr);
    });
    scroll.append(table);scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','规则表格');
    return scroll;
  }
  function prose(r,body){
    const el=node('div',null,'prose');
    const lines=body.replace(/\r/g,'').split('\n').map(v=>v.trim()).filter(Boolean);
    if([nameKey(r.zh+r.en),nameKey(r.zh)].includes(nameKey(lines[0])))lines.shift();
    for(let i=0;i<lines.length;i++){
      const s=lines[i];
      if(s.includes('|')){
        const group=[s];while(lines[i+1]?.includes('|'))group.push(lines[++i]);
        el.append(table(group));continue;
      }
      const heading=s.length<=72&&(/^\d+\s*级[：:]/.test(s)||/^[\u3400-\u9fff、… ]{2,22}[A-Z][a-zA-Z ’'\-]+$/.test(s)||
        /^(动作|特质|传奇动作|附赠动作|反应|区域效应|巢穴动作|技能|感官)$/.test(s));
      const line=node(heading?'h3':'p');
      if(i===0&&['class','subclass'].includes(r.kind)&&s.length<26)line.classList.add('lead');
      const label=s.match(/^(.{1,12}?[：:]|升环施法。|戏法升级。|[^。，；？：！]{1,12}?[A-Z][a-zA-Z’' \-]{1,42}。)(.+)$/);
      if(heading)bilingual(line,s);
      else if(label){const strong=node('strong');marked(strong,label[1]);line.append(strong);marked(line,label[2])}
      else marked(line,s);
      el.append(line);
    }
    return el;
  }
  function facts(r){
    const dl=node('dl',null,'facts');
    const f=r.fields,attrs={...f};
    if(r.kind==='spell'){
      attrs.施法成分=f.施法成分||['言语','姿势','材料'].map(key=>f[key]).filter(t=>t&&t!=='×').join('、')||'无';
      for(const key of ['言语','姿势','材料'])delete attrs[key];
      for(const key of ['仪式','专注'])attrs[key]=f[key]==='√'?'是':'否';
    }
    if(f.专长类别===f.分组)delete attrs.专长类别;
    if(f.施法属性)attrs.施法属性=({wis:'感知',cha:'魅力',int:'智力'})[f.施法属性]||f.施法属性;
    if(f.分级使用次数)attrs.分级使用次数=String(f.分级使用次数).split(';').map(pair=>pair.replace(/^(\d+):(\d+)$/,'$1 级起 $2 次')).join('、');
    for(const [k,v] of Object.entries(attrs)){
      if(v===''||['书目代码','目录分组','旧书目','旧提取状态','定位'].includes(k))continue;
      const part=node('div',null,String(v).length>14?'long':'');
      part.append(node('dt',k),node('dd',v));dl.append(part);
    }
    return dl;
  }
  function relations(r){
    const groups=new Map();
    const add=(name,target)=>{
      if(!target)return;
      if(!groups.has(name))groups.set(name,[]);
      groups.get(name).push(target);
    };
    for(const c of lib.children.get(r.id)||[])add(labels.get(c.kind),c);
    for(const id of r.classes||[])add('适用职业',lib.ids.get(id));
    for(const c of lib.rows){
      if(r.kind==='class'&&c.classes?.includes(r.id))add('法术',c);
      if(c.id!==r.id&&c.kind===r.kind&&c.zh===r.zh)add('同名词条',c);
    }
    return groups;
  }
  function details(r,data,content){
    const groups=relations(r);
    const sections=new Map();
    sections.set('正文',()=>{
      const text=node('div');
      if(r.warnings?.length)text.append(node('p',r.warnings.join(' '),'book-warning'));
      const dl=facts(r);
      if(dl.children.length)text.append(dl);
      if(r.method!=='装备表'||!dl.children.length)text.append(prose(r,data.body));
      if(data.link?.startsWith('https://5echm.kagangtuya.top/topics/')){
        const source=node('a','查看《5E 不全书》原页 ↗','article-source');
        source.href=data.link;source.target='_blank';source.rel='noopener noreferrer';text.append(source);
      }
      return text;
    });
    for(const [name,kids] of groups){
      sections.set(name,()=>{
        const section=node('div',null,'related');
        const sorted=[...kids].sort(lib.related);
        for(const child of sorted){
          const el=link(child);
          el.append(node('span',child.zh),node('small',subline(child)));section.append(el);
        }
        return section;
      });
    }
    const tabs=node('div',null,'read-tabs'),panel=node('div');
    function activate(name){
      for(const tab of tabs.children)tab.setAttribute('aria-pressed',String(tab.dataset.name===name));
      panel.replaceChildren(sections.get(name)());reader.scrollTop=0;
    }
    if(groups.size){
      for(const name of sections.keys()){
        const tab=button(name,()=>activate(name));tab.dataset.name=name;
        if(groups.has(name))tab.append(node('small',count(groups.get(name).length)));
        tabs.append(tab);
      }
      content.replaceChildren(tabs,panel);
    }else content.replaceChildren(panel);
    activate('正文');
  }
  const behind=[document.querySelector('.masthead'),document.querySelector('.book-hero'),document.querySelector('.book-controls'),
    $('notice'),document.querySelector('.book-results'),document.querySelector('.book-categories')];
  function mode(on){
    document.body.classList.toggle('reading',on);
    for(const el of behind)el.inert=on;
  }
  function closeReader(){
    if(document.body.classList.contains('reading')){
      mode(false);
      if(previous?.isConnected)previous.focus({preventScroll:true});
    }
  }
  async function show(r,open=false){
    const token=++readVersion;
    readRequest?.abort();
    active=r;entry.replaceChildren();reader.scrollTop=0;
    for(const el of list.querySelectorAll('a'))el.setAttribute('aria-current',String(el.dataset.id===r?.id));
    $('reading-tools').hidden=!r;
    if(!r||!open)closeReader();
    if(!r){
      message(entry,'选择一个词条即可在这里阅读。');
      document.title='规则书 · 冒险者角色卡';
      return;
    }
    document.title=(open?r.zh+' · ':'')+'规则书 · 冒险者角色卡';
    if(mobile.matches&&!open)return;
    if(open&&mobile.matches){
      mode(true);$('back').querySelector('span').textContent=history.state?.fromEntry?'返回上页':'返回列表';
      $('back').focus({preventScroll:true});
    }
    $('type-badge').textContent=[labels.get(r.kind),tierText(r)].filter(Boolean).join('　/　');
    saveLabel();
    entry.append(node('h2',r.zh));
    if(r.en)entry.append(node('span',r.en,'english'));
    const src=node('div',null,'attribution'),parent=lib.ids.get(r.parent_id);
    const edition=r.pack==='third'?(r.edition==='未标明'?'':'适用 '+r.edition):'DND'+r.pack;
    src.append(node('span',[r.book,r.source_group,edition].filter(Boolean).join(' · ')));
    if(parent){const a=link(parent);a.textContent='所属　'+parent.zh;src.append(a)}
    const content=node('div');content.append(node('p','正在读取正文…'));
    entry.append(src,content);
    try{
      if(!bodies.has(r.id)){
        readRequest=new AbortController();
        const res=await fetch('/api/rules/read/'+r.id+'?source=1&packs='+available.join(','),{signal:readRequest.signal});
        if(!res.ok)throw Error();
        const data=await res.json();
        if(typeof data.body!=='string'||!data.body.trim())throw Error();
        bodies.set(r.id,data);
      }
      if(token===readVersion)details(r,bodies.get(r.id),content);
    }catch{
      if(token===readVersion)message(content,'无法读取正文，请检查网络。','重试',()=>show(r,open));
    }
  }
  $('copy').onclick=async()=>{
    if(!active)return;
    const url=new URL(location.href);
    url.hash=address({packs:filters.packs,entry:active.id});
    try{await navigator.clipboard.writeText(url.href);notify('已复制词条链接')}
    catch{window.prompt('请复制词条链接',url.href)}
  };
  $('save').onclick=()=>{
    if(!active)return;
    const target=active,adding=!saved.has(target.id);
    if(adding)saved.add(target.id);else saved.delete(target.id);
    let persisted=true;
    try{localStorage.setItem(key,JSON.stringify([...saved]))}catch{persisted=false}
    saveLabel();
    const name=[...list.querySelectorAll('a')].find(a=>a.dataset.id===target.id)?.querySelector('b');
    if(name){
      name.querySelector('.pinned')?.remove();
      if(adding){const pin=icon('bookmark');pin.classList.add('pinned');name.append(pin)}
    }
    if(filters.saved&&!adding)change();
    notify(!persisted?'浏览器限制了存储，本次更改仅在当前页面生效':adding?'已收藏到此浏览器':'已取消收藏');
  };
  $('saved').onclick=()=>{
    filters.saved=!filters.saved;filters.kind='';filters.book='';filters.q='';filters.full=false;
    filters.facets=['',''];fullHits=null;book.value='';syncControls();search();
  };
  function back(){
    if(history.state?.detail){history.back();return}
    filters.entry='';setURL();closeReader();show(matched[0]);
  }
  $('back').onclick=back;
  $('reset').onclick=reset;
  $('lookup').onsubmit=event=>{event.preventDefault();search()};
  query.oninput=e=>{
    if(e.isComposing)return;
    clearTimeout(typing);
    if(!full.checked||!query.value.trim())typing=setTimeout(()=>search(),145);
  };
  full.onchange=()=>{
    $('query-help').textContent=full.checked?'输入至少 2 个字后点击搜索':mobile.matches?'可搜索名称、书名或关键词':'按 / 快速搜索';
    if(!full.checked||query.value.trim())search();
  };
  kind.onchange=()=>selectKind(kind.value);
  book.onchange=()=>{filters.book=book.value;change()};
  for(const el of packInputs)el.onchange=()=>{
    filters.packs=packInputs.filter(v=>v.checked).map(v=>v.value);filters.entry='';
    if(!full.checked||!query.value.trim())filters.q=query.value.trim();
    filters.full=full.checked;
    setURL();load();
  };
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&document.body.classList.contains('reading')){back();return}
    if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!document.body.classList.contains('reading')&&!e.target.matches('input,select,textarea')){
      e.preventDefault();query.focus();query.select();
    }
  });
  window.addEventListener('hashchange',()=>{
    const before=address({...filters,entry:''});
    filters=state(location.hash);syncControls();
    if(lib&&before===address({...filters,entry:''})){
      const r=lib.ids.get(filters.entry);show(r||matched[0],!!r);
    }else load();
  });
  window.addEventListener('storage',event=>{
    if(event.key===key||event.key===null){loadSaved();if(lib)render()}
  });
  function layout(){
    (compact.matches?document.querySelector('.query-options'):document.querySelector('.book-controls')).append($('saved'));
    if(!mobile.matches)closeReader();
    if(lib)show(active,!!filters.entry);
  }
  compact.addEventListener('change',layout);mobile.addEventListener('change',layout);
  layout();loadSaved();syncControls();load();
})();
