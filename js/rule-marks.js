'use strict';

const RuleMarks=(()=>{
  const node=(tag,text,cls)=>{
    const el=document.createElement(tag);
    if(text!=null)el.textContent=text;
    if(cls)el.className=cls;
    if(tag==='button')el.type='button';
    return el;
  };
  const date=new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
  function label(card){
    const i=card.identity||{},time=Date.parse(card.exportedAt);
    return [i.name||'未命名角色',i.classText||i.className,i.race,Number.isFinite(time)?date.format(time):'',card.sheetId.slice(-5)].filter(Boolean).join(' · ');
  }
  function setup(getPack,notify){
    const header=document.getElementById('marked'),counter=document.getElementById('marked-count');
    const detail=document.getElementById('mark');
    let marked=RuleImport.marks();
    const dialog=node('dialog');
    dialog.id='marks-dialog';dialog.setAttribute('aria-labelledby','marks-title');
    dialog.innerHTML='<div class="marks-head"><h2 id="marks-title">添加到角色卡</h2><button type="button" data-close aria-label="关闭标记列表">×</button></div>'+
      '<div class="marks-scroll"><div class="marks-bar"><strong id="mark-count"></strong><button type="button" id="mark-clear">清空所有标记</button></div>'+
      '<div id="mark-list"></div><section id="mark-target"><div class="marks-bar"><h3>选择目标角色</h3><button type="button" id="mark-refresh">刷新角色</button></div>'+
      '<div class="mark-selects"><select id="mark-store" aria-label="存档位置"><option value="local">本机存档</option><option value="cloud">云端存档</option></select>'+
      '<select id="mark-character" aria-label="目标角色"></select></div>'+
      '<p id="mark-note"></p><div id="mark-preview" aria-live="polite"></div>'+
      '<label id="mark-consent" hidden><input type="checkbox">我已核对并同意以上变更</label></section>'+
      '<p id="mark-status" role="status"></p></div>'+
      '<div class="marks-actions"><button type="button" data-close>取消</button>'+
      '<button type="button" id="mark-apply" disabled>添加到角色卡</button><a id="mark-link" hidden>打开角色卡</a></div>';
    document.body.append(dialog);
    const $=id=>dialog.querySelector('#mark-'+id);
    const store=$('store'),choice=$('character'),apply=$('apply'),list=$('list'),status=$('status');
    const consent=$('consent').querySelector('input');
    const buttons=dialog.querySelectorAll('[data-close]');
    let index,repository,accountId,original,preview,items=[],busy=false,loading=0,selecting=0,reading=0;
    function paint(btn){
      const on=marked.has(btn.dataset.rule);
      btn.setAttribute('aria-pressed',String(on));
      btn.textContent=btn===detail?(on?'✓ 已标记':'＋ 标记'):(on?'✓':'＋');
      btn.title=(on?'取消标记':'标记')+'「'+btn.dataset.name+'」';
      btn.setAttribute('aria-label',btn.title);
    }
    function bind(btn,r){
      btn.dataset.rule=r.id;btn.dataset.name=r.zh;
      btn.onclick=()=>{
        RuleImport.toggle(r.id);
        notify(marked.has(r.id)?'已标记 '+r.zh:'已取消标记');
      };
      paint(btn);return btn;
    }
    function refresh(){
      marked=RuleImport.marks();
      counter.textContent=String(marked.size);
      header.classList.toggle('has-marks',!!marked.size);
      document.querySelectorAll('.mark-toggle,#mark[data-rule]').forEach(paint);
    }
    function resetPreview(){
      preview=null;apply.disabled=true;consent.checked=false;
      $('preview').replaceChildren();$('consent').hidden=true;
    }
    function plan(){
      resetPreview();
      if(!original||!items.length||!index||items.some(r=>!r))return;
      try{
        preview=RuleImport.plan(original,items,index,RuleLibrary);
        for(const change of preview.changes)$('preview').append(node('p',change));
        for(const warning of preview.warnings)$('preview').append(node('p',warning,'mark-warning'));
        $('consent').hidden=!preview.warnings.length;
        apply.disabled=!!preview.warnings.length;
        apply.textContent='添加到「'+(original.identity.name||'未命名角色')+'」';
      }catch(error){$('preview').append(node('p',error.message,'mark-warning'))}
    }
    function renderList(){
      list.replaceChildren();status.textContent='';
      $('count').textContent='已标记 '+marked.size+' 项';
      $('target').hidden=$('clear').hidden=!marked.size;
      items=[...marked].map(id=>index?.ids.get(id));
      if(!marked.size)list.append(node('p','在词条旁点「＋」即可标记，跨分类选择后可一次添加。'));
      else if(!index)list.append(node('p','正在读取标记…'));
      else for(const id of marked){
        const r=index.ids.get(id);
        const row=node('div',null,'marked-entry'),text=node('div');
        text.append(node('strong',r?.zh||'词条暂不可用'),node('small',r?r.book+' → '+RuleImport.targets[r.kind]:id));
        const remove=node('button','移除');
        remove.setAttribute('aria-label','移除 '+(r?.zh||id));
        remove.onclick=()=>RuleImport.remove([id]);
        row.append(text,remove);list.append(row);
      }
      if(index&&items.some(r=>!r)){
        const retry=node('button','重新加载');
        retry.onclick=loadIndex;
        status.append('部分词条暂不可用。请重试或移除这些标记。',retry);
      }
      plan();
    }
    async function loadIndex(){
      const seq=++reading;
      index=null;renderList();
      if(!marked.size)return;
      try{
        // The current search and pack checkboxes must not hide earlier marks.
        const packs=await Promise.all(['2024','2014','third'].map(getPack));
        if(seq!==reading)return;
        index=RuleLibrary.build({schema:'dnd-local-rules',version:2,records:packs.flat()},{remote:true});
        renderList();
      }catch{
        if(seq!==reading)return;
        const retry=node('button','重试');
        retry.onclick=loadIndex;
        list.replaceChildren(node('p','暂时无法载入标记，标记仍保留。'),retry);
      }
    }
    function noteLink(text,url,action){
      const link=node('a',action);link.href=url;link.target='_blank';link.rel='noopener';
      $('note').replaceChildren(text,' ',link);
    }
    async function targets(){
      const seq=++loading;
      selecting++;original=repository=null;accountId=null;resetPreview();
      apply.textContent='添加到角色卡';choice.disabled=true;
      choice.replaceChildren(new Option('请选择角色…',''));
      $('note').textContent='正在读取角色…';
      if(!marked.size)return;
      try{
        const cloud=store.value==='cloud';
        const account=cloud?await Cloud.user():null;
        if(seq!==loading)return;
        if(cloud&&!account){noteLink('请登录后刷新角色列表。','account.html','前往登录');return}
        const repo=cloud?Cloud.cards(account):CharacterDB;
        const cards=await repo.getAll();
        if(seq!==loading)return;
        repository=repo;accountId=account?.id||null;
        const available=cards.filter(c=>c?.sheetId&&c.identity&&c.version===9&&c.schema==='dnd-character-sheet');
        available.sort((a,b)=>Date.parse(b.exportedAt)-Date.parse(a.exportedAt));
        for(const card of available)choice.add(new Option(label(card),card.sheetId));
        if(!available.length){
          noteLink('没有可用的角色。请先创建或保存角色，再刷新列表。','characters.html'+(cloud?'?storage=cloud':''),'我的角色');
          return;
        }
        choice.disabled=false;$('note').textContent='请选择要接收条目的角色。已有的同一规则条目将保留。';
      }catch(error){if(seq===loading)$('note').textContent=error.message||'存档读取失败，请重试。'}
    }
    choice.onchange=async()=>{
      const seq=++selecting;original=null;resetPreview();status.textContent='';
      apply.textContent='添加到角色卡';$('note').textContent='';
      if(!choice.value)return;
      try{
        const card=await repository.get(choice.value);
        if(seq!==selecting)return;
        if(!card||card.sheetId!==choice.value)throw Error('找不到所选角色，请刷新列表。');
        original=card;plan();
      }catch(error){if(seq===selecting)$('note').textContent=error.message}
    };
    consent.onchange=()=>{apply.disabled=!preview||!consent.checked};
    store.onchange=targets;$('refresh').onclick=targets;
    $('clear').onclick=()=>{
      if(confirm('清空所有标记？收藏和角色卡不会受影响。'))RuleImport.remove(marked);
    };
    function lock(value){
      busy=value;
      for(const button of dialog.querySelectorAll('button,select,input'))button.disabled=value;
    }
    apply.onclick=async()=>{
      if(busy||!original||!preview||choice.value!==original.sheetId||(!consent.checked&&preview.warnings.length))return;
      const snapshot=[...marked];
      if(JSON.stringify(snapshot)!==JSON.stringify([...RuleImport.marks()])){refresh();renderList();return}
      const cloud=store.value==='cloud';
      lock(true);status.textContent='正在读取规则正文…';
      try{
        const pending=preview.required.filter(r=>r.kind!=='class'&&r.kind!=='subclass');
        let n=0;
        await Promise.all(Array.from({length:Math.min(4,pending.length)},async()=>{
          while(n<pending.length)await index.read(pending[n++]);
        }));
        const {card}=RuleImport.plan(original,items,index,RuleLibrary);
        if(JSON.stringify(snapshot)!==JSON.stringify([...RuleImport.marks()]))throw Error('标记列表已变更。');
        status.textContent='正在保存角色卡…';
        card.exportedAt=new Date().toISOString();
        await repository.update(card,original.exportedAt||'');
        RuleImport.remove(snapshot);
        try{
          const updates=new BroadcastChannel('dnd-rule-import');
          updates.postMessage({id:card.sheetId,accountId});updates.close();
        }catch{/* Revision checks still protect open editors without channel support. */}
        lock(false);
        $('target').hidden=$('clear').hidden=apply.hidden=true;
        $('count').textContent='已保存到「'+(card.identity.name||'未命名角色')+'」';
        list.replaceChildren(node('p','已处理 '+snapshot.length+' 项标记。'),...preview.changes.map(change=>node('p',change)));
        status.textContent='';buttons[1].textContent='完成';
        $('link').href='character.html?id='+encodeURIComponent(card.sheetId)+(cloud?'&storage=cloud':'');
        $('link').hidden=false;
      }catch(error){
        lock(false);original=null;choice.value='';refresh();renderList();
        status.textContent=(error.message||'保存未完成')+' 标记已保留，请重新选择角色后重试。';
        status.scrollIntoView({block:'nearest'});
      }
    };
    function open(){
      if(dialog.open)return;
      refresh();original=null;index=null;
      apply.hidden=false;$('link').hidden=true;buttons[1].textContent='取消';
      loadIndex();targets();dialog.showModal();dialog.querySelector('.marks-scroll').scrollTop=0;
    }
    for(const b of buttons)b.onclick=()=>dialog.close();
    dialog.oncancel=e=>{if(busy)e.preventDefault()};
    dialog.onclose=()=>{loading++;selecting++;reading++;original=repository=preview=index=null;items=[];choice.replaceChildren()};
    function changed(){
      refresh();
      if(dialog.open&&!busy&&!apply.hidden){
        if(!index){loadIndex();targets()}else renderList();
      }
    }
    window.addEventListener('rule-marks-changed',changed);
    window.addEventListener('storage',e=>{if(!e.key||e.key===RuleImport.key)changed()});
    header.onclick=open;refresh();
    if(new URLSearchParams(location.search).has('marks'))queueMicrotask(open);
    return {
      button:r=>bind(node('button','','mark-toggle'),r),
      detail:r=>{detail.hidden=!r||!RuleImport.eligible(r.kind);if(!detail.hidden)bind(detail,r)}
    };
  }
  return {setup};
})();
