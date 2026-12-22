import {test} from 'node:test';
import assert from 'node:assert/strict';
import rules from '../js/rules-library.js';

const entry=(id,zh,opts={})=>{
  const kind=id.split(':')[0];
  return {id,kind,category:kind,zh,en:'',body:'一段说明',fields:{},source_group:'核心规则',book:'测试书',edition:'2024',method:'测试',...opts};
};
const provider=(...records)=>rules.build({schema:'dnd-local-rules',version:2,records});
const druid=entry('class:druid','德鲁伊',{en:'Druid',fields:{生命骰:'d8',施法属性:'wis'}});
const legacy={...druid,id:'class:druid:2014',edition:'2014'};
const moon=entry('subclass:moon','月亮结社',{parent_id:legacy.id,edition:'2014'});
const form=entry('subfeature:forms','结社形态',{parent_id:moon.id,edition:'2014',level:2});

test('matches saved subclass before the default ruleset, allows an explicit edition choice',()=>{
  const lib=provider(druid,legacy,moon,form);
  assert.equal(lib.resolveClass('druid').id,'druid');
  assert.equal(lib.resolveClass('德鲁伊',undefined,'','moon').id,'druid:2014');
  assert.equal(lib.resolveClass('德鲁伊',undefined,'druid','moon').id,'druid');
  assert.equal(lib.resolveClass('其他职业'),undefined);
  assert.equal(lib.catalog('druid').subclassFeatures.length,0);
  assert.deepEqual(lib.catalog('druid:2014').subclassFeatures.map(f=>[f.id,f.level,f.subclass_id]),[['forms',2,'moon']]);
});
test('combines class, level and edition filters and keeps spell components',()=>{
  const spell=entry('spell:spark','微光',{en:'Glimmer',level:0,classes:[druid.id],
    fields:{学派:'塑能',姿势:'S',言语:'×',材料:'M',专注:'√',仪式:'×',施法距离:'30尺'}});
  const lib=provider(druid,legacy,spell);
  assert.deepEqual(lib.find('Glimmer',{level:'0',kind:'spell',edition:'2024',classId:druid.id}),[spell]);
  assert.deepEqual(lib.find('微光',{classId:legacy.id}),[]);
  const direct=lib.spells('glmr')[0];
  assert.equal(direct.school,'evocation');
  assert.equal(direct.concentration,true);
  assert.deepEqual(direct.components,{verbal:false,somatic:true,material:true});
  assert.match(direct.description,/30尺/);
  assert.equal(lib.spells(' ... ').length,0);
  assert.deepEqual(lib.find('一段说明',{full:true,kind:'spell'}),[spell]);
});
test('fixed armor, medium armor, negative Dexterity and shields are distinct',()=>{
  const ac=(mode,dex)=>rules.armorClass({armor:{armor_base:12,dex_mode:mode}},dex);
  assert.equal(ac('固定',null),12);
  assert.equal(ac('上限2',6),14);
  assert.equal(ac('上限2',-2),10);
  assert.equal(ac('敏捷',4),16);
  assert.equal(ac('敏捷',null),null);
  assert.equal(ac('加值',4),null);
});
test('invalid packages, duplicated ids and orphan references fail validation',()=>{
  assert.throws(()=>provider(druid,druid));
  assert.throws(()=>provider(moon));
  assert.throws(()=>provider({...druid,body:null}));
  assert.throws(()=>provider({...druid,slots:{3:[-1,100]}}));
  assert.throws(()=>rules.build({schema:'dnd-character-sheet',version:9}));
});
test('preserves user edits and features from an unknown ruleset during reconciliation',()=>{
  const lib=provider(legacy,moon,form);
  const card=(id,name,description)=>({dataset:{ruleFeature:id},querySelector:sel=>({value:sel.includes('name')?name:description})});
  assert.equal(lib.keepFeature(card('forms','结社形态',form.body)),false);
  assert.equal(lib.keepFeature(card('forms','手写名',form.body)),true);
  assert.equal(lib.keepFeature(card('forms','结社形态','额外内容')),true);
  assert.equal(lib.keepFeature(card('future','其他','...')),true);
});
test('summons with a formula do not acquire an invented numerical maximum',()=>{
  const r=entry('monster:ally','盟友',{body:'特质\n动作\n挥击',fields:{生命值公式:'等级 × 8',力量:'15',智力:'9'}});
  const data=rules.summon(r);
  assert.equal(data.hpMax,'');
  assert.equal(data.abilities.STR.mod,'+2');
  assert.equal(data.abilities.INT.mod,'-1');
  assert.match(data.actions,/挥击/);
});
