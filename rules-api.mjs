// Public reference data only. The accounts/character binding is never passed here.
const packs = new Set(['2014','2024','third']);
const validId = /^[a-z]+:[a-z0-9:-]{1,115}$/;
const headers = {
  'Content-Type':'application/json; charset=utf-8',
  'X-Content-Type-Options':'nosniff',
  'Cache-Control':'public, max-age=300, s-maxage=3600'
};
function error(status, message) {
  return Response.json({error:message},{status,headers:{'Cache-Control':'no-store'}});
}
export async function libraryRequest(request, db, path){
  if(request.method!=='GET')return error(405,'只支持读取');
  if(!db)return error(503,'未连接规则数据库');
  const [action,id]=path;
  if(action==='search'?path.length!==1:path.length!==2||!id)return error(404,'找不到规则');
  if(action==='pack'){
    if(!packs.has(id))return error(400,'未知资源包');
    const {results}=await db.prepare('SELECT content FROM rc_delivery WHERE pack=? ORDER BY seq').bind(id).all();
    if(!results.length)return error(503,'资源包尚未就绪');
    // Each chunk is an independently validated JSON array. Avoid parsing the entire
    // index on the Worker. Rule text is fetched separately for the selected records.
    return new Response('['+results.map(row=>row.content.slice(1,-1)).join(',')+']',{headers});
  }
  const params=new URL(request.url).searchParams;
  const selected=params.get('packs')?.split(',')??['2024'];
  if(!selected.length||selected.length>3||!selected.every(p=>packs.has(p)))return error(400,'未知资源包');
  const args=selected.map(()=>'?').join(',');
  if(action==='search'){
    const term=(params.get('q')||'').trim();
    if(term.length<2||term.length>64||!/[\p{L}\p{N}]/u.test(term))return error(400,'正文搜索请输入 2 至 64 个字');
    // One explicit phrase lookup. Send only IDs, in the same pack scope as the index.
    const {results}=await db.prepare(
      'SELECT p.entry_id FROM rc_pack p JOIN rc_reading r USING(entry_id) '+
      'WHERE p.pack IN ('+args+') AND instr(lower(r.body),lower(?))>0'
    ).bind(...selected,term).all();
    return Response.json({ids:results.map(r=>r.entry_id)},{headers:{'Cache-Control':'private, max-age=120'}});
  }
  if(!validId.test(id))return error(400,'规则编号不正确');
  if(action==='read'){
    const source=params.get('source')==='1';
    const row=await db.prepare(
      'SELECT r.body'+(source?',e.link':'')+' FROM rc_reading r JOIN rc_pack p USING(entry_id) '+
      (source?'JOIN rc_entry e USING(entry_id) ':'')+'WHERE r.entry_id=? AND p.pack IN ('+args+')'
    ).bind(id,...selected).first();
    return row?Response.json(row,{headers}):error(404,'当前选择中没有这条规则');
  }
  if(action==='features'&&id.startsWith('class:')){
    const {results}=await db.prepare(
      'SELECT e.entry_id, r.body FROM rc_entry e JOIN rc_reading r USING(entry_id) JOIN rc_pack p USING(entry_id) '+
      'WHERE p.pack IN ('+args+') AND ((e.kind=\'feature\' AND e.parent_id=?) OR '+
      '(e.kind=\'subfeature\' AND e.parent_id IN (SELECT entry_id FROM rc_entry WHERE kind=\'subclass\' AND parent_id=?)))'
    ).bind(...selected,id,id).all();
    return Response.json(results,{headers});
  }
  return error(404,'找不到规则');
}
