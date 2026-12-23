'use strict';

(async () => {
  // Public snapshots must never load or autosave a viewer's own card.
  if (document.documentElement.classList.contains('view-only')) return;
  const parameters = new URLSearchParams(location.search);
  const mode = parameters.get('mode');
  const id = parameters.get('id');
  const isCloud = parameters.get('storage') === 'cloud';
  const listUrl = 'characters.html' + (isCloud ? '?storage=cloud' : '');
  let repository = CharacterDB;
  let accountId = null;
  const sheet = document.querySelector('.sheet');
  const toolbar = document.querySelector('.toolbar');
  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'secondary';
  back.textContent = '我的角色';
  toolbar.prepend(back);
  if (!id && mode !== 'new' && mode !== 'import') {
    back.onclick = () => location.assign(listUrl);
    if (typeof CharacterShares !== 'undefined') CharacterShares.setup(ensureSheetId());
    return;
  }

  if (isCloud) {
    sheet.inert = toolbar.inert = true;
    try {
      const user = await Cloud.user();
      if (!user) {
        location.replace('account.html');
        return;
      }
      accountId = user.id;
      repository = Cloud.cards(user);
      window.addEventListener('pageshow', event => {
        if (event.persisted) location.reload();
      });
    } catch (error) {
      toolbar.inert = false;
      back.onclick = () => location.assign(listUrl);
      toast(error.message);
      return;
    }
    sheet.inert = toolbar.inert = false;
  }

  let saved = Boolean(id);
  let revision;
  const storageId = id || ensureSheetId();
  let timer;
  let dirty = false;
  let pending = 0;
  let queue = Promise.resolve();

  function save() {
    clearTimeout(timer);
    if (!dirty) return queue;
    __sheetId = storageId;
    const data = collectData();
    dirty = false;
    pending++;
    queue = queue.catch(() => {}).then(async () => {
      let result;
      if (saved) result=await repository.update(data,revision);
      else {
        result=await repository.create(data);
        saved = true;
        history.replaceState(null, '', 'character.html?id=' + encodeURIComponent(storageId) + (isCloud ? '&storage=cloud' : ''));
      }
      revision=result?.exportedAt||data.exportedAt;
    }).catch(error => {
      dirty = true;
      throw error;
    }).finally(() => pending--);
    return queue;
  }

  function reportError(error) {
    console.error(error);
    toast(error.message?.includes('重新载入')?'其他页面已更新这张卡，请先导出当前编辑再重新载入。':isCloud ? error.message : '本地存档失败，请重试或导出 JSON 备份');
  }

  if (id) {
    sheet.inert = toolbar.inert = true;
    try {
      const data = await repository.get(id);
      if (!data) throw new Error('找不到该角色');
      revision=data.exportedAt||'';
      characterApplyData(data);
    } catch (error) {
      toolbar.inert = false;
      back.onclick = () => location.assign(listUrl);
      toast(error.message || '无法读取本地角色');
      return;
    }
    sheet.inert = toolbar.inert = false;
  }

  if (typeof CharacterShares !== 'undefined') CharacterShares.setup(storageId, accountId);
  if(typeof BroadcastChannel!=='undefined'){
    const updates=new BroadcastChannel('dnd-rule-import');
    updates.onmessage=({data})=>{
      if(data?.id!==storageId||data.accountId!==accountId)return;
      if(dirty||pending)toast('此角色刚导入了规则条目。请先导出当前编辑再重新载入。');
      else location.reload();
    };
  }
  const schedule = () => {
    dirty = true;
    clearTimeout(timer);
    timer = setTimeout(() => save().catch(reportError), isCloud ? 1200 : 350);
  };
  document.addEventListener('input', schedule);
  document.addEventListener('change', event => {
    if (event.target.type !== 'file') schedule();
  });
  document.addEventListener('character-imported', () => {
    __sheetId = storageId;
    schedule();
  });
  sheet.addEventListener('click', event => {
    if (event.target.closest('.prof, #add-summon, .summon-delete, details > summary')) schedule();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) save().catch(reportError);
  });
  window.addEventListener('beforeunload', event => {
    if (!dirty && !pending) return;
    save().catch(reportError);
    event.preventDefault();
    event.returnValue = '';
  });
  back.onclick = async () => {
    try {
      await save();
      location.assign(listUrl);
    } catch (error) { reportError(error); }
  };
  if (isCloud) {
    const saveButton = document.createElement('button');
    saveButton.type = 'button';
    saveButton.textContent = '保存到云端';
    saveButton.onclick = async () => {
      dirty = true;
      saveButton.disabled = true;
      try {
        await save();
        toast('已保存到云端');
      } catch (error) { reportError(error); }
      finally { saveButton.disabled = false; }
    };
    toolbar.insertBefore(saveButton, back.nextSibling);
  }
  if (mode === 'import') toast('点击「读取 JSON」选择角色卡文件');
})();
