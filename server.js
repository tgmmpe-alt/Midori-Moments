const express=require('express'), {createClient}=require('@supabase/supabase-js'), crypto=require('crypto'), path=require('path');
const app=express(); app.use(express.json({limit:'3mb'})); app.use(express.static(path.join(__dirname,'public')));
const db=createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SERVICE_ROLE_KEY); const bucket=db.storage.from('midori');
const wrap = f => async (req, res) => {
  try {
    await f(req, res);
  } catch (e) {
    console.error('Backend error:', {
      code: e.code,
      message: e.message
    });
    res.status(500).json({
      error: 'Request failed. Please retry.'
    });
  }
};
const check=r=>{if(r.error)throw r.error;return r.data};
const key=r=>String(r.headers.authorization||'').replace(/^Bearer /,'');
const admin=r=>{const a=Buffer.from(key(r)),b=Buffer.from(process.env.ADMIN_KEY||'');return b.length>=24&&a.length===b.length&&crypto.timingSafeEqual(a,b)};
app.use('/api',(r,s,n)=>{s.set('Cache-Control','no-store');n()});
app.get('/api/gallery',wrap(async(r,s)=>{let q=db.from('photos').select('*').order('created_at');let shots=0;if(!admin(r)){const g=check(await db.from('guests').select('shots').eq('code',key(r)).maybeSingle());if(!g)return s.status(403).json({error:'Invalid code'});shots=g.shots;q=q.eq('code',key(r));}else{const from=Math.max(0,Number(r.query.page)||0)*50;q=q.range(from,from+49)}const rows=check(await q);const photos=await Promise.all(rows.map(async p=>({...p,url:(await bucket.createSignedUrl(p.id+'.jpg',300)).data?.signedUrl})));s.json({shots,photos,admin:admin(r)});}));
app.post('/api/codes',wrap(async(r,s)=>{if(!admin(r))return s.sendStatus(403);const n=Math.min(200,Math.max(1,Math.floor(Number(r.body.count)||1)));const rows=Array.from({length:n},()=>({code:crypto.randomBytes(16).toString('hex')}));check(await db.from('guests').insert(rows));s.json({codes:rows.map(x=>x.code)});}));
app.post('/api/photo',wrap(async(r,s)=>{const c=key(r),id=crypto.randomUUID();const buf=Buffer.from(String(r.body.image||''),'base64');if(buf.length<4||buf.length>1800000||buf[0]!==255||buf[1]!==216)return s.status(400).json({error:'Invalid JPEG'});const ok=check(await db.rpc('reserve_shot',{c,p:id}));if(!ok)return s.status(403).json({error:'Invalid code or all 10 shots used'});try{check(await bucket.upload(id+'.jpg',buf,{contentType:'image/jpeg'}))}catch(e){await db.rpc('release_shot',{p:id});throw e}s.json({ok:true});}));
module.exports=app;if(require.main===module)app.listen(process.env.PORT||3000);
