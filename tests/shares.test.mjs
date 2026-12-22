// Run with Node 24 using node --test tests/shares.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import worker from '../worker.mjs';

// Exercise the Worker with an isolated, in-memory SQLite equivalent of the D1 calls.
function fixture(t, migrated = false) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  if (migrated) sql.exec(readFileSync(new URL('../migrations/0002_character_shares.sql', import.meta.url), 'utf8'));
  const DB = {
    prepare(query) {
      const stmt = sql.prepare(query);
      let values = [];
      return {
        bind(...args) { values = args; return this },
        first() { return stmt.get(...values) },
        run() { return {meta:stmt.run(...values)} }
      };
    },
    batch(queries) { return queries.map(statement => statement.run()) }
  };
  const send = (method, key, data, origin = 'https://example.test') => {
    const headers = {'Content-Type':'application/json', Origin:origin};
    if (key) headers.Authorization = 'Bearer ' + key;
    return worker.fetch(new Request('https://example.test/api/shares', {
      method, headers, body:JSON.stringify(data)
    }), {DB});
  };
  return {sql, send};
}
const card = name => ({schema:'dnd-character-sheet',version:9,identity:{name}});

test('viewers receive a snapshot without private identifiers or management rights', async t => {
  const {send,sql} = fixture(t);
  const created = await send('POST', null, {...card('露米'), sheetId:'private', extensions:{note:'private'}});
  assert.equal(created.status, 201);
  const {viewKey, manageKey, updatedAt, expiresAt} = await created.json();
  assert.notEqual(viewKey, manageKey);
  assert.equal(expiresAt - updatedAt, 30 * 86400000);
  const row = sql.prepare('SELECT * FROM character_shares').get();
  for (const key of [viewKey, manageKey]) assert(!JSON.stringify(row).includes(key));
  const view = await send('GET', viewKey);
  assert.equal(view.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await view.json(), {card:card('露米'), updatedAt, expiresAt});
  assert.equal((await send('GET')).status, 404);
  assert.equal((await send('GET', manageKey)).status, 404);
  assert.equal((await send('PUT', viewKey, card('不可更改'))).status, 404);
  assert.equal((await send('DELETE', viewKey)).status, 404);
  assert.equal((await send('PUT', manageKey, card('新名字'))).status, 200);
  assert.deepEqual((await (await send('GET', viewKey)).json()).card, card('新名字'));
  assert.equal((await send('DELETE', manageKey)).status, 200);
  assert.equal((await send('GET', viewKey)).status, 404);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM character_shares').get().n, 0);
});

test('migrated databases reject expired links and clean up old snapshots', async t => {
  const {send,sql} = fixture(t, true);
  const data = card('云林');
  const {viewKey, manageKey} = await (await send('POST', null, data)).json();
  sql.exec('UPDATE character_shares SET expires_at=1');
  assert.equal((await send('GET', viewKey)).status, 404);
  assert.equal((await send('PUT', manageKey, data)).status, 404);
  assert.equal((await send('POST', null, data)).status, 201);
  assert.equal(sql.prepare('SELECT count(*) AS n FROM character_shares').get().n, 1);
});

test('creation checks origin, schema, portrait, size and active link quota', async t => {
  const {send} = fixture(t);
  const data = card('远山');
  assert.equal((await send('POST', null, data, 'https://other.test')).status, 403);
  assert.equal((await send('POST', null, {})).status, 400);
  assert.equal((await send('POST', null, {...data,portrait:'https://other.test/image'})).status, 400);
  assert.equal((await send('POST', null, card('a'.repeat(1800000)))).status, 413);
  for (let i = 0; i < 30; i++) assert.equal((await send('POST', null, data)).status, 201);
  assert.equal((await send('POST', null, data)).status, 429);
});
