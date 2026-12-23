'use strict';

(() => {
  if (!/^https?:$/.test(location.protocol) || window.top !== window) return;

  async function registerWorker() {
    if (!window.isSecureContext || !('serviceWorker' in navigator)) return;
    const registration = await navigator.serviceWorker.register('/sw.js', {
      scope: '/', updateViaCache: 'none'
    });
    // Check for updates after a long editing session without reloading unsaved fields.
    let lastCheck = Date.now();
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || Date.now() - lastCheck < 60 * 60 * 1000) return;
      lastCheck = Date.now();
      registration.update().catch(() => {});
    });
  }
  registerWorker().catch(() => {}); // Storage restrictions must not break installation help.

  const mode = window.matchMedia && window.matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay)');
  const inApp = () => (mode && mode.matches) || navigator.standalone === true;
  const installKey = 'dnd.pwa.installed';
  const button = document.getElementById('install-app');
  const guide = document.getElementById('install-guide');
  let pendingPrompt;
  let installed = false;

  function render() {
    if (!button) return;
    button.hidden = installed || inApp();
    if (button.hidden && guide.open) guide.close();
  }

  function remember(value) {
    // Notify open tabs, but never hide a new page based on a stale storage flag.
    installed = value;
    try {
      if (value) localStorage.setItem(installKey, '1');
      else localStorage.removeItem(installKey);
    } catch {}
    render();
  }

  window.addEventListener('appinstalled', () => {
    pendingPrompt = null;
    remember(true);
  });
  if (inApp()) remember(true);
  if (!button) return;

  function isThisApp(app) {
    if (app.platform !== 'webapp') return false;
    const root = location.origin + '/';
    return app.id === root || app.id === '/' ||
      app.url === root + 'manifest.webmanifest' || app.url === '/manifest.webmanifest';
  }

  async function checkInstalled(prompt = null) {
    if (inApp()) return render();
    if (navigator.getInstalledRelatedApps) {
      try {
        const apps = await navigator.getInstalledRelatedApps();
        if (apps.some(isThisApp)) return remember(true);
      } catch {}
    }
    // A fresh prompt after uninstall supersedes a previous local hint.
    if (prompt && pendingPrompt === prompt) return remember(false);
    render();
  }

  window.addEventListener('beforeinstallprompt', event => {
    if (inApp()) return;
    event.preventDefault();
    pendingPrompt = event;
    checkInstalled(event);
  });
  window.addEventListener('storage', event => {
    if (event.key !== installKey) return;
    installed = event.newValue === '1';
    render();
  });
  if (mode && mode.addEventListener) mode.addEventListener('change', render);
  window.addEventListener('pageshow', event => {
    if (event.persisted) checkInstalled();
  });
  window.addEventListener('focus', () => checkInstalled());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) checkInstalled();
  });

  // This deferred script runs before large images finish loading. A slow or
  // unavailable install-status API should not prevent access to the guide.
  render();
  checkInstalled();

  function instructions() {
    const ua = navigator.userAgent;
    if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) {
      return [
        '在 Safari 打开本站，轻点“分享”。',
        '选择“添加到主屏幕”。找不到时，向下滚动并轻点“编辑操作”。',
        '如有“作为网页 App 打开”选项，请开启它，再轻点“添加”。'
      ];
    }
    if (/Android|MiuiBrowser|MQQBrowser/i.test(ua)) {
      return [
        '打开浏览器菜单，查找“安装应用”“添加到桌面”或“添加到主屏幕”。',
        '如果有“安装”选项，选择它并确认。桌面快捷方式可能仍在浏览器中打开。',
        '若没有安装选项，可用 Chrome 打开本站，选择“添加到主屏幕”再选“安装”。'
      ];
    }
    if (/Macintosh/.test(ua) && /Version\/.+Safari\//.test(ua)) {
      return [
        '在 Safari 的“文件”菜单中选择“添加到程序坞”。',
        '确认名称并点按“添加”。若没有这个选项，请使用新版 Chrome 或 Edge。'
      ];
    }
    if (/Firefox\//.test(ua) && /Windows/.test(ua)) {
      return [
        '在 Firefox 地址栏选择将此网站添加到任务栏的按钮。',
        '确认添加后，从任务栏打开。若没有这个选项，请使用新版 Chrome 或 Edge。'
      ];
    }
    return [
      '在 Chrome 或 Edge 中，点击地址栏右侧的安装图标。',
      '也可在浏览器菜单的“投放、保存和分享”或“应用”中选择安装此网站。',
      '确认名称并点击“安装”。'
    ];
  }

  button.addEventListener('click', async event => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (pendingPrompt) {
      event.preventDefault();
      const prompt = pendingPrompt;
      pendingPrompt = null;
      try {
        await prompt.prompt();
        const choice = await prompt.userChoice;
        if (choice.outcome === 'accepted') remember(true);
        return;
      } catch {
        // The original link was cancelled, so explicitly open the HTML guide.
        location.hash = button.hash;
        return;
      }
    }

    // Keep the plain link functional in browsers without native dialogs.
    if (!guide.showModal) return;
    const list = guide.querySelector('ol');
    list.textContent = '';
    for (const text of instructions()) {
      const item = document.createElement('li');
      item.textContent = text;
      list.appendChild(item);
    }
    guide.showModal();
    event.preventDefault();
  });
  guide.addEventListener('click', event => {
    if (event.target !== guide) return;
    const bounds = guide.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) guide.close();
  });
})();
