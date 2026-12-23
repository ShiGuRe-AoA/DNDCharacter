import { libraryRequest } from './rules-api.mjs';

const COOKIE = '__Host-dnd_session';
const SESSION_AGE = 7 * 24 * 60 * 60;
const MAX_CARD_BYTES = 1_800_000;
const encoder = new TextEncoder();
const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
const random = size => hex(crypto.getRandomValues(new Uint8Array(size)));
const hashToken = async token => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(token))));

function json(value, status = 200, headers = {}) {
  return Response.json(value, { status, headers: {
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers
  } });
}

function fail(status, message) {
  throw json({ error: message }, status);
}

function cookie(token, age) {
  return COOKIE + '=' + token + '; Path=/; Max-Age=' + age + '; HttpOnly; Secure; SameSite=Lax';
}

async function readBody(request, limit) {
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) {
    fail(415, '请使用 JSON 格式');
  }
  if (!request.body) fail(400, '缺少请求内容');
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let body = '';
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      fail(413, '文件过大，请缩小角色立绘后重试');
    }
    body += decoder.decode(value, { stream: true });
  }
  try { return JSON.parse(body + decoder.decode()); }
  catch { fail(400, '无法读取 JSON'); }
}

async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({
    name: 'PBKDF2', salt: encoder.encode(salt), iterations: 100000, hash: 'SHA-256'
  }, key, 256)));
}

async function session(db, tokenHash) {
  if (!tokenHash) return null;
  return db.prepare(`
    SELECT users.id, users.username FROM sessions JOIN users ON users.id = sessions.user_id
    WHERE sessions.token_hash = ? AND sessions.expires_at > ?
  `).bind(tokenHash, Date.now()).first();
}

async function signIn(db, request, register, previousTokenHash) {
  const body = await readBody(request, 4096);
  const username = typeof body?.username === 'string' ? body.username.trim() : '';
  const password = body?.password;
  const key = username.normalize('NFKC').toLowerCase();
  if (!/^[\p{L}\p{N}_-]{1,32}$/u.test(key) || typeof password !== 'string' || !password || password.length > 128) {
    fail(400, '用户名限 1–32 个字母、数字、下划线或连字符；密码限 1–128 个字符');
  }
  let user;
  if (register) {
    user = { id: crypto.randomUUID(), username };
    const salt = random(16);
    const hash = await passwordHash(password, salt);
    const result = await db.prepare(`
      INSERT INTO users (id, username, username_key, salt, password_hash) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(username_key) DO NOTHING
    `).bind(user.id, username, key, salt, hash).run();
    if (!result.meta.changes) fail(409, '用户名已被使用');
  } else {
    const row = await db.prepare('SELECT id, username, salt, password_hash FROM users WHERE username_key = ?').bind(key).first();
    const hash = await passwordHash(password, row?.salt || '00000000000000000000000000000000');
    if (!row || !crypto.subtle.timingSafeEqual(encoder.encode(hash), encoder.encode(row.password_hash))) {
      fail(401, '用户名或密码错误');
    }
    user = { id: row.id, username: row.username };
  }
  const token = random(32);
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at <= ? OR token_hash = ?').bind(Date.now(), previousTokenHash || ''),
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
      .bind(await hashToken(token), user.id, Date.now() + SESSION_AGE * 1000)
  ]);
  return json({ user }, register ? 201 : 200, { 'Set-Cookie': cookie(token, SESSION_AGE) });
}

async function characterRequest(db, request, user, id) {
  const method = request.method;
  if (request.headers.get('X-DND-Account') !== user.id) fail(409, '登录账号已变更，请刷新页面后重试');
  if (id && !/^[A-Za-z0-9_-]{1,80}$/.test(id)) fail(404, '找不到角色卡');
  if (method === 'GET') {
    if (!id) {
      const { results } = await db.prepare('SELECT data FROM characters WHERE owner_id = ? ORDER BY updated_at DESC').bind(user.id).all();
      return json(results.map(row => JSON.parse(row.data)));
    }
    const row = await db.prepare('SELECT data FROM characters WHERE owner_id = ? AND sheet_id = ?').bind(user.id, id).first();
    if (!row) fail(404, '找不到角色卡');
    return json(JSON.parse(row.data));
  }
  if (method === 'DELETE' && id) {
    const result = await db.prepare('DELETE FROM characters WHERE owner_id = ? AND sheet_id = ?').bind(user.id, id).run();
    if (!result.meta.changes) fail(404, '找不到角色卡');
    return json({ ok: true });
  }
  if ((method === 'POST' && !id) || (method === 'PUT' && id)) {
    const data = await readBody(request, MAX_CARD_BYTES);
    if (data?.schema !== 'dnd-character-sheet' || data.version !== 9 ||
        typeof data.sheetId !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(data.sheetId) ||
        (id && id !== data.sheetId) || !data.identity || typeof data.identity !== 'object' ||
        Array.isArray(data.identity)) fail(400, '角色卡必须使用 Character JSON v9');
    data.exportedAt = new Date().toISOString();
    const serialized = JSON.stringify(data);
    if (method === 'POST') {
      const result = await db.prepare(`
        INSERT INTO characters (owner_id, sheet_id, updated_at, data) VALUES (?, ?, ?, ?)
        ON CONFLICT(owner_id, sheet_id) DO NOTHING
      `).bind(user.id, data.sheetId, data.exportedAt, serialized).run();
      if (!result.meta.changes) fail(409, '该角色卡已存在');
      return json({ ok: true, exportedAt:data.exportedAt }, 201);
    }
    const expected=request.headers.get('X-DND-Revision');
    const params=[data.exportedAt,serialized,user.id,id];
    if(expected!==null)params.push(expected);
    const result = await db.prepare('UPDATE characters SET updated_at = ?, data = ? WHERE owner_id = ? AND sheet_id = ?'+
      (expected===null?'':' AND updated_at = ?')).bind(...params).run();
    if (!result.meta.changes&&expected!==null) fail(409,'该角色已被修改或删除，请重新载入。');
    if (!result.meta.changes) fail(404, '找不到角色卡');
    return json({ ok: true, exportedAt:data.exportedAt });
  }
  fail(405, '此操作不受支持');
}

function spellSearchKey(value) {
  return value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

async function searchSpells(request, db) {
  if (request.method !== 'GET') fail(405, '此操作不受支持');
  const query = new URL(request.url).searchParams.get('q') || '';
  if (query.length > 80) fail(400, '法术名称查询过长');
  const key = spellSearchKey(query);
  if (!key) return json({ spells: [] });
  if (!db) fail(503, '测试法术库尚未配置');

  const ordered = '%' + [...key].join('%') + '%';
  const { results } = await db.prepare(`
    WITH search(key, pattern) AS (VALUES (?, ?))
    SELECT id, name, english_name, ruleset, source, source_type, level, school,
           verbal, somatic, material, concentration, ritual, duration, description
    FROM spells CROSS JOIN search
    WHERE name_key LIKE search.pattern OR english_key LIKE search.pattern
    ORDER BY CASE
      WHEN name_key = search.key OR english_key = search.key THEN 0
      WHEN instr(name_key, search.key) = 1 OR instr(english_key, search.key) = 1 THEN 1
      WHEN instr(name_key, search.key) > 0 OR instr(english_key, search.key) > 0 THEN 2
      ELSE 3
    END, name, ruleset DESC, id
    LIMIT 8
  `).bind(key, ordered).all();

  return json({ spells: results.map(row => ({
    id: row.id,
    name: row.name,
    englishName: row.english_name,
    ruleset: row.ruleset,
    source: row.source,
    sourceType: row.source_type,
    level: row.level,
    school: row.school,
    components: {
      verbal: Boolean(row.verbal), somatic: Boolean(row.somatic), material: Boolean(row.material)
    },
    concentration: Boolean(row.concentration),
    ritual: Boolean(row.ritual),
    duration: row.duration,
    description: row.description
  })) });
}

async function spellDescription(request, db, id) {
  if (request.method !== 'GET') fail(405, '此操作不受支持');
  if (!/^[a-z0-9-]{1,80}$/.test(id)) fail(404, '找不到法术');
  if (!db) fail(503, '法术库尚未配置');
  const row = await db.prepare(`
    SELECT d.full_description AS description
    FROM spell_import_details d
    JOIN spells s ON s.id = d.spell_id
    WHERE d.spell_id = ?
  `).bind(id).first();
  if (!row?.description?.trim()) fail(404, '找不到法术正文');
  return json({ description: row.description });
}

async function classCatalog(request,db){
  if(request.method!=='GET')fail(405,'此操作不受支持');
  if(!db)fail(503,'职业规则库尚未配置');
  const id=new URL(request.url).searchParams.get('class');
  if(!id){
    const {results}=await db.prepare('SELECT id,name,english_name,hit_die,casting_ability FROM rules_classes ORDER BY name').all();
    return json({classes:results});
  }
  if(!/^[a-z]+$/.test(id))fail(400,'无效职业');
  const [subclasses,features,subclassFeatures]=await db.batch([
    db.prepare('SELECT id,name,english_name,ruleset,source FROM rules_subclasses WHERE class_id=? ORDER BY name,source,id').bind(id),
    db.prepare('SELECT id,name,level,uses,uses_by_level,description FROM rules_class_features WHERE class_id=? ORDER BY level,rowid').bind(id),
    db.prepare('SELECT f.id,f.subclass_id,f.name,f.level,f.uses,f.uses_by_level,f.description FROM rules_subclass_features f JOIN rules_subclasses s ON s.id=f.subclass_id WHERE s.class_id=? ORDER BY f.level,f.rowid').bind(id)
  ]);
  return json({subclasses:subclasses.results,features:features.results,subclassFeatures:subclassFeatures.results});
}

// Each export has two independent capabilities. Opening the public link never
// requires a session cookie, a character ID, or the right to replace the snapshot.
const SHARE_DURATION = 30 * 24 * 60 * 60 * 1000;
const SHARE_LIMIT = 30;
const initializedShares = new WeakSet();

async function ensureShares(db) {
  if (initializedShares.has(db)) return;
  // Existing installations may have only the original accounts migration.
  // Keep these idempotent statements in sync with 0002_character_shares.sql.
  await db.prepare(`CREATE TABLE IF NOT EXISTS character_shares (
      view_hash TEXT PRIMARY KEY, manage_hash TEXT NOT NULL UNIQUE,
      creator_bucket TEXT NOT NULL, updated_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL, data TEXT NOT NULL
    )`).run();
  await db.batch([
    db.prepare('CREATE INDEX IF NOT EXISTS shares_expiration ON character_shares(expires_at)'),
    db.prepare('CREATE INDEX IF NOT EXISTS shares_creator ON character_shares(creator_bucket, expires_at)')
  ]);
  initializedShares.add(db);
}

function snapshotJSON(data) {
  if (data?.schema !== 'dnd-character-sheet' || data.version !== 9 ||
      !data.identity || typeof data.identity !== 'object' || Array.isArray(data.identity)) {
    fail(400, '查看链接需要有效的角色卡');
  }
  if (data.portrait && (typeof data.portrait !== 'string' ||
      !/^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/i.test(data.portrait))) {
    fail(400, '请重新上传角色立绘后再分享');
  }
  const groups = [data.summons, data.resources?.items, ...['race', 'classFeatures', 'other'].map(k => data.featureEntries?.[k]),
    ...Array.from({length: 10}, (_, level) => data.spellbook?.spells?.[level])];
  if (groups.some(g => g != null && (!Array.isArray(g) || g.length > 500 ||
      g.some(item => !item || typeof item !== 'object' || Array.isArray(item))))) {
    fail(400, '角色卡条目过多或格式不正确');
  }
  // Discard import metadata, extensions, legacy fields and the private sheet ID.
  const keys = ['schema','version','identity','abilities','combat','proficiencies','attacks',
    'featureEntries','resources','profile','spellbook','summons','portrait','formattedText','automation'];
  const text = JSON.stringify(Object.fromEntries(keys.map(key => [key, data[key]])));
  if (encoder.encode(text).length > MAX_CARD_BYTES) fail(413, '角色卡过大，请缩小立绘后重试');
  return text;
}

async function shareRequest(request, db) {
  const method = request.method;
  if (!['GET', 'POST', 'PUT', 'DELETE'].includes(method)) fail(405, '不支持此操作');
  if (!db) fail(503, '查看链接服务尚未配置');
  if (method !== 'GET' && request.headers.get('Origin') !== new URL(request.url).origin) {
    fail(403, '请求来源无效');
  }
  const unavailable = () => fail(404, '查看链接无效、已撤销或已过期');
  const token = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{48})$/)?.[1];
  if (method !== 'POST' && !token) unavailable();
  const digest = token ? await hashToken(token) : null;
  const now = Date.now();
  const expiresAt = now + SHARE_DURATION;
  await ensureShares(db);
  if (method === 'GET') {
    const row = await db.prepare(
      'SELECT data,updated_at,expires_at FROM character_shares WHERE view_hash = ? AND expires_at > ?'
    ).bind(digest, now).first();
    if (!row) unavailable();
    return json({card: JSON.parse(row.data), updatedAt: row.updated_at, expiresAt: row.expires_at});
  }
  if (method === 'DELETE') {
    const result = await db.prepare('DELETE FROM character_shares WHERE manage_hash = ?').bind(digest).run();
    if (!result.meta.changes) unavailable();
    return json({ok: true});
  }
  const data = snapshotJSON(await readBody(request, MAX_CARD_BYTES));
  if (method === 'PUT') {
    const result = await db.prepare(`UPDATE character_shares SET data = ?, updated_at = ?, expires_at = ?
      WHERE manage_hash = ? AND expires_at > ?`).bind(data, now, expiresAt, digest, now).run();
    if (!result.meta.changes) unavailable();
    return json({updatedAt: now, expiresAt});
  }

  // Bound anonymous storage. Cloudflare sets CF-Connecting-IP on the deployed Worker.
  const bucket = await hashToken('share:' + (request.headers.get('CF-Connecting-IP') || 'local'));
  const viewKey = random(24), manageKey = random(24);
  const [, inserted] = await db.batch([
    db.prepare('DELETE FROM character_shares WHERE view_hash IN (SELECT view_hash FROM character_shares WHERE expires_at <= ? LIMIT 50)').bind(now),
    db.prepare(`INSERT INTO character_shares (view_hash, manage_hash, creator_bucket, updated_at, expires_at, data)
      SELECT ?, ?, ?, ?, ?, ?
      WHERE (SELECT COUNT(*) FROM character_shares WHERE creator_bucket = ? AND expires_at > ?) < ?`)
      .bind(await hashToken(viewKey), await hashToken(manageKey), bucket, now, expiresAt, data, bucket, now, SHARE_LIMIT)
  ]);
  if (!inserted.meta.changes) fail(429, '此网络的有效分享已达上限，请先撤销不再使用的链接');
  return json({viewKey, manageKey, updatedAt: now, expiresAt}, 201);
}

async function handleApi(request, env, path) {
  try {
    if(path[0]==='rules'&&['pack','read','features','search'].includes(path[1])){
      return await libraryRequest(request,env.RULES_DB,path.slice(1));
    }
    if (path.length === 1 && path[0] === 'shares') {
      return await shareRequest(request, env.DB);
    }
    if (path.length === 3 && path[0] === 'rules' && path[1] === 'spells') {
      return await spellDescription(request, env.RULES_DB, path[2]);
    }
    if (path.length === 2 && path[0] === 'rules' && path[1] === 'spells') {
      return await searchSpells(request, env.RULES_DB);
    }
    if (path.length === 2 && path[0] === 'rules' && path[1] === 'classes') {
      return await classCatalog(request, env.RULES_DB);
    }
    const db = env.DB;
    if (!db) fail(503, '云端存档尚未配置');
    const url = new URL(request.url);
    const method = request.method;
    if (method !== 'GET' && request.headers.get('Origin') !== url.origin) fail(403, '请求来源无效');

    const token = request.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-dnd_session=([a-f0-9]{64})(?:;|$)/)?.[1];
    const tokenHash = token ? await hashToken(token) : null;
    const [resource, id, ...rest] = path;
    if (!rest.length && !id && method === 'POST') {
      if (resource === 'register' || resource === 'login') return await signIn(db, request, resource === 'register', tokenHash);
      if (resource === 'logout') {
        if (tokenHash) await db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
        return json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0) });
      }
    }
    const user = await session(db, tokenHash);
    if (!id && resource === 'session' && method === 'GET') return json({ user });
    if (!rest.length && resource === 'characters') {
      if (!user) fail(401, '请先登录');
      return await characterRequest(db, request, user, id);
    }
    fail(404, '找不到此接口');
  } catch (error) {
    if (error instanceof Response) return error;
    console.error(error);
    return json({ error: '云端服务暂时不可用，请稍后重试' }, 500);
  }
}

export default {
  fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      const path = pathname.slice('/api/'.length).split('/');
      return handleApi(request, env, path);
    }
    return env.ASSETS.fetch(request);
  }
};
