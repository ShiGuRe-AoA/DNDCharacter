import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const read = path => readFileSync(new URL('..' + path, import.meta.url));
const origin = 'https://dndcharacter.shigure-aoa.site';
const art = '/assets/grove/stream.webp';

test('all pages install one standalone app with correctly sized public icons', () => {
  const manifest = JSON.parse(read('/manifest.webmanifest'));
  assert.equal(manifest.name, '四叶草');
  assert.equal(manifest.short_name, '四叶草');
  assert.equal(manifest.display, 'standalone');
  assert.deepEqual([manifest.start_url, manifest.scope, manifest.id], ['/', '/', '/']);
  assert.equal(manifest.related_applications[0].id, new URL(manifest.id, origin).href);
  const titles = { index: '四叶草 · D&amp;D 角色卡', characters: '我的角色', account: '账号', character: '角色编辑', rules: '规则书' };
  for (const [page, title] of Object.entries(titles)) {
    const html = read('/' + page + '.html').toString();
    assert.ok(html.includes('<title>' + title + '</title>'));
    assert.ok(html.includes('name="apple-mobile-web-app-title" content="四叶草"'));
    assert.match(html, /rel="manifest" href="\/manifest.webmanifest"/);
    assert.match(html, /rel="apple-touch-icon" sizes="180x180" href="\/assets\/grove\/apple-touch-icon.png"/);
    assert.match(html, /src="\/js\/pwa\.js(?:\?v=\d+)?"/);
  }
  for (const file of ['sw.js', 'manifest.webmanifest', '_headers']) {
    assert.ok(read('/.assetsignore').toString().split(/\r?\n/).includes('!/' + file));
  }
  for (const [size, purpose] of [[192, 'any'], [512, 'any'], [512, 'maskable'], [180, 'apple']]) {
    const src = purpose === 'apple' ? '/assets/grove/apple-touch-icon.png'
      : manifest.icons.find(icon => icon.sizes === size + 'x' + size && icon.purpose === purpose).src;
    const png = read(src);
    assert.equal(png.toString('ascii', 1, 4), 'PNG');
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
});

test('the footer contains a visible installation link and usable instructions without JavaScript', () => {
  const html = read('/index.html').toString();
  const footer = html.match(/<div class="colophon wrap">([\s\S]*?)<\/div>/)[1];
  assert.match(footer, /<a id="install-app" href="#install-help">[\s\S]*安装应用/);
  assert.match(html, /<section id="install-help"[\s\S]*添加到桌面[\s\S]*收起说明/);
  assert.equal((html.match(/id="install-app"/g) || []).length, 1);
});

function mobileHome({ standalone = false, saved = false, lookup } = {}) {
  const button = { hidden: false, addEventListener() {} };
  const window = { isSecureContext: true, addEventListener() {} };
  window.top = window;
  const document = {
    getElementById: id => id === 'install-app' ? button : { open: false, addEventListener() {} },
    addEventListener() {}
  };
  runInNewContext(read('/js/pwa.js').toString(), {
    window, document, location: { protocol: 'https:', origin },
    navigator: { standalone, getInstalledRelatedApps: lookup },
    localStorage: {
      getItem: () => saved ? '1' : null,
      setItem() { saved = true; },
      removeItem() { saved = false; }
    }
  });
  return button;
}

test('mobile installation help is reachable before images and browser status finish loading', () => {
  assert.equal(mobileHome({ lookup: () => new Promise(() => {}) }).hidden, false);
  assert.equal(mobileHome({ standalone: true }).hidden, true);
});

test('a stale hint or unrelated app cannot hide the link on a phone', async () => {
  const removed = mobileHome({ saved: true, lookup: async () => [] });
  const unknown = mobileHome({ saved: true });
  const other = mobileHome({ lookup: async () => [{ platform: 'webapp', id: origin + '/other' }] });
  const installed = mobileHome({ lookup: async () => [{ platform: 'webapp', url: origin + '/manifest.webmanifest' }] });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(removed.hidden, false);
  assert.equal(unknown.hidden, false);
  assert.equal(other.hidden, false);
  assert.equal(installed.hidden, true);
});

function worker() {
  const listeners = {};
  const removed = [];
  const saved = new Map();
  const cache = {
    put: async (key, response) => saved.set(key, response),
    delete: async key => saved.delete(key)
  };
  const env = {
    URL,
    self: {
      location: { origin }, clients: { claim: async () => {} },
      addEventListener: (name, handler) => { listeners[name] = handler; }
    },
    caches: {
      open: async () => cache,
      match: async key => saved.get(key)?.clone(),
      keys: async () => ['dnd-grove-art-obsolete', 'other-app'],
      delete: async key => removed.push(key)
    }
  };
  runInNewContext(read('/sw.js').toString(), env);
  async function load(path, overrides = {}) {
    let result;
    const writes = [];
    listeners.fetch({
      request: { url: new URL(path, origin).href, method: 'GET', destination: 'image',
        headers: new Headers(), ...overrides },
      respondWith: promise => { result = promise; },
      waitUntil: promise => writes.push(promise)
    });
    const response = await result;
    await Promise.all(writes);
    return response;
  }
  return { env, load, saved, removed, listeners };
}

test('service worker bypasses documents, APIs, non-public and non-image requests', async () => {
  const { load } = worker();
  for (const path of ['/', '/account', '/character.html?view#key', '/api/session', '/api/characters',
    '/api/rules', '/js/pwa.js', '/assets/grove/upload.png', art + '?token=x', 'https://example.org' + art]) {
    assert.equal(await load(path), undefined);
  }
  for (const overrides of [{ method: 'POST' }, { destination: '' }, { destination: 'document' },
    { cache: 'no-store' }, { headers: new Headers({ Authorization: 'private' }) },
    { headers: new Headers({ Range: 'bytes=0-99' }) }]) {
    assert.equal(await load(art, overrides), undefined);
  }
});

test('revalidate public images, fall back only on network errors, clean only our old caches', async () => {
  const { env, saved, load, listeners, removed } = worker();
  let version = 'first';
  env.fetch = async (path, options) => {
    assert.equal(path, art);
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.cache, 'no-cache');
    return image(version);
  };
  await load(art);
  version = 'updated';
  assert.equal(await (await load(art)).text(), 'updated');
  assert.equal(saved.size, 1);
  env.fetch = async () => { throw new Error('offline'); };
  assert.equal(await (await load(art)).text(), 'updated');
  env.fetch = async () => new Response(null, { status: 404 });
  assert.equal((await load(art)).status, 404);
  assert.equal(saved.size, 0);
  let done;
  listeners.activate({ waitUntil: promise => { done = promise; } });
  await done;
  assert.deepEqual(removed, ['dnd-grove-art-obsolete']);
});

function image(body, headers = {}) {
  const response = new Response(body, { headers: { 'Content-Type': 'image/webp', ...headers } });
  // Node's synthetic responses use "default" instead of the browser's same-origin type.
  Object.defineProperty(response, 'type', { value: 'basic' });
  return response;
}

test('never store private, credential-varying or unexpected responses under an artwork URL', async () => {
  const { env, saved, load } = worker();
  for (const headers of [{ 'Cache-Control': 'private' }, { 'Cache-Control': 'no-store' },
    { Vary: 'Cookie' }, { Vary: 'Authorization' }, { 'Content-Type': 'text/html' }]) {
    env.fetch = async () => image('sensitive', headers);
    await load(art);
    assert.equal(saved.size, 0);
  }
});
