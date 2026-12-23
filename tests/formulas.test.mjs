import test from 'node:test';
import assert from 'node:assert/strict';
import formulas from '../js/sheet-formulas.js';

const {evaluate,resolve,isFormula}=formulas;
const values={cha:4,str:-2,pb:3};
const calc=text=>evaluate(text,key=>values[key]);

test('operators, parentheses, unary signs, decimals and phone keyboards',()=>{
  for(const [raw,n] of [
    ['1+@cha',5],['2 * (@CHA + 1) - @pb',7],['-@str + @pb',5],
    ['1+@str',-1],['1 - -2',3],['8/4/2',1],['1.5+.5*2',2.5],
    ['1+2*3-4/2',5],['-(@pb+1)',-4],['.1+.2',.3],
    ['（２＋＠ＣＨＡ）×３÷２−１',8],['=2*3',6],['@pb',3],
    ['0 * @cha',0],['@str / 4',-.5]
  ]){
    assert.equal(calc(raw),n,raw);
    assert.ok(isFormula(raw),raw);
  }
  assert.equal(calc('+3'),3);
  assert.equal(isFormula('+3'),false);
});

test('rejects incomplete, unresolved or unsafe expressions without taking a prefix',()=>{
  for(const raw of [null,'',' ','1/0','0/0','3/(@cha-4)','@dex','1+@unknown','@chafoo','1 2',
    '3.2.1','1+','--','1**2','1()','()','(3','3)','2(3)','1e5','1d8+@cha','伤害 1+@cha',
    'Math.max(8,9)','globalThis.alert(1)','12;3','NaN','Infinity','9007199254740991+1',
    '('.repeat(40)+'1'+')'.repeat(40),'1+'.repeat(300)+'1']){
    assert.equal(calc(raw),null,String(raw));
  }
  assert.equal(isFormula('1d8+@cha'),false);
  assert.equal(isFormula('30 尺'),false);
});

test('derived modifiers and proficiency follow the source rather than the displayed text',()=>{
  const scores={cha:'16+2',dex:'10+@cha',str:'10+2*@dex',con:'10+@pb',wis:'8'};
  const first=resolve(scores,'1+@cha');
  assert.equal(first.level,5);
  assert.deepEqual(first.values,{cha:4,dex:2,str:2,con:1,wis:-1,int:null,pb:3});
  assert.equal(resolve(scores,'1+@cha','2+@cha').values.con,3);
  const second=resolve({...scores,cha:'14'},'1+@cha');
  assert.equal(second.level,3);
  assert.equal(second.values.pb,2);
  assert.equal(second.values.str,1);
  assert.equal(resolve({}).values.pb,2);
  assert.equal(resolve({cha:'10'}).values.cha,0);
  assert.equal(resolve({},'22').level,null);
});

test('cycles cannot reuse a stale value or contaminate independent stats',()=>{
  const scores={cha:'12+@cha',dex:'@wis',wis:'1+@dex',str:'11+@cha',con:'14'};
  assert.deepEqual(resolve(scores,'4').values,{pb:2,cha:null,dex:null,wis:null,str:null,con:2,int:null});
  assert.equal(resolve({},'@pb').level,null);
  assert.equal(resolve({},'4','@pb+1').values.pb,null);
  const result=resolve({cha:'16+@pb'},'1+@cha');
  assert.equal(result.level,null);
  assert.equal(result.values.cha,null);
  assert.equal(result.values.pb,null);
});
