'use strict';

/* Public links contain only the read key, kept in the URL fragment. The
   independent management key stays in the creator's browser, outside card data. */
const CharacterShares = (() => {
  const keyPattern = /^[a-f0-9]{48}$/;
  const formatTime = new Intl.DateTimeFormat('zh-CN', {dateStyle:'short',timeStyle:'short'});
  const viewMode = document.documentElement.classList.contains('view-only');

  function showDates(container, updatedAt, expiresAt) {
    const label = (prefix, ms) => {
      const el = document.createElement('time');
      el.dateTime = new Date(ms).toISOString();
      el.textContent = prefix + formatTime.format(ms);
      return el;
    };
    container.replaceChildren(label('更新于 ', updatedAt), ' ', label('有效至 ', expiresAt));
  }

  function collectSnapshot() {
    const card = characterCollectData({share:true});
    // Imported spells may carry extra fields for JSON round-trips. Include only
    // information shown on the sheet in the share request.
    for (const [level, entries] of Object.entries(card.spellbook.spells)) {
      card.spellbook.spells[level] = entries.map(spell => {
        const item = {};
        for (const key of ['name','school','duration','description']) item[key] = String(spell[key] ?? '');
        for (const key of ['nameHTML','durationHTML','descriptionHTML']) {
          if (spell[key] != null) item[key] = safeRichHTML(spell[key]);
        }
        for (const key of ['concentration','ritual','prepared','alwaysPrepared']) item[key] = Boolean(spell[key]);
        item.components = Object.fromEntries(Object.keys(spellComponentLabels).map(k => [k, Boolean(spell.components?.[k])]));
        if (spell.ruleRef) item.ruleRef = {
          source:String(spell.ruleRef.source ?? ''), ruleset:String(spell.ruleRef.ruleset ?? '')
        };
        return item;
      });
    }
    return card;
  }

  async function request(method, key, card) {
    const headers = {};
    if (key) headers.Authorization = 'Bearer ' + key;
    if (card) headers['Content-Type'] = 'application/json';
    const response = await fetch('/api/shares', {
      method, headers, credentials:'omit', cache:'no-store', redirect:'error', referrerPolicy:'no-referrer',
      body: card ? JSON.stringify(card) : undefined
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result) {
      const error = new Error(result?.error || '查看链接服务不可用，请稍后重试');
      error.expired = response.status === 404 && Boolean(result?.error);
      throw error;
    }
    return result;
  }

  function viewURL(viewKey) {
    const url = new URL('character.html', location.href);
    url.search = '?view';
    url.hash = viewKey;
    return url.href;
  }

  function setup(storageId, account) {
    const trigger = document.querySelector('#share-card');
    const scope = account ? 'cloud:' + account : 'local';
    const storageKey = 'dnd.share.v1:' + scope + ':' + storageId;
    const dialog = document.createElement('dialog');
    dialog.className = 'share-dialog';
    dialog.setAttribute('aria-labelledby','share-title');
    dialog.innerHTML = `
      <header><h2 id="share-title">分享查看链接</h2>
        <button type="button" class="close-share" aria-label="关闭" autofocus>×</button>
      </header>
      <p class="share-intro">任何拿到链接的人都能免登录查看这份快照，无法修改原角色。后续编辑不会自动同步。</p>
      <div class="share-notice">生成或更新时会上传当前整张角色卡，包括玩家名称、立绘、背景故事和备注。分享前请检查隐私内容。</div>
      <div class="share-existing" hidden>
        <label for="view-url">只读链接</label>
        <div class="share-row"><input id="view-url" type="url" readonly spellcheck="false">
          <button type="button" class="share-primary" data-copy>复制链接</button>
        </div>
        <p class="share-date"></p>
        <a data-preview target="_blank" rel="noopener noreferrer">预览查看页 ↗</a>
      </div>
      <p class="share-policy">链接有效期为 30 天，更新后重新计时。请在当前浏览器管理链接，清除网站数据后将无法撤销。</p>
      <p class="share-status" role="status" aria-live="polite"></p>
      <footer>
        <button type="button" class="revoke" hidden>撤销链接</button>
        <button type="button" class="share-primary" data-publish>生成查看链接</button>
      </footer>`;
    document.body.append(dialog);
    const find = sel => dialog.querySelector(sel);
    const publish = find('[data-publish]'), remove = find('.revoke'), copy = find('[data-copy]');
    const url = find('#view-url'), status = find('.share-status');
    let current = null, pending = false;

    function draw() {
      find('.share-existing').hidden = remove.hidden = !current;
      url.value = current ? viewURL(current.viewKey) : '';
      if (current) {
        find('[data-preview]').href = url.value;
        showDates(find('.share-date'), current.updatedAt, current.expiresAt);
      } else find('[data-preview]').removeAttribute('href');
      publish.textContent = current ? '更新快照' : '生成查看链接';
    }
    function message(text, error = false) {
      status.textContent = text;
      status.classList.toggle('error', error);
    }
    function busy(value) {
      pending = value;
      publish.disabled = remove.disabled = copy.disabled = value;
      find('.close-share').disabled = value;
    }

    trigger.disabled = false;
    trigger.addEventListener('click', () => {
      current = null;
      message('');
      busy(false);
      dialog.showModal();
      draw();
      if (!/^https?:$/.test(location.protocol)) {
        message('请从已部署的网站打开角色卡，再生成可跨设备访问的链接。', true);
        publish.disabled = true;
        return;
      }
      try {
        const item = JSON.parse(localStorage.getItem(storageKey) || 'null');
        if (item && keyPattern.test(item.viewKey) && keyPattern.test(item.manageKey) &&
            Number.isFinite(item.updatedAt) && Number.isFinite(item.expiresAt)) {
          current = item;
          draw();
          if (item.expiresAt <= Date.now()) {
            message('上次分享已过期，可以重新生成。');
            localStorage.removeItem(storageKey);
            current = null;
            draw();
          }
        }
      } catch {
        message('请允许本站保存链接管理信息，然后重试。', true);
        publish.disabled = true;
      }
    });
    find('.close-share').onclick = () => dialog.close();
    dialog.addEventListener('cancel', e => { if (pending) e.preventDefault() });
    url.onclick = () => url.select();
    copy.onclick = async () => {
      url.select();
      try {
        await navigator.clipboard.writeText(url.value);
        message('已复制查看链接。');
      } catch {
        url.focus(); url.select();
        message('链接已选中，请按 Ctrl+C 或长按复制。');
      }
    };

    async function change(method) {
      if (pending) return;
      busy(true);
      message(method === 'DELETE' ? '正在撤销…' : '正在保存分享快照…');
      try {
        const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
        if ((saved?.manageKey || null) !== (current?.manageKey || null)) {
          message('此链接已在其他标签页变更，请关闭并重新打开。', true);
          return;
        }
        if (method === 'POST') {
          // Test write access before creating anything remotely.
          localStorage.setItem(storageKey + ':check','1');
          localStorage.removeItem(storageKey + ':check');
        }
        const card = method === 'DELETE' ? undefined : collectSnapshot();
        const result = await request(method, current?.manageKey, card);
        if (method === 'DELETE') {
          current = null;
          localStorage.removeItem(storageKey);
          message('已撤销。原链接无法再打开这份快照。');
        } else {
          const next = {...current, ...result};
          if (!keyPattern.test(next.viewKey) || !keyPattern.test(next.manageKey)) throw new Error('生成链接失败');
          try { localStorage.setItem(storageKey, JSON.stringify(next)) }
          catch (error) {
            if (method === 'POST') await request('DELETE', next.manageKey);
            throw error;
          }
          current = next;
          message(method === 'POST' ? '查看链接已生成，可以复制发送。' : '快照已更新，原链接继续有效。');
        }
        draw();
      } catch (error) {
        if (error.expired && current) {
          current = null;
          localStorage.removeItem(storageKey);
          draw();
        }
        message(error instanceof TypeError ? '连接失败，请检查网络后重试。' : error.message, true);
      } finally { busy(false) }
    }
    publish.onclick = () => {
      if (!current) change('POST');
      else if (confirm('要用当前角色卡更新快照吗？已收到链接的人也会看到新内容。')) change('PUT');
    };
    remove.onclick = () => {
      if (confirm('撤销后，所有人都将无法再通过此链接查看角色卡。确定撤销吗？')) change('DELETE');
    };
  }

  function lockSheet(sheet) {
    // Keep the browser's native details/summary disclosure controls and text selection.
    for (const el of sheet.querySelectorAll('.rich-editor')) {
      const text = el.cloneNode(true);
      for (const attr of ['contenteditable','role','aria-multiline','inputmode','autofocus','data-placeholder']) text.removeAttribute(attr);
      el.replaceWith(text);
    }
    for (const el of sheet.querySelectorAll('input, textarea, select, button:not(#modifier-toggle):not(#fracture-toggle)')) el.disabled = true;
    for (const el of sheet.querySelectorAll('.feature-category-footer,.feature-entry-actions,.summon-card-actions,.summon-add,#add-spell,.portrait-controls,.spell-entry-actions button,.spell-matches,.auto-hint,.edit-hint')) el.remove();
    for (const el of sheet.querySelectorAll('.prof')) el.title = el.getAttribute('aria-label');
    const portrait = sheet.querySelector('#portrait-box');
    if (!portrait.classList.contains('has-image')) {
      portrait.querySelector('.portrait-placeholder').textContent = '暂无角色立绘';
    }
    portrait.replaceWith(portrait.cloneNode(true));
    for (const link of sheet.querySelectorAll('.rail a')) {
      const section = document.querySelector(link.hash);
      // Keep the chapter icon when replacing href so the view key survives navigation.
      link.style.setProperty('--sprite',getComputedStyle(link).getPropertyValue('--sprite'));
      link.href = location.href;
      link.addEventListener('click', e => { e.preventDefault(); section.scrollIntoView() });
    }
    for (const level of sheet.querySelectorAll('.spell-level')) {
      if (level.classList.contains('empty') && level.dataset.spellLevel !== '0') level.hidden = true;
    }
  }

  async function show() {
    const toolbar = document.querySelector('.toolbar');
    const sheet = document.querySelector('.sheet');
    const heading = document.createElement('strong');
    const description = document.createElement('span');
    toolbar.replaceChildren(heading,description);
    toolbar.setAttribute('aria-label','查看角色卡');
    heading.textContent = '只读查看';
    description.setAttribute('role','status');
    description.textContent = '正在读取角色卡…';
    document.querySelector('#spell-dialog').remove();
    const key = location.hash.slice(1);
    window.addEventListener('hashchange', () => location.reload());
    window.addEventListener('pageshow', e => { if (e.persisted) location.reload() });
    try {
      if (!keyPattern.test(key)) throw new Error('链接不完整，请向分享者索取完整的查看链接。');
      const {card, updatedAt, expiresAt} = await request('GET',key);
      characterApplyData(card);
      // Preserve catalog-derived values captured by the sender without re-querying
      // the rules service or allowing it to change a shared snapshot.
      for (const control of autoFields()) {
        const value = card.automation?.overrides?.[control.dataset.auto]?.value;
        if (value !== undefined) { control.value = value; restoreRichEditor(control) }
      }
      updateHpVisual();
      refreshKeywordDisplays();
      lockSheet(sheet);
      const name = String(card.identity.name || '').trim() || '未命名角色';
      document.title = name + ' · 只读角色卡';
      sheet.querySelector('h1').textContent = name;
      sheet.querySelector('.hero-note').textContent = '角色卡只读快照';
      showDates(description, updatedAt, expiresAt);
      document.documentElement.classList.remove('view-loading');
      queueRadar();
    } catch (error) {
      sheet.remove();
      heading.textContent = '无法查看角色卡';
      description.textContent = error instanceof TypeError ? '读取失败，请稍后重试或向分享者索取新链接。' : error.message;
      document.title = '无法查看角色卡';
    }
  }

  if (viewMode) show();
  return {setup, viewMode};
})();
