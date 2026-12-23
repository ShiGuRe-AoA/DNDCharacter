import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import dice from '../js/dice-model.js';
import formulas from '../js/sheet-formulas.js';

test('only the primary d20 gets advantage or disadvantage, including bonus dice expressions',()=>{
  for(const [mode,kept] of [['advantage',17],['disadvantage',3]]){
    const job=dice.plan({mode,base:4,extra:'1+1d4'});
    assert.deepEqual(job.dice.map(x=>x.sides),[20,20,4]);
    const result=job.total([3,17,2]);
    assert.equal(result.kept,kept);
    assert.equal(result.extraValue,3);
    assert.equal(result.value,kept+7);
  }
  const job=dice.plan({mode:'advantage',base:-1,extra:'2*(d6 + @cha) - 2d4 + 1d20',values:{cha:4}});
  assert.equal(job.total([2,12,3,2,3,18]).value,38);
  assert.equal(formulas.evaluate('2d6+1'),null);
});
test('quick rolls, percentiles, zero, and invalid input',()=>{
  const d=dice.plan({die:100,count:2,mode:'advantage'});
  assert.deepEqual(d.total([10,10,4,10]).main,[100,40]);
  assert.equal(dice.plan({die:6,count:3,mode:'disadvantage'}).total([6,1,4]).value,11);
  assert.equal(dice.plan({base:-2,extra:'-1'}).total([3]).value,0);
  for(const extra of ['20d4','0d4','d0','d7','d4d4','1/0','d20+@wis','1+x','1d4;alert(0)']){
    assert.throws(()=>dice.plan({extra}),undefined,extra);
  }
  assert.throws(()=>dice.plan({extra:'1/(d4-1)'}).total([2,1]),/除数/);
  assert.throws(()=>dice.plan().total([23]));
});
test('all convex dice are closed, have outward normals and read each possible settled result',()=>{
  for(const d of [4,6,8,10,12,20]){
    const mesh=dice.solid(d),edges=new Map();
    assert.equal(mesh.faces.length,d);
    assert.equal(new Set(mesh.faces.map(f=>f.value)).size,d);
    for(const f of mesh.faces){
      const vertical=f.normal.map(x=>x*(d===4?-1:1));
      assert.equal(dice.upward(mesh,vertical).value,f.value);
      assert.ok(f.normal.reduce((s,x,i)=>s+x*f.mid[i],0)>0);
      if(d!==4)assert.equal(dice.upward(mesh,vertical.map(x=>-x)).value+f.value,d+1);
      f.indices.forEach((a,i)=>{
        const b=f.indices[(i+1)%f.indices.length];
        const key=[a,b].sort().join(',');
        edges.set(key,(edges.get(key)||0)+1);
      });
    }
    assert.ok([...edges.values()].every(count=>count===2));
    assert.equal(mesh.points.length-edges.size+d,2);
  }
});
test('the vendored physics engine produces contacts between real polyhedra',async()=>{
  // Import the browser module in Node without imposing a package type on other scripts.
  const code=readFileSync(new URL('../js/cannon-es.js',import.meta.url));
  const C=await import('data:text/javascript;base64,'+code.toString('base64'));
  const world=new C.World();
  const bodies=[20,6].map((sides,index)=>{
    const mesh=dice.solid(sides);
    const shape=new C.ConvexPolyhedron({vertices:mesh.points.map(p=>new C.Vec3(...p)),faces:mesh.faces.map(f=>f.indices.slice())});
    const sign=index?1:-1;
    const body=new C.Body({mass:1,shape,position:new C.Vec3(sign*2,0,0),velocity:new C.Vec3(-sign*5,0,0)});
    world.addBody(body);
    return body;
  });
  let contact=false;
  bodies[0].addEventListener('collide',event=>{if(event.body===bodies[1])contact=true});
  for(let i=0;i<65;i++)world.step(1/90);
  assert.ok(contact);
  assert.ok(bodies[0].position.x<bodies[1].position.x);
});
