import test from 'node:test';
import assert from 'node:assert/strict';
import filters from '../js/rule-filters.js';
import library from '../js/rules-library.js';

function fixture(kind,records){
  const lib={rows:records.map(([zh,fields,extra])=>({kind,zh,fields,book:'玩家手册',source_group:'核心规则',edition:'2024',...extra}))};
  const groups=filters.model(lib,kind,library);
  const select=where=>lib.rows.filter(filters.match(groups,filters.normalize(groups,where))).map(r=>r.zh);
  return {lib,groups,select};
}

test('multiselect defaults to unrestricted, matches any within each group and combines groups',()=>{
  const {groups,select}=fixture('spell',[
    ['甲',{职业:'术士、法师',学派:'塑能'},{level:0}],
    ['乙',{职业:'法师、牧师',学派:'防护'},{level:3}],
    ['丙',{职业:'牧师',学派:'塑能'},{level:3}],
    ['丁',{学派:'防护'},{level:0}]
  ]);
  const all=Object.fromEntries(groups.map(g=>[g.key,[...g.options].reverse()]));
  assert.deepEqual(filters.normalize(groups,all),{});
  assert.deepEqual(select({}),['甲','乙','丙','丁']);
  assert.deepEqual(select({caster:['术士','法师'],school:['塑能'],level:['0']}),['甲']);
  assert.deepEqual(select({caster:['术士','牧师'],level:['3']}),['乙','丙']);
  assert.deepEqual(select({caster:[]}),[]);
  assert.deepEqual(select({caster:['未标明']}),['丁']);
  assert.deepEqual(filters.legacy('spell',['0','class:a'],{ids:new Map([['class:a',{zh:'法师'}]])}),{level:['0'],caster:['法师']});
});

test('CR stops expand the low end, support fractions, exact intervals and inclusive bounds',()=>{
  assert.deepEqual(filters.cr.slice(0,5),['0','1/8','1/4','1/2','1']);
  assert.equal(filters.crStops.length,filters.cr.length);
  assert.ok(filters.crStops.every((n,i,a)=>i===0||n>a[i-1]));
  assert.ok(filters.crStops[filters.cr.indexOf('5')]>50);
  assert.equal(filters.crStops.at(-1),100);
  const {select,groups}=fixture('monster',[
    ['鱼',{挑战等级:'0',速度:'0尺，游泳40尺',类型:'野兽'}],
    ['鸦',{挑战等级:'1/8',速度:'10尺，飞行50尺',类型:'野兽的中型集群'}],
    ['隼',{挑战等级:'1/2',速度:'10尺，飞行速度60尺',类型:'野兽'}],
    ['龙',{挑战等级:'15',速度:'40尺，飞行80尺，掘地30尺',类型:'龙类（变形生物）'}],
    ['树',{挑战等级:'30',速度:'30尺',类型:'植物'}]
  ]);
  assert.deepEqual(select({cr:['1/8','1/2'],speed:['10','10'],move:['飞行'],type:['野兽']}),['鸦','隼']);
  assert.deepEqual(select({cr:['1/8','1/8']}),['鸦']);
  assert.deepEqual(select({speed:['0','0']}),['鱼']);
  assert.deepEqual(select({move:['掘穴']}),['龙']);
  assert.deepEqual(select({move:['无特殊移动']}),['树']);
  assert.deepEqual(select({speed:['60','120']}),[]);
  assert.deepEqual(filters.normalize(groups,{cr:['0','30'],speed:['0','120']}),{});
  assert.deepEqual(filters.normalize(groups,{cr:['20','1/4'],speed:'0',bad:[]}),{});
  assert.deepEqual(filters.creatureTypes('或小型类人（术士）'),['类人']);
  assert.deepEqual(filters.creatureTypes('天族/邪魔'),['天族','邪魔']);
  assert.equal(filters.baseSpeed('类人形态30尺；渡鸦形态10尺，飞行50尺'),30);
});

test('weapon type, properties and mastery do not conflate versatile and two-handed',()=>{
  const {select}=fixture('weapon',[
    ['长棍',{词条:'多用（1d8）',精通:'失衡'}],
    ['长剑',{词条:'多用（1d10）',精通:'削弱'}],
    ['轻弩',{词条:'弹药（射程 80/320；弩矢），装填，双手',精通:'缓速'}],
    ['硬头锤',{词条:'—',精通:'削弱'}]
  ]);
  assert.deepEqual(select({weapon:['简易武器'],property:['可双手']}),['长棍']);
  assert.deepEqual(select({weapon:['军用武器'],mastery:['削弱']}),['长剑']);
  assert.deepEqual(select({property:['双手']}),['轻弩']);
  assert.deepEqual(select({property:['无词条']}),['硬头锤']);
  assert.deepEqual(filters.properties('重型，触及，双手（骑乘期间除外）'),['重型','触及','双手']);
});

test('armor uses the imported armor modes, with padded armor still counted as light armor',()=>{
  const {select}=fixture('armor',[
    ['布甲',{隐匿:'劣势'},{armor:{dex_mode:'敏捷'}}],['皮甲',{隐匿:'—'},{armor:{dex_mode:'敏捷'}}],
    ['链甲衫',{隐匿:'—'},{armor:{dex_mode:'上限2'}}],['板甲',{隐匿:'劣势'},{armor:{dex_mode:'固定'}}],
    ['盾牌',{隐匿:'—'},{armor:{dex_mode:'加值'}}]
  ]);
  assert.deepEqual(select({armor:['布衣']}),['布甲']);
  assert.deepEqual(select({armor:['轻甲']}),['布甲','皮甲']);
  assert.deepEqual(select({armor:['中甲','重甲','盾牌'],stealth:['无劣势']}),['链甲衫','盾牌']);
  assert.deepEqual(select({stealth:['有劣势']}),['布甲','板甲']);
});

test('common sources survive category switches and honor empty result sets',()=>{
  const {lib}=fixture('item',[
    ['甲',{类别:'戒指'}],['乙',{类别:'戒指'},{kind:'term',book:'指南'}]
  ]);
  const scope=filters.shared({book:['指南'],category:['戒指']});
  assert.deepEqual(scope,{book:['指南']});
  const groups=filters.model(lib,'item',library);
  assert.deepEqual(filters.normalize(groups,scope),scope);
  assert.deepEqual(lib.rows.filter(filters.match(groups,scope)).map(r=>r.zh),['乙']);
});
