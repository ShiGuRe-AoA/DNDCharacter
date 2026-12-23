'use strict';

// Kept self-contained so an exported HTML sheet can embed the same parser.
function createSheetFormulas(){
  const abilities=['str','dex','con','int','wis','cha'];
  const normalize=raw=>String(raw??'').normalize('NFKC').trim()
    .replace(/−/g,'-').replace(/×/g,'*').replace(/÷/g,'/');
  const literal=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
  const valid=n=>Number.isFinite(n)&&Math.abs(n)<=Number.MAX_SAFE_INTEGER;
  const isFormula=raw=>{
    const text=normalize(raw);
    return !literal.test(text)&&(text.startsWith('=')||/^max\(/i.test(text)||
      (/^[\d\s.@+*/()-]+$/.test(text.replace(/@[a-z]+/gi,'@'))&&/[@+*/()-]/.test(text)));
  };

  // Parse a complete expression, never a numeric prefix of a label or dice roll.
  function evaluate(raw,lookup=()=>null,rollDice=null){
    if(raw==null||String(raw).length>256)return null;
    const text=normalize(raw).replace(/^=\s*/,'');
    if(literal.test(text))return valid(Number(text))?Number(text):null;
    const tokens=text.toLowerCase().match(/\d*d\d+|\d+(?:\.\d*)?|\.\d+|@[a-z]+|[^\s]/g);
    if(!tokens||tokens.length>160)return null;
    let pos=0;
    function factor(depth){
      if(depth>32)return null;
      const token=tokens[pos++];
      if(token==='+'||token==='-'){
        const value=factor(depth+1);
        return value===null?null:token==='-'?-value:value;
      }
      if(token==='('){
        const value=sum(depth+1);
        return tokens[pos++]===')'?value:null;
      }
      if(rollDice&&/^\d*d\d+$/.test(token)){
        const [count,sides]=token.split('d');
        const value=rollDice(Number(count||1),Number(sides));
        return valid(value)?value:null;
      }
      if(/^@(pb|str|dex|con|int|wis|cha)$/.test(token)){
        const value=lookup(token.slice(1));
        return valid(value)?value:null;
      }
      return literal.test(token)&&valid(Number(token))?Number(token):null;
    }
    function product(depth){
      let value=factor(depth);
      while(value!==null&&(tokens[pos]==='*'||tokens[pos]==='/')){
        const op=tokens[pos++],rhs=factor(depth);
        if(rhs===null||(op==='/'&&rhs===0))return null;
        value=op==='*'?value*rhs:value/rhs;
        if(!valid(value))return null;
      }
      return value;
    }
    function sum(depth){
      let value=product(depth);
      while(value!==null&&(tokens[pos]==='+'||tokens[pos]==='-')){
        const op=tokens[pos++],rhs=product(depth);
        if(rhs===null)return null;
        value=op==='+'?value+rhs:value-rhs;
        if(!valid(value))return null;
      }
      return value;
    }
    const value=sum(0);
    if(value===null||pos!==tokens.length)return null;
    return Number.isInteger(value)?value:Number(value.toPrecision(15));
  }

  // Resolve references lazily. A null placeholder breaks a cycle without
  // borrowing last frame's modifier or treating a missing score as zero.
  function resolve(scores={},levelText='',pbOverride=null){
    const values={};
    function lookup(key){
      if(Object.hasOwn(values,key))return values[key];
      values[key]=null;
      if(key==='pb'){
        if(pbOverride!=null)values.pb=evaluate(pbOverride,lookup);
        else{
          const level=readLevel();
          if(level!==null)values.pb=2+Math.floor((level-1)/4);
          else if(!normalize(levelText).includes('@'))values.pb=2;
        }
      }else{
        const score=evaluate(scores?.[key],lookup);
        if(score!==null)values[key]=Math.floor((score-10)/2);
      }
      return values[key];
    }
    function readLevel(){
      const n=evaluate(levelText,lookup);
      return Number.isInteger(n)&&n>=1&&n<=20?n:null;
    }
    lookup('pb');
    for(const key of abilities)lookup(key);
    return {level:readLevel(),values};
  }
  return {evaluate,resolve,isFormula,normalize};
}
const SheetFormulas=createSheetFormulas();
if(typeof module!=='undefined'&&module.exports)module.exports=SheetFormulas;
