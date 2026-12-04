const express=require('express'),Database=require('better-sqlite3'),bcrypt=require('bcryptjs'),jwt=require('jsonwebtoken'),path=require('path'),fs=require('fs');
const SECRET=process.env.JWT_SECRET||'change-this-secret',ADMIN=process.env.ADMIN_KEY||'change-admin-key',PORT=process.env.PORT||3000;
const db=new Database(process.env.DB_FILE||path.join(__dirname,'data','app.db'));
db.pragma('journal_mode=WAL');db.pragma('foreign_keys=ON');
db.exec(fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8'));

function addTopic(t,ord){
  const r=db.prepare('INSERT INTO topics(key,title,emoji,level,ord) VALUES(?,?,?,?,?)').run(t.key,t.title,t.emoji,t.level||'A1',ord||0);
  const ins=db.prepare('INSERT INTO words(topic_id,en,ar,def_ar,emoji,sent_en,sent_ar,ord) VALUES(?,?,?,?,?,?,?,?)');
  t.words.forEach((w,i)=>ins.run(r.lastInsertRowid,w[0],w[1],w[2],w[3],w[4],w[5],i));
}
if(!db.prepare('SELECT COUNT(*) c FROM topics').get().c){
  const seed=require('./seed.json');
  db.transaction(()=>seed.forEach((t,i)=>addTopic(t,i)))();
  console.log('Seeded',seed.length,'topics');
}
if(process.argv.includes('--seed-only'))process.exit(0);

const app=express();app.use(express.json());
const day=d=>new Date(d).toISOString().slice(0,10);
const sign=u=>jwt.sign({uid:u.id},SECRET,{expiresIn:'90d'});
function auth(q,s,n){try{q.uid=jwt.verify((q.headers.authorization||'').slice(7),SECRET).uid;n()}catch(e){s.status(401).json({error:'unauthorized'})}}
const wrap=f=>(q,s)=>{try{f(q,s)}catch(e){console.error(e);s.status(500).json({error:'server error'})}};

app.post('/api/register',wrap((q,s)=>{
  const{email,password,name}=q.body||{};
  if(!email||!/^\S+@\S+\.\S+$/.test(email)||!password||password.length<6)return s.status(400).json({error:'بريد غير صحيح أو كلمة المرور أقل من 6 أحرف'});
  if(db.prepare('SELECT 1 FROM users WHERE email=?').get(email.toLowerCase()))return s.status(409).json({error:'البريد مسجّل مسبقاً'});
  const r=db.prepare('INSERT INTO users(email,password_hash,name) VALUES(?,?,?)').run(email.toLowerCase(),bcrypt.hashSync(password,10),name||email.split('@')[0]);
  s.json({token:sign({id:r.lastInsertRowid})});
}));
app.post('/api/login',wrap((q,s)=>{
  const{email,password}=q.body||{};
  const u=db.prepare('SELECT * FROM users WHERE email=?').get((email||'').toLowerCase());
  if(!u||!bcrypt.compareSync(password||'',u.password_hash))return s.status(401).json({error:'بيانات الدخول غير صحيحة'});
  s.json({token:sign(u)});
}));

app.get('/api/course',auth,wrap((q,s)=>{
  const topics={},keys=[];
  db.prepare('SELECT * FROM topics ORDER BY ord,id').all().forEach(t=>{
    topics[t.key]={t:t.title,e:t.emoji,level:t.level,w:db.prepare('SELECT en,ar,def_ar,emoji,sent_en,sent_ar FROM words WHERE topic_id=? ORDER BY ord').all(t.id).map(w=>[w.en,w.ar,w.def_ar,w.emoji,w.sent_en,w.sent_ar])};
    keys.push(t.key);
  });
  const today=keys.length?keys[Math.floor(Date.now()/864e5)%keys.length]:'';
  s.json({topics,today});
}));

app.get('/api/me',auth,wrap((q,s)=>{
  const u=db.prepare('SELECT name,xp,streak,last_active FROM users WHERE id=?').get(q.uid);
  const y=day(Date.now()-864e5),t=day(Date.now());
  const streak=(u.last_active===t||u.last_active===y)?u.streak:0;
  const done={};db.prepare('SELECT t.key,p.stars FROM progress p JOIN topics t ON t.id=p.topic_id WHERE p.user_id=?').all(q.uid).forEach(r=>done[r.key]=r.stars);
  const saved=db.prepare('SELECT w.en,w.ar FROM saved_words sw JOIN words w ON w.id=sw.word_id WHERE sw.user_id=? ORDER BY sw.created_at DESC').all(q.uid).map(r=>[r.en,r.ar]);
  s.json({name:u.name,xp:u.xp,streak,done,saved});
}));

app.post('/api/lessons/:key/complete',auth,wrap((q,s)=>{
  const t=db.prepare('SELECT id,(SELECT COUNT(*) FROM words WHERE topic_id=topics.id) n FROM topics WHERE key=?').get(q.params.key);
  if(!t)return s.status(404).json({error:'not found'});
  const u=db.prepare('SELECT * FROM users WHERE id=?').get(q.uid),today=day(Date.now()),y=day(Date.now()-864e5);
  let streak=u.streak;if(u.last_active!==today)streak=u.last_active===y?u.streak+1:1;
  const gain=t.n*2;
  db.transaction(()=>{
    db.prepare("INSERT INTO progress(user_id,topic_id,stars) VALUES(?,?,3) ON CONFLICT(user_id,topic_id) DO UPDATE SET stars=3,completed_at=CURRENT_TIMESTAMP").run(u.id,t.id);
    db.prepare('INSERT INTO xp_events(user_id,amount,source) VALUES(?,?,?)').run(u.id,gain,'lesson:'+q.params.key);
    db.prepare('UPDATE users SET xp=xp+?,streak=?,last_active=? WHERE id=?').run(gain,streak,today,u.id);
  })();
  s.json({xp:u.xp+gain,streak,gained:gain});
}));

app.post('/api/saved',auth,wrap((q,s)=>{
  const{en,on}=q.body||{},w=db.prepare('SELECT id FROM words WHERE en=?').get(en);
  if(!w)return s.status(404).json({error:'word not found'});
  if(on)db.prepare('INSERT OR IGNORE INTO saved_words(user_id,word_id) VALUES(?,?)').run(q.uid,w.id);
  else db.prepare('DELETE FROM saved_words WHERE user_id=? AND word_id=?').run(q.uid,w.id);
  s.json({ok:true});
}));

app.get('/api/leaderboard',auth,wrap((q,s)=>{
  s.json(db.prepare("SELECT u.name,SUM(x.amount) xp FROM xp_events x JOIN users u ON u.id=x.user_id WHERE x.created_at>=datetime('now','-7 days') GROUP BY u.id ORDER BY xp DESC LIMIT 20").all());
}));

// ---- لوحة الإدارة (API): إضافة درس جديد ----
const admin=(q,s,n)=>q.headers['x-admin-key']===ADMIN?n():s.status(403).json({error:'forbidden'});
app.post('/api/admin/topics',admin,wrap((q,s)=>{
  const t=q.body;if(!t||!t.key||!t.title||!Array.isArray(t.words))return s.status(400).json({error:'key,title,words required'});
  const ord=db.prepare('SELECT COALESCE(MAX(ord),0)+1 o FROM topics').get().o;
  db.transaction(()=>addTopic(t,ord))();s.json({ok:true});
}));
app.delete('/api/admin/topics/:key',admin,wrap((q,s)=>{db.prepare('DELETE FROM topics WHERE key=?').run(q.params.key);s.json({ok:true})}));

app.use(express.static(path.join(__dirname,'public')));
app.listen(PORT,()=>console.log('http://localhost:'+PORT));
