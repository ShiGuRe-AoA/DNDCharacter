import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import worker from '../worker.mjs';
import book from '../js/rulebook.js';
import rules from '../js/rules-library.js';

test('reader deep links preserve the pack scope, Chinese filters, and explicit empty selection',()=>{
  const initial=book.state('');
  assert.deepEqual(initial.packs,['2024']);
  assert.equal(book.address(initial),'');
  const view={...initial,kind:'spell',q:'光 & 火',full:true,book:'玩家手册',facets:['0','class:druid'],
    entry:'spell:light',saved:true,packs:['2014','third']};
  assert.deepEqual(book.state(book.address(view)),view);
  assert.deepEqual(book.state(book.address({...initial,packs:[]})).packs,[]);
  assert.deepEqual(book.state('#packs=bad,third,third,2014&kind=bad').packs,['2014','third']);
  assert.equal(book.state('#kind=bad').kind,'');
  assert.equal(book.address({packs:['2024'],entry:'spell:light'}),'#entry=spell%3Alight');
});

test('combine text and index hits without duplication, filter locally, keep both handbooks first',()=>{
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
  assert.deepEqual(ids(search().subset),['term:d','term:c','term:b','term:a']);
  assert.deepEqual(ids(search({book:'补充'}).subset),['term:b','term:a']);
  assert.deepEqual(ids(search({saved:true}).subset),['term:d','term:a']);
  assert.equal(search({kind:'monster'}).counts.get('term'),4);
  assert.equal(search({kind:'monster'}).subset.length,0);
  assert.deepEqual(ids(search({q:''}).subset),['term:d','term:c','term:b','term:a']);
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
