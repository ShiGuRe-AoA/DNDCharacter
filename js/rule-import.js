'use strict';

// Rule IDs are the only data shared between the two marking interfaces.
// Keep the actual import independent of the DOM and of the selected repository.
const RuleImport=(()=>{
  const formulas=typeof module!=='undefined'&&module.exports?require('./sheet-formulas.js'):SheetFormulas;
  const key='dnd.rulebook.marks.v1';
  const targets={
    class:'职业',subclass:'子职业',spell:'法术书',feature:'职业特性',subfeature:'职业特性',option:'职业特性',
    feat:'专长与其他特性',background:'背景及其他特性',species:'种族与种族特质',
    weapon:'背包物品',armor:'背包物品',item:'背包物品'
  };
  const single=['class','subclass','species','background'];
  const eligible=kind=>Object.hasOwn(targets,kind);
  const oldId=id=>id.slice(id.indexOf(':')+1);
  const group=kind=>kind==='species'?'race':['feature','subfeature','option'].includes(kind)?'classFeatures':'other';
  const itemKinds={weapon:'武器',armor:'护甲',item:'魔法物品'};
  const clean=v=>String(v??'').trim();
  function item(r){
    const f=r.fields;
    const meta=r.kind==='item'?[f.类别,f.稀有度,f.同调==='是'?'需同调':'',f.同调条件].filter(Boolean).join(' · '):'';
    return {ruleId:r.id,kind:itemKinds[r.kind],name:r.zh,quantity:1,source:r.book,
      description:[meta,r.body].filter(Boolean).join('\n'),open:false};
  }
  function feature(r,level){
    const f=r.fields;
    const uses=String(f.分级使用次数||'').split(';').map(v=>v.split(':')).filter(([at,n])=>n&&Number(at)<=Number(level));
    return {ruleId:r.id,name:r.zh,maxUses:uses.at(-1)?.[1]||f.使用次数||'',description:r.body,open:false};
  }
  function spell(r,library){
    const s=library.spell(r);
    return {name:s.name,school:s.school,components:s.components,ritual:s.ritual,concentration:s.concentration,
      duration:s.duration||'',description:s.description,prepared:false,alwaysPrepared:false,
      ruleRef:{id:s.id,ruleset:s.ruleset,source:s.source,sourceType:s.sourceType}};
  }
  function plan(original,records,index,library){
    const {ids,children}=index;
    if(!original?.sheetId||original.schema!=='dnd-character-sheet'||original.version!==9||!original.identity)
      throw Error('请先在角色编辑页打开并保存这张旧版角色卡。');
    if(!records.length||records.some(r=>!r||!eligible(r.kind)))throw Error('部分标记无法读取，请检查标记列表。');
    const card=structuredClone(original),identity=card.identity;
    const changes=[],warnings=[],skipped=[],added=[],required=new Set(records);
    const format=card.formattedText??={};
    const packs=new Set(identity.resourcePacks||['2024']);
    const previous=new Set(packs);
    for(const kind of single){
      if(records.filter(r=>r.kind===kind).length>1)throw Error('角色卡只能填写一个'+library.labels.get(kind)+'，请在标记列表中保留一项。');
    }
    const get=kind=>records.find(r=>r.kind===kind);
    const sub=get('subclass');
    let base=get('class');
    const oldClass=clean(identity.className??identity.classText);
    const oldSub=clean(identity.subclassName);
    if(sub){
      const parent=sub.parent_id||sub.nativeParent;
      const matches=id=>id===parent||(sub.pack==='third'&&id?.replace(/:2014$/,'')===parent?.replace(/:2014$/,''));
      if(base&&!matches(base.id))throw Error('职业和子职业不匹配，请检查职业与版本，或只保留子职业以自动带入所属职业。');
      if(!base){
        const current='class:'+identity.localClassKey;
        base=ids.get(matches(current)&&ids.has(current)?current:parent);
        if(!base)throw Error('未找到子职业对应的职业，请重新加载规则书。');
      }
    }
    function write(field,value,label){
      const prior=field==='className'?oldClass:clean(identity[field]);
      if(prior!==value){
        (prior?warnings:changes).push(label+'　'+(prior?prior+' → ':'')+(value||'清空'));
        delete format['identity.'+field];
      }
      identity[field]=value;
    }
    if(base){
      const id=oldId(base.id);
      const switched=oldClass!==base.zh||Boolean(identity.localClassKey&&identity.localClassKey!==id);
      if(oldClass===base.zh&&switched)warnings.push('职业来源将切换为《'+base.book+'》');
      if(identity.className===undefined&&!identity.level){
        const level=oldClass.match(/(\d{1,2})\s*级?$/);
        if(level)identity.level=level[1];
      }
      write('className',base.zh,'职业');
      identity.localClassKey=id;
      delete format['identity.classText'];
      if(sub||switched){
        write('subclassName',sub?.zh||'','子职业');
        identity.subclassId=sub?oldId(sub.id):'';
      }
      if((switched&&(oldClass||oldSub))||(sub&&oldSub&&oldSub!==sub.zh))
        warnings.push('按当前等级更新职业特性。保留手写条目、已修改的描述和手动导入的特性。');
      if(base.pack)packs.add(base.pack);
      if(sub?.pack)packs.add(sub.pack);
      identity.resourcePacks=['2014','2024','third'].filter(p=>packs.has(p));
      const extra=identity.resourcePacks.filter(p=>!previous.has(p)).map(p=>p==='third'?'第三方资源':'DND'+p);
      if(extra.length)warnings.push('为职业联动启用 '+extra.join('、'));
    }
    const pb=card.automation?.overrides?.['proficiency-bonus'];
    const {level}=formulas.resolve(card.abilities,identity.level,pb?.overridden?pb.value:null);
    if(base)identity.classText=[base.zh,level?level+'级':''].filter(Boolean).join(' ');
    function append(list,r,value,duplicate){
      if(!Array.isArray(list))throw Error('角色卡的条目格式异常，未修改存档。');
      if(list.some(duplicate)){skipped.push(r.zh);return}
      list.push(value);added.push(r.zh);
    }
    for(const r of records){
      if(r.kind==='class'||r.kind==='subclass')continue;
      if(r.kind==='species')write('race',r.zh,'种族');
      if(r.kind==='background')write('background',r.zh,'背景');
      if(r.kind==='spell'){
        const book=card.spellbook??={};book.spells??={};
        const record=spell(r,library);
        append(book.spells[r.level]??=[],r,record,x=>x.ruleRef?.id===record.ruleRef.id||
          (!x.ruleRef?.id&&clean(x.name)===r.zh));
      }else if(itemKinds[r.kind]){
        const resources=card.resources??={};
        append(resources.items??=[],r,item(r),x=>x.ruleId===r.id);
      }else{
        const entries=card.featureEntries??={};
        const list=entries[group(r.kind)]??=[];
        const automatic=list.find(x=>x.ruleFeature===oldId(r.id));
        if(automatic){automatic.ruleId=r.id;delete automatic.ruleFeature}
        append(list,r,feature(r,level),x=>x.ruleId===r.id||
          (!x.ruleId&&!x.ruleFeature&&clean(x.name)===r.zh));
      }
    }
    // Mirror the editor's level-based catalog on the saved copy. An explicit mark
    // is kept even below its normal level, and takes precedence over an auto entry.
    if(base&&level!==null){
      const parents=[base.id];
      if(identity.subclassId)parents.push('subclass:'+identity.subclassId);
      const eligible=parents.flatMap(id=>children.get(id)||[]).filter(r=>
        ['feature','subfeature'].includes(r.kind)&&r.level<=level&&packs.has(r.pack));
      const active=new Set(eligible.map(r=>oldId(r.id)));
      const entries=card.featureEntries??={};
      const list=entries.classFeatures??=[];
      const prior=original.identity;
      const priorClass=prior.localClassKey?'class:'+prior.localClassKey:null;
      const priorSub=prior.subclassId?'subclass:'+prior.subclassId:null;
      const changing=oldClass!==base.zh||(priorClass&&priorClass!==base.id)||oldSub!==clean(identity.subclassName);
      if(changing){
        entries.classFeatures=list.filter(x=>{
          if(!x.ruleFeature||active.has(x.ruleFeature))return true;
          const r=ids.get('feature:'+x.ruleFeature)||ids.get('subfeature:'+x.ruleFeature);
          if(!r||!(r.parent_id===priorClass||r.parent_id===priorSub||ids.get(r.parent_id)?.zh===oldClass))return true;
          required.add(r);
          if(!r.body)return true;
          if(clean(x.name)!==r.zh||clean(x.description)!==clean(r.body)){
            delete x.ruleFeature;return true;
          }
          return false;
        });
      }
      let count=0;
      for(const r of eligible.sort((a,b)=>a.level-b.level)){
        if(entries.classFeatures.some(x=>x.ruleId===r.id||x.ruleFeature===oldId(r.id)))continue;
        required.add(r);
        const value=feature(r,level);
        delete value.ruleId;value.ruleFeature=oldId(r.id);
        entries.classFeatures.push(value);count++;
      }
      if(count)changes.push('按 '+level+' 级补入 '+count+' 项职业特性');
    }else if(base)changes.push('等级未填写或无效，填写等级后可同步职业特性。');
    if(added.length)changes.push('从标记新增 '+added.length+' 个条目');
    if(base&&!changes.length&&!warnings.length)changes.push('保留当前职业与子职业');
    if(skipped.length)changes.push('已有 '+skipped.length+' 项，保留原内容和数量');
    return {card,changes,warnings,skipped,added,required:[...required]};
  }

  let memory=new Set(),memoryOnly=false;
  function marks(){
    if(memoryOnly)return new Set(memory);
    try{
      const values=JSON.parse(localStorage.getItem(key)||'[]');
      if(Array.isArray(values))memory=new Set(values.filter(id=>typeof id==='string'&&eligible(id.split(':')[0])));
    }catch{}
    return new Set(memory);
  }
  function store(values){
    memory=new Set(values);
    try{localStorage.setItem(key,JSON.stringify([...memory]));memoryOnly=false}catch{memoryOnly=true}
    window.dispatchEvent(new Event('rule-marks-changed'));
  }
  function toggle(id){
    const values=marks();
    if(values.has(id))values.delete(id);else values.add(id);
    store(values);
  }
  function remove(ids){
    const values=marks();
    for(const id of ids)values.delete(id);
    store(values);
  }
  return {key,targets,eligible,item,group,feature,plan,marks,toggle,remove};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=RuleImport;
