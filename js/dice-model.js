'use strict';

const DiceModel=(()=>{
  const math=typeof module!=='undefined'&&module.exports?require('./sheet-formulas.js'):SheetFormulas;
  const sides=[4,6,8,10,12,20,100];
  const limit=20;
  // Only the main d20 is rolled twice. Each bonus die occurs exactly once.
  function plan({die=20,count=1,mode='normal',base=0,extra='',values={}}={}){
    if(!sides.includes(die)||!Number.isInteger(count)||count<1||count>limit||!Number.isFinite(base))
      throw Error('请检查骰子数量与检定加值');
    if(die!==20||count!==1)mode='normal';
    const primary=mode==='normal'?count:2;
    const dice=[];
    function add(n,d){
      if(!sides.includes(d)||n<1)throw Error('支持 d4、d6、d8、d10、d12、d20 和 d100');
      if(dice.length+n*(d===100?2:1)>limit)throw Error('一次最多投掷 '+limit+' 颗实体骰');
      for(let i=0;i<n;i++){
        if(d===100)dice.push({sides:10,part:'tens'},{sides:10,part:'ones'});
        else dice.push({sides:d});
      }
    }
    add(primary,die);
    const mainSize=dice.length;
    const formula=math.normalize(extra)||'0';
    const lookup=k=>values[k];
    const preview=math.evaluate(formula,lookup,(n,d)=>{add(n,d);return n*(d+1)/2});
    if(preview===null)throw Error('检查额外公式、除数或未填写的属性');
    function total(faces){
      if(faces.length!==dice.length||faces.some((n,i)=>!Number.isInteger(n)||n<1||n>dice[i].sides))
        throw Error('骰子点数无效，请重新掷骰');
      let index=0;
      const take=d=>d===100?(faces[index++]%10*10+faces[index++]%10||100):faces[index++];
      const main=Array.from({length:primary},()=>take(die));
      const kept=mode==='advantage'?Math.max(...main):mode==='disadvantage'?Math.min(...main):main.reduce((a,b)=>a+b,0);
      const extras=[];
      const extraValue=math.evaluate(formula,lookup,(n,d)=>{
        let sum=0;
        for(let i=0;i<n;i++){const face=take(d);extras.push({die:d,face});sum+=face}
        return sum;
      });
      if(extraValue===null)throw Error('掷骰后公式无法计算，请检查除数');
      return {main,kept,base,extraValue,extras,value:Number((kept+base+extraValue).toPrecision(15))};
    }
    return {dice,mainSize,die,count,mode,base,formula,fixed:dice.length===mainSize?preview:null,total};
  }

  const sub=(a,b)=>a.map((v,i)=>v-b[i]);
  const dot=(a,b)=>a.reduce((n,x,i)=>n+x*b[i],0);
  const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
  const unit=v=>v.map(n=>n/Math.hypot(...v));
  const center=points=>[0,1,2].map(i=>points.reduce((s,v)=>s+v[i],0)/points.length);
  const solids=new Map();
  function solid(d){
    if(solids.has(d))return solids.get(d);
    const vertices=[],phi=(1+Math.sqrt(5))/2;
    for(const a of [-1,1]){
      if(d===8)vertices.push([a,0,0],[0,a,0],[0,0,a]);
      for(const b of [-1,1]){
        if(d===4)vertices.push([a,b,a*b]);
        if(d===6||d===12)vertices.push([a,b,1],[a,b,-1]);
        if(d===12||d===20){
          const s=d===12?1/phi:1;
          vertices.push([0,a*s,b*phi],[a*s,b*phi,0],[b*phi,0,a*s]);
        }
      }
    }
    if(d===10){
      const h=1.1,c=Math.cos(Math.PI/5);
      vertices.push([0,0,h],[0,0,-h]);
      for(let i=0;i<10;i++)vertices.push([Math.cos(i*Math.PI/5),Math.sin(i*Math.PI/5),(i%2?1:-1)*h*(1-c)/(1+c)]);
    }
    const radius=Math.max(...vertices.map(v=>Math.hypot(...v)));
    const points=vertices.map(v=>v.map(n=>n/radius));
    // Find supporting planes and wind the corners counterclockwise. The
    // renderer, face reader and convex collider all share this exact mesh.
    const faces=[],seen=new Set(),eps=1e-6;
    for(let i=0;i<points.length;i++)for(let j=i+1;j<points.length;j++)for(let k=j+1;k<points.length;k++){
      const a=points[i],axis=unit(sub(points[j],a));
      let normal=unit(cross(axis,sub(points[k],a)));
      if(dot(a,normal)<0)normal=normal.map(x=>-x);
      const distance=dot(normal,a);
      if(!Number.isFinite(distance)||points.some(v=>dot(v,normal)>distance+eps))continue;
      const indices=points.map((v,n)=>n).filter(n=>Math.abs(dot(points[n],normal)-distance)<eps);
      const key=indices.join(',');
      if(seen.has(key))continue;
      seen.add(key);
      const mid=center(indices.map(n=>points[n])),up=cross(normal,axis);
      const angle=n=>Math.atan2(dot(sub(points[n],mid),up),dot(sub(points[n],mid),axis));
      indices.sort((l,r)=>angle(l)-angle(r));
      const opposite=faces.find(f=>dot(normal,f.normal)<eps-1);
      const value=d===4?1+points.findIndex((v,n)=>!indices.includes(n)):
        opposite?d+1-opposite.value:faces.filter(f=>f.value<=d/2).length+1;
      faces.push({indices,normal,mid,value});
    }
    if(faces.length!==d)throw Error('无法构造骰子');
    const mesh={d,points,faces};
    solids.set(d,mesh);
    return mesh;
  }
  // A tetrahedron is read at its apex, opposite the bottom face.
  function upward(mesh,localVertical){
    const sign=mesh.d===4?-1:1;
    return mesh.faces.reduce((best,f)=>sign*dot(localVertical,f.normal)>sign*dot(localVertical,best.normal)?f:best);
  }
  return {sides,plan,solid,upward};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=DiceModel;
