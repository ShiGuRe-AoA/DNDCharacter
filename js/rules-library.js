'use strict';

// The optional local package is plain JSON. Only text and validated numbers enter the sheet.
const RuleLibrary = (() => {
  // Both readers use the same stable record keys and visible directory order.
  const labels = new Map([
    ['class','职业'],['subclass','子职业'],['spell','法术'],['feat','专长'],
    ['background','背景'],['species','种族与血统'],['option','职业选项'],
    ['weapon','武器'],['armor','护甲'],['item','魔法物品'],['monster','生物'],
    ['feature','职业特性'],['subfeature','子职业特性'],['term','规则术语'],
    ['gift','黑暗赠礼'],['lore','职业特性与信条']
  ]);
  const categoryIndex=new Map([...labels.keys()].map((k,i)=>[k,i]));
  const abilities = ['力量','敏捷','体质','智力','感知','魅力'];
  const key = s => String(s||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const oldId = r => r.id.slice(r.id.indexOf(':')+1);
  const info = r => ({id:oldId(r),name:r.zh,english_name:r.en,source:r.book,ruleset:r.edition});
  const school = {防护:'abjuration',咒法:'conjuration',预言:'divination',惑控:'enchantment',塑能:'evocation',幻术:'illusion',死灵:'necromancy',变化:'transmutation'};
  const plain = o => o && typeof o==='object' && !Array.isArray(o);
  const isText = x => typeof x==='string';
  const allPacks=['2014','2024','third'];
  const collate=new Intl.Collator('zh-CN',{numeric:true});
  const byName=(a,b)=>collate.compare(a.zh,b.zh)||collate.compare(a.en,b.en)||a.id.localeCompare(b.id);
  function rank(r){
    const pack=r.pack||r.edition;
    if(pack!=='2024'&&pack!=='2014')return 4;
    const handbook=r.priority==null?/玩家手册|^PHB/i.test(r.book):r.priority===0;
    return (pack==='2024'?0:2)+(handbook?0:1);
  }
  function groupOrder(names){
    const order=new Map(names.map((name,i)=>[name,i]));
    return (a,b)=>(order.get(a)??names.length)-(order.get(b)??names.length)||
      (a&&b?collate.compare(a,b):Number(!!b)-Number(!!a));
  }
  const byFeatGroup=groupOrder(['起源专长','通用专长','战斗风格专长','传奇恩惠专长']);
  const byRarity=groupOrder(['普通','非普通','珍稀','极珍稀','传说','神器','独特','多种稀有度']);
  // A third-party subclass may be enabled without either of its official base classes.
  const baseNames=new Map(Object.entries({
    artificer:'奇械师',barbarian:'野蛮人',bard:'吟游诗人',cleric:'牧师',druid:'德鲁伊',
    fighter:'战士',monk:'武僧',paladin:'圣武士',ranger:'游侠',rogue:'游荡者',
    sorcerer:'术士',warlock:'魔契师',wizard:'法师'
  }));
  function readingOrder(ids){
    const classNames=new Map();
    function className(r){
      if(classNames.has(r.id))return classNames.get(r.id);
      let parent=r.parent_id||r.nativeParent;
      const sub=ids.get(parent);
      if(sub?.kind==='subclass')parent=sub.parent_id||sub.nativeParent;
      // Keep one row per spell, under the first listed class. The text also covers
      // classes with no independent entry in the selected packs.
      if(r.kind==='spell')parent=r.classes?.[0];
      const name=String(r.fields.职业||'').split(/[、,，]/,1)[0].trim()||ids.get(parent)?.zh||baseNames.get(parent?.split(':')[1])||'';
      classNames.set(r.id,name);
      return name;
    }
    const byClass=(a,b)=>collate.compare(className(a),className(b));
    const bySource=(a,b)=>rank(a)-rank(b)||byName(a,b);
    const byLevel=(a,b)=>(a.level??0)-(b.level??0);
    const byClassThenSource=(a,b)=>byClass(a,b)||bySource(a,b);
    const orders={
      spell:(a,b)=>byLevel(a,b)||byClassThenSource(a,b),
      subclass:byClassThenSource,
      option:byClassThenSource,
      item:(a,b)=>byRarity(a.fields.稀有度,b.fields.稀有度)||bySource(a,b),
      feat:(a,b)=>byFeatGroup(a.fields.分组,b.fields.分组)||bySource(a,b),
      background:(a,b)=>rank(a)-rank(b)||collate.compare(a.book,b.book)||byName(a,b)
    };
    const all=(a,b)=>rank(a)-rank(b)||categoryIndex.get(a.kind)-categoryIndex.get(b.kind)||
      (orders[a.kind]||byName)(a,b);
    function orderFor(kind,classId){
      if(!kind)return all;
      if(kind==='spell'&&classId)return (a,b)=>byLevel(a,b)||bySource(a,b);
      return orders[kind]||bySource;
    }
    function related(a,b){
      if(a.kind==='spell'&&b.kind==='spell')return byLevel(a,b)||bySource(a,b);
      return rank(a)-rank(b)||byLevel(a,b)||byName(a,b);
    }
    return {orderFor,related,className};
  }
  function validate(pack,remote) {
    const invalid = () => {throw new Error('请选择“林间规则包.json”格式的完整 v2 规则包。')};
    if(pack?.schema!=='dnd-local-rules'||pack.version!==2||!Array.isArray(pack.records)||(!remote&&!pack.records.length))invalid();
    const ids = new Map();
    for(const r of pack.records){
      if(!plain(r)||!labels.has(r.kind)||!isText(r.id)||!/^[-a-z0-9]+:[-a-z0-9:]+$/.test(r.id)||ids.has(r.id)||
        ![r.zh,r.en,r.category,r.book,r.edition,r.source_group,r.method].every(isText)||!r.zh||(!remote&&(!isText(r.body)||!r.body))||
        (r.pack!==undefined&&!allPacks.includes(r.pack))||
        !plain(r.fields)||!Object.values(r.fields).every(x=>isText(x)||Number.isFinite(x)))invalid();
      for(const arr of [r.classes,r.aliases,r.warnings]){
        if(arr!==undefined && (!Array.isArray(arr)||!arr.every(isText)))invalid();
      }
      if(r.level!=null && (!Number.isInteger(r.level)||r.level<0||r.level>20))invalid();
      if(r.kind==='spell'&&(!Number.isInteger(r.level)||r.level>9||!Object.hasOwn(school,r.fields.学派)))invalid();
      if(r.kind==='class'&& !/^d(6|8|10|12)$/.test(r.fields.生命骰))invalid();
      if(r.slots && (!plain(r.slots)||!Object.values(r.slots).every(a=>Array.isArray(a)&&a.length<=9&&a.every(n=>Number.isInteger(n)&&n>=0&&n<=20))))invalid();
      if(r.armor && (!Number.isInteger(r.armor.armor_base)||!['加值','上限2','敏捷','固定'].includes(r.armor.dex_mode)))invalid();
      ids.set(r.id,r);
    }
    for(const r of ids.values()){
      if(r.parent_id && !ids.has(r.parent_id)&&!remote)invalid();
      if(!remote&&r.classes?.some(id=>ids.get(id)?.kind!=='class'))invalid();
      if(r.kind==='subclass'&&ids.get(r.parent_id)?.kind!=='class'&&!remote)invalid();
    }
    return ids;
  }
  function armorClass(r,dex){
    const a=r.armor;
    if(!a || a.dex_mode==='加值')return null;
    if(a.dex_mode==='固定')return a.armor_base;
    if(!Number.isFinite(dex))return null;
    return a.armor_base+(a.dex_mode==='上限2'?Math.min(dex,2):dex);
  }
  function spell(r){
    const f=r.fields;
    const header=[f.施法时间&&'施法时间　'+f.施法时间,f.施法距离&&'距离　'+f.施法距离,f.施法成分&&'成分　'+f.施法成分].filter(Boolean).join('\n');
    return {local:true,id:oldId(r),name:r.zh,englishName:r.en,ruleset:r.edition,source:r.book,
      sourceType:r.source_group,level:r.level,school:school[f.学派],duration:f.持续时间,
      components:{verbal:f.言语==='V',somatic:f.姿势==='S',material:String(f.材料).startsWith('M')},
      concentration:f.专注==='√',ritual:f.仪式==='√',description:[header,r.body].filter(Boolean).join('\n\n')};
  }
  function summon(r){
    const f=r.fields;
    const stats={};
    ['STR','DEX','CON','INT','WIS','CHA'].forEach((k,i)=>{
      const n=Number(f[abilities[i]]);
      if(Number.isInteger(n)&&n>0&&n<=30){
        const mod=Math.floor((n-10)/2);
        stats[k]={score:String(n),mod:mod>=0?'+'+mod:String(mod)};
      }
    });
    const split=r.body.search(/(?:^|\n)动作\s*(?:Actions?)?\s*(?:\n|$)/i);
    return {name:r.zh,hpCurrent:f.生命值||'',hpMax:f.生命值||'',ac:f.护甲等级,speed:f.速度,abilities:stats,
      features:split<0?r.body:r.body.slice(0,split),actions:split<0?'':r.body.slice(split).trim()};
  }
  function build(pack,{selected=allPacks,remote=false}={}) {
    const source=validate(pack,remote), ids=new Map(),children=new Map(),search=new Map(),featureById=new Map();
    for(const r of source.values()){
      if(selected.includes(r.pack||r.edition))ids.set(r.id,{...r});
    }
    // Keep third-party options usable when only the other edition of a base class is enabled.
    const activeClass=id=>ids.has(id)?id:[id.replace(/:2014$/,''),id+':2014'].find(s=>ids.has(s));
    for(const r of ids.values()){
      if(r.pack==='third'){
        if(r.parent_id?.startsWith('class:')&&!ids.has(r.parent_id)){
          r.nativeParent=r.parent_id;
          r.parent_id=activeClass(r.parent_id);
        }
        if(r.classes)r.classes=r.classes.map(activeClass).filter(Boolean);
      }
    }
    const {orderFor,related,className}=readingOrder(ids);
    const rows=[...ids.values()].sort((a,b)=>rank(a)-rank(b)||byName(a,b));
    const params='?packs='+selected.join(',');
    async function read(r){
      if(r.body)return r;
      if(!remote||ids.get(r.id)!==r)throw new Error('该词条不在当前规则包中');
      const response=await fetch('/api/rules/read/'+r.id+params);
      if(!response.ok)throw new Error('未能读取规则正文');
      const {body}=await response.json();
      if(!body)throw new Error('未能读取规则正文');
      r.body=body;
      return r;
    }
    for(const r of rows){
      if(r.parent_id){
        if(!children.has(r.parent_id))children.set(r.parent_id,[]);
        children.get(r.parent_id).push(r);
      }
      if(r.kind==='feature'||r.kind==='subfeature')featureById.set(oldId(r),r);
      search.set(r,[r.zh,r.en,...(r.aliases||[])].map(key));
    }
    const classes=rows.filter(r=>r.kind==='class').map(r=>({...info(r),hit_die:Number(r.fields.生命骰.slice(1)),casting_ability:r.fields.施法属性||''}));
    const subclassParent=new Map(rows.filter(r=>r.kind==='subclass'&&ids.has(r.parent_id)).map(r=>[oldId(r),oldId(ids.get(r.parent_id))]));
    function resolveClass(input,alias,chosen,sub){
      const options=classes.filter(c=>c.id===alias||c.id===alias+':2014'||[c.name,c.english_name].some(s=>key(s)===key(input)));
      return options.find(c=>c.id===chosen)||options.find(c=>c.id===subclassParent.get(sub))||options.find(c=>c.ruleset==='2024')||options[0];
    }
    const feature=r=>({id:oldId(r),name:r.zh,level:r.level,description:r.body,
      uses:r.fields.使用次数||'',uses_by_level:r.fields.分级使用次数||''});
    function catalog(id,loaded=false){
      if(!id)return {classes};
      const kids=children.get('class:'+id)||[];
      const subs=kids.filter(r=>r.kind==='subclass');
      if(remote&&!loaded){
        const roots=new Set(['class:'+id,...subs.map(s=>s.nativeParent).filter(Boolean)]);
        return Promise.all([...roots].map(async root=>{
          const response=await fetch('/api/rules/features/'+root+params);
          if(!response.ok)throw new Error('职业特性暂不可用');
          for(const {entry_id,body} of await response.json()){
            if(ids.has(entry_id))ids.get(entry_id).body=body;
          }
        })).then(()=>{
          const result=catalog(id,true);
          if([...result.features,...result.subclassFeatures].some(f=>!f.description))throw new Error('职业资料不完整');
          return result;
        });
      }
      return {subclasses:subs.map(info),features:kids.filter(r=>r.kind==='feature').map(feature).sort((a,b)=>a.level-b.level),
        subclassFeatures:subs.flatMap(s=>(children.get(s.id)||[]).filter(r=>r.kind==='subfeature').map(r=>({...feature(r),subclass_id:oldId(s)}))).sort((a,b)=>a.level-b.level)};
    }
    function keepFeature(card){
      const r=featureById.get(card.dataset.ruleFeature);
      if(!r)return true;
      const get=k=>card.querySelector('[data-feature-field="'+k+'"]').value;
      const names=[r.zh,r.zh+r.en].map(key);
      return !names.includes(key(get('name')))||get('description').replace(/\s/g,'')!==r.body.replace(/\s/g,'');
    }
    function find(query,{kind='',edition='',source='',classId='',level='',full=false}={}){
      const words=query.trim().split(/\s+/).map(key).filter(Boolean);
      const q=key(query), groups=[[],[],[],[]];
      for(const r of rows){
        if((kind&&kind!==r.kind)||(edition&&edition!==r.edition)||(source&&source!==r.source_group)||
          (level!==''&&Number(level)!==r.level)||(classId&&!r.classes?.includes(classId)))continue;
        const names=search.get(r);
        let score=0;
        if(q&&!names.includes(q)){
          if(names.some(n=>n.startsWith(q)))score=1;
          else if(names.some(n=>n.includes(q)))score=2;
          else{
            const extra=key([r.book,r.category,labels.get(r.kind),ids.get(r.parent_id)?.zh,...Object.values(r.fields)].join(' '));
            if(!words.every(w=>names.some(n=>n.includes(w))||extra.includes(w)||(full&&key(r.body).includes(w))))continue;
            score=3;
          }
        }
        groups[score].push(r);
      }
      return groups.flat().sort(q?(a,b)=>rank(a)-rank(b):orderFor(kind,classId));
    }
    function spells(q){
      const term=key(q);
      if(!term)return [];
      const groups=[[],[],[],[]];
      const ordered=n=>{let at=0;for(const c of term){at=n.indexOf(c,at)+1;if(!at)return false}return true};
      for(const r of rows){
        if(r.kind!=='spell')continue;
        const ns=search.get(r);
        const rank=ns.includes(term)?0:ns.some(n=>n.startsWith(term))?1:ns.some(n=>n.includes(term))?2:ns.some(ordered)?3:-1;
        if(rank!==-1)groups[rank].push(r);
      }
      return groups.flat().sort((a,b)=>rank(a)-rank(b)).slice(0,12).map(r=>r.body?spell(r):{...info(r),englishName:r.en,level:r.level,lookupId:r.id});
    }
    return {ids,rows,classes,children,catalog,resolveClass,keepFeature,spells,find,read,remote,orderFor,related,className,
      hasFeature:id=>featureById.has(id),hasSubclass:id=>subclassParent.has(id)};
  }
  return {build,armorClass,summon,spell,oldId,labels,rank,collate,byFeatGroup,byRarity};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=RuleLibrary;

if(typeof document!=='undefined'&&document.querySelector('#core .identity')&&!document.documentElement.classList.contains('view-only')&&!document.querySelector('#save-static')){
  (() => {
    const make=(tag,value='',style='')=>{
      const el=document.createElement(tag);
      el.textContent=value;
      el.className=style;
      if(tag==='button')el.type='button';
      return el;
    };
    const trigger=make('button','规则书');
    trigger.id='open-rule-library';
    trigger.setAttribute('aria-haspopup','dialog');
    const toolbar=document.querySelector('.toolbar');
    toolbar.insertBefore(trigger,toolbar.querySelector('#share-card'));
    const dialog=make('dialog');
    dialog.id='rule-library';
    dialog.setAttribute('aria-labelledby','rl-title');
    dialog.innerHTML=`
      <header><div><h2 id="rl-title">林间规则书</h2><small id="rl-summary"></small></div>
        <button type="button" id="rl-change">本地文件</button><button type="button" id="rl-close" aria-label="关闭规则书">关闭</button>
      </header>
      <input id="rl-file" type="file" hidden accept=".json,application/json">
      <p id="rl-error" role="alert" hidden></p>
      <section id="rl-start">
        <h3>从本机载入规则包</h3>
        <p>选择整理包中的「林间规则包.json」。可查询职业、法术和装备，选好条目后再填到角色卡上。</p>
        <p>规则包只在当前页面使用，刷新后需要重新载入。保存角色卡时，已选内容会随卡保存。</p>
        <button type="button" class="rl-primary" id="rl-load">选择本地文件</button>
      </section>
      <section id="rl-browser" hidden>
        <div id="rl-filters">
          <input type="search" id="rl-query" data-save-skip autocomplete="off" placeholder="搜索中英文名、职业或书目" aria-label="搜索规则">
          <select id="rl-kind" aria-label="分类"></select>
          <button type="button" id="rl-filter" aria-haspopup="dialog">筛选条件</button>
          <label><input id="rl-full" data-save-skip type="checkbox"> 搜正文</label><button type="button" id="rl-reset">重置</button>
        </div>
        <div id="rl-row"><span id="rl-count" role="status"></span>
          <button type="button" id="rl-current">当前职业</button>
        </div>
        <div id="rl-panels"><div id="rl-list" aria-label="搜索结果"></div><article id="rl-info"></article></div>
      </section>`;
    document.body.append(dialog);
    const $=id=>dialog.querySelector('#rl-'+id);
    const browse=$('browser'),panel=$('info'),list=$('list'),query=$('query'),kind=$('kind'),full=$('full');
    let where={};
    let lib=null,results=[],shown=0,active=null,timer,returnFocus;
    const wide=matchMedia('(min-width:721px)');
    const display=n=>n.toLocaleString('en-US');
    function failure(message){$('error').hidden=!message;$('error').textContent=message}
    let localFile=null,requestVersion=0;
    const packCache=new Map();
    const picker=make('fieldset');
    picker.id='resource-packs';
    picker.innerHTML='<legend>资源包</legend><div class="packs-options">'+
      '<label><input type="checkbox" data-save-skip value="2014"><b>DND2014</b><small>玩家手册与 5e 官方扩展</small></label>'+
      '<label><input type="checkbox" data-save-skip value="2024"><b>DND2024</b><small>玩家手册与 5r 官方扩展</small></label>'+
      '<label><input type="checkbox" data-save-skip value="third"><b>第三方资源</b><small>第三方、测试与其他资料</small></label></div>'+
      '<div class="packs-state"><span role="status"></span><button type="button" hidden>重新加载</button></div>';
    const packStatus=picker.querySelector('[role=status]'),retry=picker.querySelector('button');
    const switches=[...picker.querySelectorAll('input')];
    const identity=document.querySelector('#core .identity');
    identity.before(picker);
    const origins=[];
    for(const [fieldName,kindName,title] of [['race','species','种族'],['background','background','背景']]){
      const input=identity.querySelector('[data-field="identity.'+fieldName+'"]');
      const wrapper=input.closest('.field');
      const menu=make('ul','','spell-matches');
      menu.setAttribute('aria-label',title+'建议');
      menu.hidden=true;
      wrapper.append(menu);
      origins.push(menu);
      function suggest(){
        if(!lib||document.activeElement!==input._richEditor)return;
        const needle=catalogKey(input.value);
        const choices=lib.rows.filter(r=>r.kind===kindName&&
          [r.zh,r.en,...(r.aliases||[])].some(text=>catalogKey(text).includes(needle)));
        catalogSuggestions(input,choices.map(r=>({name:r.zh,english_name:r.en,source:r.book,ruleset:r.edition})),choice=>fillCatalogInput(input,choice.name));
      }
      input._richEditor.addEventListener('focus',suggest);
      input.addEventListener('input',event=>{if(!event.isComposing)suggest()});
      wrapper.addEventListener('focusout',event=>{if(!wrapper.contains(event.relatedTarget))menu.hidden=true});
    }
    function install(pack,remote=false){
      const next=RuleLibrary.build(pack,{selected:resourcePacks,remote});
      clearSpellMatches();
      classSyncVersion++;
      clearTimeout(classSyncTimer);
      catalogCache.clear();
      localRuleLibrary=lib=next;
      classCatalog=lib.classes;
      catalogActive=true;
      failure('');
      const label=(remote?'在线':'本地')+' · '+display(lib.rows.length)+' 个词条';
      $('summary').textContent=label;
      packStatus.textContent=resourcePacks.length?label+'　已有角色记录会保留':'未选择资源包，仍可手动填写';
      full.parentElement.hidden=remote;
      $('start').hidden=true;
      $('change').hidden=browse.hidden=false;
      trigger.textContent='规则书';
      const opts=(select,label,values)=>{
        select.replaceChildren(new Option(label,''));
        for(const [key,text] of values)select.add(new Option(text,key));
      };
      const available=new Set(lib.rows.map(r=>r.kind));
      opts(kind,'全部词条',[...RuleLibrary.labels].filter(([k])=>available.has(k)));
      // Loading a package only changes the lookup provider. No writes to the card here.
      reset(false);
      if(classEdited)scheduleClassRules();
    }
    async function load(){
      const version=++requestVersion;
      switches.forEach(el=>el.checked=resourcePacks.includes(el.value));
      classSyncVersion++;clearTimeout(classSyncTimer);catalogActive=false;
      clearSpellMatches();classCatalog=[];catalogCache.clear();localRuleLibrary=lib=null;
      for(const menu of origins){menu.hidden=true;menu.replaceChildren()}
      for(const el of [classInput,subclassInput])el.closest('.field').querySelector('ul').hidden=true;
      retry.hidden=true;trigger.disabled=true;packStatus.textContent='正在读取所选资源包…';
      if(dialog.open)dialog.close();
      try{
        if(localFile){install(localFile);return}
        if(!/^https?:$/.test(location.protocol)){
          packStatus.textContent='打开规则书可载入本地规则包';return;
        }
        const packs=await Promise.all(resourcePacks.map(id=>{
          if(!packCache.has(id)){
            packCache.set(id,fetch('/api/rules/pack/'+id).then(r=>{
              if(!r.ok)throw new Error('无法读取资源包');
              return r.json();
            }).catch(e=>{packCache.delete(id);throw e}));
          }
          return packCache.get(id);
        }));
        if(version!==requestVersion)return;
        install({schema:'dnd-local-rules',version:2,records:packs.flat()},true);
      }catch{
        if(version!==requestVersion)return;
        packStatus.textContent='资源包暂不可用，已保留原记录，可继续手填';
        retry.hidden=false;browse.hidden=true;$('start').hidden=false;
      }finally{
        if(version===requestVersion){
          trigger.disabled=false;
          if(lib&&document.activeElement===classInput._richEditor)showClassSuggestions();
        }
      }
    }
    window.resourceSelection={restore:load};
    retry.onclick=load;
    picker.onchange=()=>{
      resourcePacks=switches.filter(el=>el.checked).map(el=>el.value);
      load();scheduleStaticSave();
    };
    function newFile(){ $('file').value='';$('file').click() }
    $('file').onchange=async()=>{
      const f=$('file').files[0];if(!f)return;
      try{
        if(f.size>40*1024*1024)throw new Error();
        const pack=JSON.parse(await f.text());
        install(pack);localFile=pack;
        query.focus();
      }catch{failure('文件无法读取。请选择完整的 v2 林间规则包 JSON，当前数据已保留。')}
    };
    $('change').onclick=$('load').onclick=newFile;
    $('change').hidden=true;
    $('close').onclick=()=>dialog.close();
    function back(){
      dialog.classList.remove('rl-detail');
      if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});
    }
    dialog.oncancel=e=>{if(!wide.matches&&dialog.classList.contains('rl-detail')){e.preventDefault();back()}};
    for(const type of ['input','change'])dialog.addEventListener(type,e=>e.stopPropagation());
    const notice=document.getElementById('toast');
    dialog.onclose=()=>{
      toolbar.after(notice);
      document.body.classList.remove('rl-open');back();
    };
    trigger.onclick=()=>{
      if(document.querySelector('.sheet').inert)return;
      // Keep card feedback (including save failures) inside the active modal.
      dialog.append(notice);
      dialog.showModal();document.body.classList.add('rl-open');
      if(lib){refresh();query.focus()}else $('load').focus();
    };
    const field=key=>document.querySelector('[data-field="'+key+'"]');
    function write(control,value){
      control.value=value;restoreRichEditor(control);control.dispatchEvent(new Event('input',{bubbles:true}));
    }
    function done(msg){updateDerived();scheduleStaticSave();toast(msg)}
    const meta=r=>[RuleLibrary.labels.get(r.kind),r.level==null?'':r.kind==='spell'?spellLevelLabel(r.level):r.level+' 级',lib.ids.get(r.parent_id)?.zh,r.book,r.edition].filter(Boolean).join(' · ');
    function actions(r,bar){
      const button=(text,apply)=>{
        const el=make('button',text,bar.children.length?'':'rl-primary');
        el.onclick=()=>{if(!document.querySelector('.sheet').inert)apply()};
        bar.append(el);
        return el;
      };
      const f=r.fields;
      if(r.kind==='spell')button('填入法术表单',()=>{openSpellForm();pickRuleSpell(RuleLibrary.spell(r))});
      if(r.kind==='class'||(r.kind==='subclass'&&lib.ids.has(r.parent_id))){
        const clazz=r.kind==='class'?r:lib.ids.get(r.parent_id);
        const isCurrent=()=>classEntry()?.id===RuleLibrary.oldId(clazz);
        let slotButton;
        button(r.kind==='class'?'选用此职业':'选用此子职业',()=>{
          const switched=!isCurrent();
          const target=r.kind==='subclass'?r.zh:switched?'':subclassInput.value;
          if((switched&&(classInput.value||subclassInput.value)||subclassInput.value&&subclassInput.value!==target)
              &&!confirm('将更换职业或子职业，并按当前等级更新关联特性。已手写的条目会保留，继续吗？'))return;
          localClassKey=RuleLibrary.oldId(clazz);
          selectedSubclassId=r.kind==='subclass'?RuleLibrary.oldId(r):switched?'':selectedSubclassId;
          write(classInput,clazz.zh);write(subclassInput,target);
          document.querySelector('#class-matches').hidden=true;
          $('current').hidden=!classEntry();
          if(slotButton)slotButton.hidden=!isCurrent();
          done(characterLevel()?'已选择 '+r.zh:'已选择 '+r.zh+'，请填写等级');
        });
        const slots=clazz.slots?.[characterLevel()];
        if(slots){
          const label=slots.map((v,i)=>v?i+1+'环 × '+v:'').filter(Boolean).join('，');
          if(label)slotButton=button('填入当前等级法术位',()=>{
            if(!confirm('按 '+clazz.zh+' '+characterLevel()+' 级的单职业表设置法术位？\n'+label+'\n将替换九个环阶的数量，并保留仍有效的已用标记。'))return;
            const saved=collectSpellSlots();
            for(let i=1;i<=9;i++)saved[i].count=String(slots[i-1]||0);
            restoreSpellSlots(saved);done('已更新法术位');
          });
          if(slotButton)slotButton.hidden=!isCurrent();
        }
      }
      if(['feat','option','gift','lore','feature','subfeature','species','background'].includes(r.kind)){
        const cat=RuleImport.group(r.kind);
        button('加入'+({race:'种族特质',classFeatures:'职业特性',other:'其他特性'})[cat],()=>{
          const exists=[...document.querySelectorAll('#feature-list-'+cat+' [data-feature-field=name]')].some(el=>el.value===r.zh);
          if(exists&&!confirm('已有同名条目，仍要新增一条吗？'))return;
          createFeatureEntry(cat,RuleImport.feature(r,characterLevel()));
          done('已添加 '+r.zh);
        });
        if(r.kind==='species'||r.kind==='background'){
          const part=r.kind==='species'?'种族':'背景';
          button('填入'+part+'名称',()=>{
            const input=field('identity.'+(r.kind==='species'?'race':'background'));
            if(input.value&&!confirm('将原'+part+'改为“'+r.zh+'”吗？'))return;
            write(input,r.zh);done('已填写'+part);
          });
        }
      }
      if(r.kind==='monster')button('添加为召唤物',()=>{createSummonCard({...RuleLibrary.summon(r),creator:'rulebook',ruleId:r.id});done('已添加 '+r.zh)});
      if(['item','weapon','armor'].includes(r.kind)){
        button('加入背包',()=>{
          createInventoryEntry(RuleImport.item(r));
          done('已将「'+r.zh+'」加入背包');
        });
        if(r.kind==='weapon')button('填入空白攻击栏',()=>{
          const tr=[...document.querySelectorAll('[data-attack-row]')].find(row=>[...row.querySelectorAll('input')].every(x=>!x.value.trim()))||addAttackRow();
          tr.dataset.creator='rulebook';tr.dataset.ruleId=r.id;
          const inputs=tr.querySelectorAll('input');
          write(inputs[0],r.zh);write(inputs[2],f.伤害);write(inputs[3],[f.词条,f.精通].filter(Boolean).join(' · '));
          done('已填写武器，请核对攻击加值');
        });
        const ac=RuleLibrary.armorClass(r,abilityMod('dex'));
        if(ac!==null)button('套用基础 AC '+ac,()=>{
          const input=field('combat.armorClass');
          if(!confirm('按护甲和当前敏捷计算为 '+ac+'，未计盾牌和其他加值。将替换当前 AC，后续调整敏捷需重新套用。继续吗？'))return;
          write(input,ac);done('基础 AC 已更新');
        });
      }
    }
    function show(r,open=false){
      active=r;panel.replaceChildren();panel.scrollTop=0;
      for(const el of list.querySelectorAll('[data-id]'))el.setAttribute('aria-current',String(el.dataset.id===r?.id));
      if(!r){panel.append(make('p','没有匹配的词条，试试调整筛选条件。'));return}
      const prev=make('button','‹ 返回结果','rl-back');prev.onclick=back;
      panel.append(prev,make('small',meta(r)),make('h3',r.zh));
      if(r.en)panel.append(make('em',r.en));
      if(open){
        dialog.classList.add('rl-detail');
        if(!wide.matches)prev.focus({preventScroll:true});
      }
      if(!r.body){
        const current=lib;
        const pending=make('p','正在读取词条…');
        panel.append(pending);
        if(open||wide.matches)current.read(r).then(()=>{
          if(current===lib&&active===r&&pending.isConnected)show(r,open);
        }).catch(()=>{pending.textContent='正文读取失败，请重新选择该词条。'});
        return;
      }
      const bar=make('div','','rl-actions');actions(r,bar);panel.append(bar);
      if(lib.remote){
        if(RuleImport.eligible(r.kind)){
          const mark=make('button');
          const refreshMark=()=>{
            const marked=RuleImport.marks().has(r.id);
            mark.textContent=marked?'✓ 已标记':'＋ 标记';
            mark.setAttribute('aria-pressed',String(marked));
          };
          mark.onclick=()=>{RuleImport.toggle(r.id);refreshMark()};
          mark.id='rl-mark';mark.refreshMark=refreshMark;
          refreshMark();bar.append(mark);
        }
        const link=make('a','在规则书中打开 ↗');
        link.href='rules.html#'+new URLSearchParams({packs:resourcePacks.join(','),entry:r.id});
        link.target='_blank';link.rel='noopener noreferrer';
        bar.append(link);
      }
      if(r.warnings)panel.append(make('p',r.warnings.join('\n'),'rl-note'));
      const facts=make('div','','rl-facts');
      for(const [name,value] of Object.entries(r.fields)){
        const fact=make('div');fact.append(make('small',name),make('b',String(value)));facts.append(fact);
      }
      if(facts.children.length)panel.append(facts);
      if(lib.ids.has(r.parent_id)){
        const par=lib.ids.get(r.parent_id);
        const jump=make('button','所属　'+par.zh,'rl-link');jump.onclick=()=>show(par,true);panel.append(jump);
      }
      const kids=lib.children.get(r.id);
      if(kids){
        const items=make('details');items.open=true;
        items.append(make('summary','相关条目 · '+kids.length));
        for(const child of [...kids].sort(lib.related)){
          const link=make('button',(child.level?child.level+' 级　':'')+child.zh,'rl-link');
          link.onclick=()=>show(child,true);
          items.append(link);
        }
        panel.append(items);
      }
      panel.append(make('div',r.body,'rl-body'));
    }
    function batch(){
      $('more')?.remove();
      const end=Math.min(results.length,shown+45);
      for(;shown<end;shown++){
        const r=results[shown];
        const el=make('button');el.dataset.id=r.id;
        el.append(make('b',r.zh),make('small',meta(r)));
        el.setAttribute('aria-current',String(active===r));
        el.onclick=()=>{returnFocus=el;show(r,true)};
        list.append(el);
      }
      if(shown<results.length){
        const more=make('button','显示更多');more.id='rl-more';more.onclick=batch;list.append(more);
      }
    }
    function refresh(){
      if(!lib)return;
      failure('');dialog.classList.remove('rl-detail');
      $('current').hidden=!classEntry();
      const groups=RuleFilters.model(lib,kind.value,RuleLibrary);
      where=RuleFilters.normalize(groups,where);
      const rows=lib.find(query.value,{kind:kind.value,full:full.checked});
      if(kind.value==='spell'&&!query.value.trim()&&where.caster?.length===1)rows.sort(lib.orderFor('spell',true));
      results=rows.filter(RuleFilters.match(groups,where));
      const active=Object.keys(where).length;
      $('filter').textContent=active?'筛选 · '+active:'筛选条件';
      $('filter').disabled=!groups.length;
      $('filter').onclick=()=>RuleFilters.open({groups,values:where,rows,title:RuleLibrary.labels.get(kind.value)||'全部词条',
        apply:values=>{where=values;refresh()}});
      $('count').textContent=display(results.length)+' 条结果';
      list.replaceChildren();shown=0;list.scrollTop=0;
      if(!results.length)list.append(make('p','没有匹配结果，请调整筛选条件。'));
      batch();show(results[0]);
    }
    function reset(render=true){
      query.value=kind.value='';where={};
      full.checked=false;if(render)refresh();
    }
    $('reset').onclick=reset;
    const marked=make('button');marked.id='rl-marked';
    function refreshMarks(){
      marked.textContent='已标记 '+RuleImport.marks().size+' ↗';
      $('mark')?.refreshMark();
    }
    marked.title='在规则书中选择角色并批量添加';
    marked.onclick=()=>window.open('rules.html?marks=1','_blank','noopener,noreferrer');
    $('current').before(marked);
    window.addEventListener('rule-marks-changed',refreshMarks);
    window.addEventListener('storage',e=>{if(e.key===RuleImport.key||!e.key)refreshMarks()});
    refreshMarks();
    $('current').onclick=()=>{
      const c=classEntry();if(!c)return;
      reset(false);kind.value='class';query.value=c.name;where={edition:[c.ruleset]};refresh();
      show(lib.ids.get('class:'+c.id),true);
    };
    query.oninput=()=>{clearTimeout(timer);timer=setTimeout(refresh,full.checked?280:85)};
    kind.onchange=()=>{where=RuleFilters.shared(where);refresh()};
    full.onchange=refresh;
    const embedded=document.querySelector('#local-rule-data');
    if(embedded)localFile=JSON.parse(embedded.textContent);
    load();
  })();
}
