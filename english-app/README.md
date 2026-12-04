# Learn English App (Node.js + SQLite)

## التشغيل
    npm install
    JWT_SECRET=سر_طويل ADMIN_KEY=مفتاح_الادارة npm start
ثم افتح http://localhost:3000  (قاعدة البيانات تُنشأ وتُعبّأ تلقائياً في data/app.db)

## الصوت البشري (فتاة)
ضع التسجيلات في `public/audio/` باسم الكلمة أو الجملة بحروف صغيرة وشرطة سفلية:
`house.mp3` ، `house_slow.mp3` (نطق بطيء) ، `i_want_to_go_home.mp3`
إن لم يوجد الملف يستخدم المتصفح صوت الجهاز كبديل فقط.

## إضافة درس جديد (يومي)
    curl -X POST http://localhost:3000/api/admin/topics -H "x-admin-key: مفتاح_الادارة" -H "Content-Type: application/json" \
     -d '{"key":"clothes","title":"Clothes","emoji":"👕","words":[["shirt","قميص","لباس للجزء العلوي","👕","This is my shirt","هذا قميصي"]]}'
"درس اليوم" يتبدّل تلقائياً كل يوم بين الدروس الموجودة.

## API
POST /api/register · /api/login · GET /api/course · /api/me · POST /api/lessons/:key/complete
POST /api/saved · GET /api/leaderboard · POST|DELETE /api/admin/topics

## النشر
Render / Railway / Fly.io / VPS: شغّل `npm start` واضبط JWT_SECRET و ADMIN_KEY، واحفظ مجلد data/ على قرص دائم.
