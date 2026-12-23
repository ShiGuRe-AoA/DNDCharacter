import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import bridge from '../js/rule-import.js';
import library from '../js/rules-library.js';
import worker from '../worker.mjs';

const row=(id,zh,extra={})=>({id,zh,kind:id.split(':')[0],en:'',category:'',body:zh+'正文',pack:'2024',
  priority:0,book:'测试手册',edition:'2024',fields:{},source_group:'核心规则',method:'测试',...extra});
const druid=row('class:druid','德鲁伊',{fields:{生命骰:'d8'}});
const fighter=row('class:fighter','战士',{fields:{生命骰:'d10'}});
const moon=row('subclass:moon','月亮结社',{parent_id:druid.id});
const shape=row('feature:shape','荒野变形',{level:2,parent_id:druid.id,fields:{分级使用次数:'2:2;4:3'}});
const lunar=row('subfeature:lunar','结社形态',{level:3,parent_id:moon.id});
const high=row('feature:high','高阶特性',{level:10,parent_id:druid.id});
const old=row('feature:fight','战斗风格',{level:1,parent_id:fighter.id});
const spell=row('spell:fireball','火球术',{level:3,fields:{学派:'塑能',姿势:'S',言语:'V',材料:'M',施法距离:'150尺'}});
const option=row('option:one','职业选项');
const feat=row('feat:one','专长');
const species=row('species:elf','精灵');
const background=row('background:one','向导');
const gear=[row('weapon:blade','长剑'),row('armor:plate','板甲'),row('item:wand','魔杖',{fields:{稀有度:'珍稀'}})];
const records=[druid,fighter,moon,shape,lunar,high,old,spell,option,feat,species,background,...gear];
const lib=library.build({schema:'dnd-local-rules',version:2,records});
const plan=(source,marked)=>bridge.plan(source,marked,lib,library);
function fixture(){
  return {schema:'dnd-character-sheet',version:9,sheetId:'leaf',identity:{name:'枫',className:'战士',level:'4',
    classText:'战士 4级',localClassKey:'fighter',race:'人类',resourcePacks:['2024']},
    resources:{equipment:'旧笔记',currency:{gp:'12'}},featureEntries:{race:[],classFeatures:[{name:'手写条目'}],other:[]},
    formattedText:{'identity.race':'<b>人类</b>','resources.equipment':'<em>旧笔记</em>'},extensions:{unrelated:[1,2]}};
}
test('level formulas select features and uses without replacing the saved expression',()=>{
  const source=fixture();
  source.abilities={cha:'14+2'};
  source.identity.level='1+@cha';
  const {card}=plan(source,[druid,moon,shape]);
  assert.equal(card.identity.level,'1+@cha');
  assert.equal(card.identity.classText,'德鲁伊 4级');
  assert.equal(card.featureEntries.classFeatures.find(f=>f.ruleId===shape.id).maxUses,'3');
  assert.ok(card.featureEntries.classFeatures.some(f=>f.ruleFeature==='lunar'));
  assert.ok(!card.featureEntries.classFeatures.some(f=>f.ruleFeature==='high'));
});
test('batch plans route all supported entries without mutating the saved sheet or its formatting',()=>{
  const source=fixture();
  const result=plan(source,[druid,moon,shape,lunar,option,spell,feat,species,background,...gear]);
  const {card}=result;
  assert.deepEqual(source,fixture());
  assert.equal(card.identity.classText,'德鲁伊 4级');
  assert.equal(card.identity.subclassId,'moon');
  assert.equal(card.identity.background,'向导');
  assert.equal(card.identity.race,'精灵');
  assert.equal(card.formattedText['identity.race'],undefined);
  assert.equal(card.formattedText['resources.equipment'],'<em>旧笔记</em>');
  assert.equal(card.resources.equipment,'旧笔记');
  assert.deepEqual(card.extensions,source.extensions);
  assert.deepEqual(card.resources.items.map(x=>x.kind),['武器','护甲','魔法物品']);
  assert.ok(card.resources.items.every(x=>x.quantity===1&&x.description.includes('正文')));
  const features=card.featureEntries;
  assert.deepEqual(features.classFeatures.map(x=>x.name),['手写条目','荒野变形','结社形态','职业选项']);
  assert.equal(features.classFeatures[1].maxUses,'3');
  assert.deepEqual(features.other.map(x=>x.name),['专长','向导']);
  assert.deepEqual(features.race.map(x=>x.name),['精灵']);
  const fireball=card.spellbook.spells[3][0];
  assert.equal(fireball.ruleRef.id,'fireball');
  assert.equal(fireball.school,'evocation');
  assert.equal(fireball.components.material,true);
  assert.match(fireball.description,/150尺/);
  assert.ok(result.warnings.some(x=>x.includes('战士')));
});
test('subclass implies the parent, syncs only eligible levels, and keeps edited or explicit entries',()=>{
  const source=fixture();
  source.featureEntries.classFeatures.push({ruleFeature:'fight',name:old.zh,description:old.body});
  const a=plan(source,[moon]);
  assert.deepEqual(a.card.featureEntries.classFeatures.map(x=>x.name),['手写条目','荒野变形','结社形态']);
  assert.equal(a.card.featureEntries.classFeatures[1].ruleFeature,'shape');
  source.featureEntries.classFeatures[1].description='手写补充';
  const b=plan(source,[moon,high]);
  assert.equal(b.card.featureEntries.classFeatures[1].description,'手写补充');
  assert.ok(b.card.featureEntries.classFeatures.some(x=>x.ruleId===high.id));
  assert.equal(b.card.identity.localClassKey,'druid');
  assert.throws(()=>plan(source,[fighter,moon]),/不匹配/);
  assert.throws(()=>plan(source,[druid,fighter]),/只能填写/);
  assert.throws(()=>plan(source,[row('monster:wolf','狼')]),/无法读取/);
  assert.equal(bridge.eligible('term'),false);
});
test('auto entries track their class, subclass and level, explicitly requested entries are independent',()=>{
  const a=plan(fixture(),[moon]).card;
  const [manual,auto,sub]=a.featureEntries.classFeatures;
  assert.equal(auto.creator,'class:druid');
  assert.equal(sub.creator,'subclass:moon');
  assert.ok(!bridge.retired(manual,'fighter','',1));
  assert.ok(bridge.retired(auto,'druid','moon',1));
  assert.ok(bridge.retired(sub,'druid','',4));
  assert.ok(!bridge.retired(auto,'druid','',4));
  const b=plan(a,[shape]).card;
  assert.equal(b.featureEntries.classFeatures[1].creator,'rulebook');
  const c=plan(b,[fighter]).card;
  assert.ok(c.featureEntries.classFeatures.some(x=>x.ruleId===shape.id));
  assert.ok(!c.featureEntries.classFeatures.some(x=>x.ruleFeature==='lunar'));
  a.identity.level='1';
  assert.deepEqual(plan(a,[moon]).card.featureEntries.classFeatures,[manual]);
});
test('class saving throw grants are reversible and respect manually selected ranks',()=>{
  const ranks={str:2,wis:1};
  const auto=bridge.syncSaves(ranks,null,'fighter:2014');
  assert.deepEqual(auto.granted,['con']);
  assert.equal(ranks.con,1);
  const next=bridge.syncSaves(ranks,auto,'wizard');
  assert.deepEqual(ranks,{str:2,wis:1,con:0,int:1});
  ranks.int=0;next.manual=['int'];
  bridge.syncSaves(ranks,next,'druid');
  assert.equal(ranks.int,0);
  assert.equal(ranks.str,2);
  const card=plan(fixture(),[druid]).card;
  assert.deepEqual(card.proficiencies.savingThrows,{int:1,wis:1});
  assert.deepEqual(plan(card,[fighter]).card.proficiencies.savingThrows,{int:0,wis:0,str:1,con:1});
});
test('repeated imports keep player quantities, edited spell text, and used counters',()=>{
  const set=[spell,shape,feat,...gear];
  const a=plan(fixture(),set).card;
  a.resources.items[0].quantity=4;
  a.spellbook.spells[3][0].description='特别说明';
  a.featureEntries.classFeatures[1].used=[true,false];
  const b=plan(a,set);
  assert.equal(b.skipped.length,set.length);
  assert.deepEqual(b.card,a);
});
test('cloud storage refuses stale updates and keeps other owners and sessions isolated',async t=>{
  const sql=new DatabaseSync(':memory:');t.after(()=>sql.close());
  sql.exec(readFileSync(new URL('../migrations/0001_accounts.sql',import.meta.url),'utf8'));
  const token='a'.repeat(64);
  sql.exec("INSERT INTO users VALUES ('u','test','test','unused','unused')");
  sql.prepare("INSERT INTO sessions VALUES (?,'u',?)").run(createHash('sha256').update(token).digest('hex'),Date.now()+60000);
  const DB={prepare(q){const s=sql.prepare(q);return {bind(...args){return {
    first:()=>s.get(...args),run:()=>({meta:s.run(...args)})
  }}}}};
  const card=fixture();
  async function send(method,revision,user='u'){
    const origin='https://example.org';
    const headers={origin,cookie:'__Host-dnd_session='+token,'X-DND-Account':user,'Content-Type':'application/json'};
    if(revision!==undefined)headers['X-DND-Revision']=revision;
    return worker.fetch(new Request(origin+'/api/characters'+(method==='POST'?'':'/leaf'),
      {method,headers,body:method==='GET'?undefined:JSON.stringify(card)}),{DB});
  }
  const first=await (await send('POST')).json();
  assert.ok(first.exportedAt);
  card.resources.items=[bridge.item(gear[1])];
  assert.equal((await send('PUT','outdated')).status,409);
  assert.equal((await send('PUT',first.exportedAt,'other')).status,409);
  assert.equal((await (await send('GET')).json()).resources.items,undefined);
  const result=await (await send('PUT',first.exportedAt)).json();
  const saved=await (await send('GET')).json();
  assert.equal(result.exportedAt,saved.exportedAt);
  assert.deepEqual(saved.resources.items,card.resources.items);
});
