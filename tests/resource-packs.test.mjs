import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker.mjs';
import library from '../js/rules-library.js';

function record(id,pack,priority,extra={}){
  return {id,pack,priority,kind:id.split(':')[0],category:'法术',edition:pack==='third'?'2014':pack,
    zh:'火球术',en:'Fireball',body:'说明',book:'测试来源',source_group:'测试分组',
    method:'原库正文',fields:{学派:'塑能',材料:'M*'},level:3,...extra};
}
const records=[record('spell:t','third',2),record('spell:ext','2024',1),record('spell:p','2014',0),
  record('spell:oldext','2014',1),record('spell:n','2024',0)];
const provider=selected=>library.build({schema:'dnd-local-rules',version:2,records},{selected});
test('all eight checkbox combinations filter before ranking, including none',()=>{
  const packs=['2014','2024','third'];
  for(let flags=0;flags<8;flags++){
    const selected=packs.filter((p,n)=>flags&(1<<n));
    const lib=provider(selected);
    const expected=['spell:n','spell:ext','spell:p','spell:oldext','spell:t']
      .map(id=>records.find(r=>r.id===id)).filter(r=>selected.includes(r.pack));
    assert.deepEqual(lib.find('火球术').map(r=>r.id),expected.map(r=>r.id));
    assert.deepEqual(lib.spells('fireball').map(r=>r.id),expected.map(r=>library.oldId(r)));
    assert.ok(lib.spells('火球术').every(r=>r.components.material));
  }
});
test('one official edition can show a third-party subclass, without leaking disabled official options',()=>{
  const druid=record('class:druid','2024',0,{zh:'德鲁伊',fields:{生命骰:'d8'}});
  const legacy=record('class:druid:2014','2014',0,{zh:'德鲁伊',fields:{生命骰:'d8'}});
  const sub=record('subclass:x','third',2,{parent_id:legacy.id});
  const pack={schema:'dnd-local-rules',version:2,records:[druid,legacy,sub]};
  const lib=library.build(pack,{selected:['2024','third']});
  assert.equal(lib.catalog('druid').subclasses[0].id,'x');
  assert.equal(lib.catalog('druid:2014').subclasses.length,0);
  assert.equal(library.build(pack,{selected:['2024']}).catalog('druid').subclasses.length,0);
  assert.equal(sub.parent_id,legacy.id);
});
test('Worker pack index and on-demand content only use requested resource groups',async t=>{
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());
  db.exec("CREATE TABLE rc_entry(entry_id TEXT,kind TEXT,parent_id TEXT);CREATE TABLE rc_pack(entry_id TEXT,pack TEXT);CREATE TABLE rc_reading(entry_id TEXT,body TEXT);CREATE TABLE rc_delivery(pack TEXT,seq INTEGER,content TEXT);");
  db.exec("INSERT INTO rc_delivery VALUES ('2024',1,'[2]'),('2024',0,'[1]'),('2014',0,'[3]');INSERT INTO rc_entry VALUES ('feature:a','feature','class:druid'),('feature:b','feature','class:druid');INSERT INTO rc_pack VALUES ('feature:a','2024'),('feature:b','third');INSERT INTO rc_reading VALUES ('feature:a','a'),('feature:b','b');");
  const RULES_DB={prepare(sql){const stmt=db.prepare(sql);return {bind(...values){return {first:()=>stmt.get(...values),all:()=>({results:stmt.all(...values)})}}}}};
  const query=(path,method='GET')=>worker.fetch(new Request('https://example.com/api/rules/'+path,{method}),{RULES_DB});
  assert.deepEqual(await (await query('pack/2024')).json(),[1,2]);
  assert.equal((await query('pack/invalid')).status,400);
  assert.equal((await query('pack/2024','POST')).status,405);
  assert.equal((await query('read/feature:b')).status,404);
  assert.equal((await query('read/feature:b?packs=third')).status,200);
  assert.deepEqual(await (await query('features/class:druid')).json(),[{entry_id:'feature:a',body:'a'}]);
  assert.equal((await (await query('features/class:druid?packs=2024,third')).json()).length,2);
});
