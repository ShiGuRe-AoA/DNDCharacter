import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import worker from '../worker.mjs';
import book from '../js/rulebook.js';
import rules from '../js/rules-library.js';

test('reader deep links preserve the pack scope, Chinese filters, and explicit empty selection',()=>{
  const initial=book.state('');
  assert.deepEqual(initial.packs,['2014','2024','third']);
  assert.equal(book.address(initial),'');
  const view={...initial,kind:'spell',q:'光 & 火',full:true,book:'玩家手册',facets:['0','class:druid'],
    entry:'spell:light',saved:true,packs:['2014','third']};
  assert.deepEqual(book.state(book.address(view)),view);
  assert.deepEqual(book.state(book.address({...initial,packs:[]})).packs,[]);
  assert.deepEqual(book.state('#packs=bad,third,third,2014&kind=bad').packs,['2014','third']);
  assert.equal(book.state('#kind=bad').kind,'');
  assert.equal(book.address({packs:['2024'],entry:'spell:light'}),'#packs=2024&entry=spell%3Alight');
  const filtered={...initial,kind:'monster',where:{cr:['1/4','3'],move:['飞行','游泳'],type:[]}};
  assert.deepEqual(book.state(book.address(filtered)),filtered);
});

test('combine text and index hits without duplication, keeping 2024 expansions before the 2014 handbook',()=>{
  const make=(id,pack,priority,zh)=>({
    id:'term:'+id,kind:'term',category:'规则术语',zh,en:'',method:'',pack,priority,
    book:priority===0?'手册':'补充',fields:{},source_group:'',edition:pack
  });
  const records=[make('a','third',2,'光照'),make('b','2024',1,'光照'),
    make('c','2014',0,'照明'),make('d','2024',0,'光照')];
  const lib=rules.build({schema:'dnd-local-rules',version:2,records},{remote:true});
  const ids=rows=>rows.map(row=>row.id);
  const text=new Set(['term:c','term:d','term:missing']);
  const saved=new Set(['term:a','term:d']);
  const search=options=>book.results(lib,{...book.state(''),q:'光照',...options},saved,text);
  assert.deepEqual(ids(search().subset),['term:d','term:b','term:c','term:a']);
  assert.deepEqual(ids(search({book:'补充'}).subset),['term:b','term:a']);
  assert.deepEqual(ids(search({saved:true}).subset),['term:d','term:a']);
  assert.equal(search({kind:'monster'}).counts.get('term'),4);
  assert.equal(search({kind:'monster'}).subset.length,0);
  assert.deepEqual(ids(search({q:''}).subset),['term:d','term:b','term:c','term:a']);
});

test('reader categories keep the original URLs and accept old and new category names',()=>{
  assert.deepEqual(book.kinds.map(([,title])=>title),[
    '全部词条','职业','子职业','法术','专长','背景','种族与血统','职业选项','武器',
    '护甲','魔法物品','生物','职业特性','子职业特性','规则术语','黑暗赠礼','职业特性与信条'
  ]);
  assert.ok(book.kinds.every(([,,icon])=>icon));
  assert.equal(book.labels.get(book.state('#kind=monster').kind),'生物');
  const lib=catalog(row('monster:fox','狐狸',{category:'怪物'}),row('lore:vow','誓言',{category:'职业设定与信条'}));
  for(const q of ['生物','怪物'])assert.equal(lib.find(q)[0].id,'monster:fox');
  for(const q of ['职业特性与信条','职业设定与信条'])assert.equal(lib.find(q)[0].id,'lore:vow');
});

function row(id,zh,overrides={}){
  return {id,kind:id.split(':')[0],zh,en:'',pack:'2024',priority:0,edition:'2024',method:'',
    fields:{},category:'',book:'玩家手册2024',source_group:'',...overrides};
}
const catalog=(...records)=>rules.build({schema:'dnd-local-rules',version:2,records},{remote:true});
const legacy={pack:'2014',edition:'2014',book:'玩家手册2014'};
const third={pack:'third',priority:2,book:'第三方'};
function ordered(lib,kind){
  const names=rows=>rows.map(r=>r.zh);
  const standalone=names(book.results(lib,{...book.state(''),kind},new Set()).subset);
  assert.deepEqual(names(lib.find('',{kind})),standalone);
  return standalone;
}

test('spells use level then first listed class, source and Chinese name, with one row per spell',()=>{
  const spell=(id,zh,level,职业,extra)=>row('spell:'+id,zh,{level,fields:{职业,学派:'塑能'},...extra});
  const lib=catalog(spell('a','丙',1,'法师'),spell('b','丁',0,'术士'),spell('c','甲',0,'法师',legacy),
    spell('d','乙',0,'德鲁伊、法师',third),spell('e','冰',0,'法师',{priority:1}),spell('f','暗',0,'法师',{priority:1}));
  assert.deepEqual(ordered(lib,'spell'),['乙','暗','冰','甲','丁','丙']);
  assert.deepEqual([...lib.rows].sort(lib.orderFor('spell','class:wizard')).map(r=>r.zh),['丁','暗','冰','甲','乙','丙']);
});

test('subclasses and options resolve their base class across editions and subclass parents',()=>{
  const lib=catalog(row('class:wizard','法师',{fields:{生命骰:'d6'}}),
    row('subclass:a','幻术师',{parent_id:'class:wizard'}),
    row('subclass:b','月亮结社',{...third,parent_id:'class:druid:2014'}),
    row('option:a','幻术',{parent_id:'class:wizard'}),
    row('option:b','变形',{...third,parent_id:'subclass:b'}));
  assert.deepEqual(ordered(lib,'subclass'),['月亮结社','幻术师']);
  assert.deepEqual(ordered(lib,'option'),['变形','幻术']);
  assert.equal(lib.className(lib.ids.get('option:b')),'德鲁伊');
});

test('rarities and feat groups precede book rank, and backgrounds stay together by exact source book',()=>{
  const groupNames=['起源专长','通用专长','战斗风格专长','传奇恩惠专长','塔莎专长'];
  const rarities=['普通','非普通','珍稀','极珍稀','传说','神器','独特','多种稀有度'];
  const lib=catalog(
    ...groupNames.map((分组,i)=>row('feat:'+i,分组,{fields:{分组},...(!i?third:{})})).reverse(),
    row('feat:new','起源新版',{fields:{分组:'起源专长'}}),row('feat:missing','未分组'),
    ...rarities.map((稀有度,i)=>row('item:'+i,稀有度,{fields:{稀有度},...(!i?third:{})})).reverse(),
    row('item:old','普通旧版',{fields:{稀有度:'普通'},...legacy}),
    row('background:a','阿甲',{book:'北方',priority:1}),row('background:b','海员',{book:'安城',priority:1}),
    row('background:c','城卫',{book:'安城',priority:1}),row('background:d','书吏',legacy),
    row('background:e','游民'));
  assert.deepEqual(ordered(lib,'feat'),['起源新版',...groupNames,'未分组']);
  assert.deepEqual(ordered(lib,'item'),['普通旧版',...rarities]);
  assert.deepEqual(ordered(lib,'background'),['游民','城卫','海员','阿甲','书吏']);
});

test('class tables flatten split spell-slot headers and challenge ratings sort by value',()=>{
  const rows=book.tableRows(['等级 | 熟练 | 每环法术位','一环 | 二环','1 | +2 | 2 | —']);
  assert.deepEqual(rows,[['等级','熟练','一环','二环'],['1','+2','2','—']]);
  assert.deepEqual(book.tableRows(['名字 | 价格','背包 | 2 GP']),[['名字','价格'],['背包','2 GP']]);
  assert.deepEqual(['1','1/4','0','10','1/2','1/8','2'].sort((a,b)=>book.numericTier(a)-book.numericTier(b)),
    ['0','1/8','1/4','1/2','1','2','10']);
});

function fixture(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec("CREATE TABLE rc_entry(entry_id TEXT,link TEXT);CREATE TABLE rc_pack(entry_id TEXT,pack TEXT);CREATE TABLE rc_reading(entry_id TEXT,body TEXT);");
  db.exec("INSERT INTO rc_pack VALUES ('term:a','2024'),('term:b','third'),('term:c','2014');"+
    "INSERT INTO rc_entry VALUES ('term:a','https://example.org/entry');"+
    "INSERT INTO rc_reading VALUES ('term:a','Bright Light 明亮光照'),('term:b','微光和明亮光照'),('term:c','50% Light');");
  const RULES_DB={prepare(sql){
    const stmt=db.prepare(sql);
    return {bind(...values){return {first:()=>stmt.get(...values),all:()=>({results:stmt.all(...values)})}}};
  }};
  return (path,method='GET')=>worker.fetch(new Request('https://example.org/api/rules/'+path,{method}),{RULES_DB});
}
test('full text lookup is literal, defaults to 2024, and returns only matching IDs',async t=>{
  const query=fixture(t);
  assert.deepEqual(await (await query('search?q=明亮')).json(),{ids:['term:a']});
  assert.deepEqual(await (await query('search?q=bright%20LIGHT')).json(),{ids:['term:a']});
  assert.deepEqual(await (await query('search?q=明亮&packs=2014,third')).json(),{ids:['term:b']});
  assert.deepEqual(await (await query('search?q=50%25&packs=2014')).json(),{ids:['term:c']});
  assert.deepEqual(await (await query('search?q=%25Light&packs=2024,2014')).json(),{ids:[]});
  for(const url of ['search','search?q=龙','search?q=??','search?q=ab&packs=other','search?q='+'x'.repeat(65)]){
    assert.equal((await query(url)).status,400);
  }
  assert.equal((await query('search/extra?q=Bright')).status,404);
  assert.equal((await query('search?q=Bright','POST')).status,405);
});

test('source URLs are opt-in and share the same pack checks as editor reads',async t=>{
  const query=fixture(t);
  const body='Bright Light 明亮光照';
  assert.deepEqual(await (await query('read/term:a')).json(),{body});
  assert.deepEqual(await (await query('read/term:a?source=1')).json(),{body,link:'https://example.org/entry'});
  assert.equal((await query('read/term:a?source=1&packs=third')).status,404);
});
