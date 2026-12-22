# بوت واتساب للحجز — نسخة تجريبية

بوت صغير ومستقل عن NEXORA، بيشتغل على رقم اختبار من ميتا، بيرد بالعامية المصرية،
ولو العميل عايز يحجز بيسأله خدمة → ميعاد → منطقة، وبيعرض عليه الملخص، وبعد التأكيد
بيسجّل الحجز ويبعتهوله تاني. **مفيش أي كتابة في أي سيستم حقيقي** — الحجز بيتسجل في
اللوج وخلاص.

## المبدأ بسرعة

- سيرفر Node واحد، من غير أي مكتبة خارجية (`package.json` مفيهوش dependencies).
- الردود الجاهزة (الأسئلة والملخص) مش محتاجة إنترنت ولا موديل: الحجز بيكمل شغال حتى لو
  مفتاح Gemini وقع أو الكوتا خلصت.
- طبقة فهم بالـ AI (Gemini المجاني) بتقرا رد العميل وترجّع JSON منظم (النية، صحة الإجابة،
  الحقول المستخرجة) وآلة الحالة هي اللي بتحرك المحادثة — فالبوت بيفهم «يزم الخميس» و«عاوز بنت»
  و«بس واحدة اللي تجي». لو المفتاح مش موجود أو الـ API وقع، بيرجع تلقائيًا لقواعد الكلمات
  المفتاحية، والحجز بيكمل شغال.
- **الحالة في الذاكرة بس، من غير قاعدة بيانات**: لو الخدمة عملت restart أو صحيت من
  النوم على Render، أي محادثة مفتوحة بتبدأ من الأول. المحادثة الواحدة بتتقفل تلقائي بعد
  `STATE_TTL_MINUTES` دقيقة (٣٠ افتراضي).

## الملفات

```
src/server.js    نقطة التشغيل (env + listening)
src/app.js       الراوتر: GET/POST /webhook، التوقيع، dedupe، /health، /bookings
src/bot.js       آلة الحالة: خدمة → ميعاد → منطقة → ملخص → تأكيد
src/replies.js   كل النصوص المصرية في مكان واحد
src/gemini.js    نداء Gemini REST (بيرجع null عند أي فشل)
src/whatsapp.js  إرسال الرسالة على Graph API
src/state.js     حالة المحادثة + منع تكرار الرسايل، بـ TTL
test/            ٢٨ اختبار
```

## تشغيل محلي

```bash
npm test          # ٢٨ اختبار، من غير أي مفاتيح ولا إنترنت
node src/server.js
```

`/health` بيرجع `{"ok":true}` — ده اللي Render بيستخدمه للـ health check.

## المتغيرات (اللي بتتحط على Render)

| المتغير | إلزامي | من فين تجيبه |
|---|---|---|
| `WA_VERIFY_TOKEN` | آه | انت اللي بتخترعه (أي نص عشوائي). نفس القيمة تتحط في إعدادات الويبهوك في ميتا. |
| `WA_ACCESS_TOKEN` | آه | ميتا → WhatsApp → API Setup → Temporary access token (٢٤ ساعة) للتجربة، أو System User token للدائم. |
| `WA_PHONE_NUMBER_ID` | آه | نفس الشاشة → Phone number ID (رقم طويل، مش رقم التليفون نفسه). |
| `WA_APP_SECRET` | آه | ميتا → App settings → Basic → App secret. من غيره مفيش تحقق من التوقيع. |
| `GEMINI_API_KEY` | لا | https://aistudio.google.com/apikey — مجاني. من غيره البوت بيرد بكلمات مفتاحية. |
| `GEMINI_MODEL` | لا | افتراضي `gemini-3.5-flash-lite`. |
| `SERVICES` | لا | قايمة الخدمات مفصولة بفواصل. |
| `STATE_TTL_MINUTES` | لا | ٣٠ افتراضي. |
| `BOOKINGS_TOKEN` | لا | لو اتحط، `GET /bookings` بيرجع الحجوزات بهيدر `x-admin-token`. |
| `GRAPH_API_VERSION` | لا | افتراضي `v27.0` (أحدث إصدار Graph API). |

## خطوات ميتا (مرة واحدة، ١٠ دقايق)

1. افتح https://developers.facebook.com/apps → **Create app** → اختار **Business**.
2. من صفحة التطبيق: **Add product** → **WhatsApp** → **Set up**.
3. في **WhatsApp → API Setup** هتلاقي:
   - **Phone number ID** → ده `WA_PHONE_NUMBER_ID`.
   - **Temporary access token** (صالح ٢٤ ساعة) → `WA_ACCESS_TOKEN`.
   - رقم الاختبار اللي ميتا بتديه لك.
4. في نفس الشاشة، تحت **To**: **Manage phone number list** → ضيف رقمك، وهيوصلك كود
   على واتساب، اكتبه. (رقم الاختبار بيبعت لـ ٥ أرقام متحققة بس.)
5. **App settings → Basic → App secret** → `WA_APP_SECRET`.
6. بعد ما Render يشتغل، ارجع لـ **WhatsApp → Configuration**:
   - **Callback URL**: `https://<اسم-الخدمة>.onrender.com/webhook`
   - **Verify token**: نفس `WA_VERIFY_TOKEN` بالحرف.
   - اضغط **Verify and save** — لازم يعدي من غير خطأ.
   - تحت **Webhook fields**: اشترك في **messages**.
7. من رقمك: ابعت رسالة للرقم اللي ميتا بيديه لك (فيه زرار **Send message** في API Setup)
   واكتب `احجز`.

## خطوات Render

1. اعمل ريبو على GitHub وارفع الفولدر ده (من غيره ماينفعش Render يبني):
   ```bash
   git init && git add . && git commit -m "wa booking bot"
   git branch -M main
   git remote add origin https://github.com/<user>/wa-booking-bot.git
   git push -u origin main
   ```
2. Render → **New → Web Service** → اختار الريبو → Runtime **Node** →
   Build `npm install` → Start `npm start` → Plan **Free** → Region **Frankfurt**.
3. **Environment** → ضيف المتغيرات اللي فوق → **Deploy**.
4. افتح `https://<الخدمة>.onrender.com/health` — لازم ترجع `{"ok":true}` قبل ما تعمل
   خطوة الويبهوك في ميتا.

## حاجات لازم تعرفها قبل التجربة

- **الخطة المجانية على Render بتنام بعد ١٥ دقيقة**: أول رسالة بعد النوم بتاخد حوالي
  ٥٠ ثانية، وميتا ممكن تعتبر الويبهوك فشل. الحل: افتح `/health` في المتصفح قبل ما تجرب،
  أو حط ping من UptimeRobot / cron-job.org كل ٥ دقايق.
- **التوكن المؤقت بيخلص بعد ٢٤ ساعة**. للتجربة كفاية؛ للدائم لازم System User token.
- **البوت بيرد على رسالة العميل الأول بس** (نافذة ٢٤ ساعة). لو عايزه يبدأ هو الكلام
  لازم Template معتمد — مش موجود في النسخة دي.
- رسايل الوسائط (صور/فويس) بيرد عليها "أنا بفهم الرسايل المكتوبة بس".
- الحجوزات بتتطبع في لوج Render (`[booking] {...}`) وبتتحفظ في الذاكرة؛ بتضيع مع
  الـ restart.

## التحويل لرقم شركة حقيقي بعدين

1. **WhatsApp Manager → Phone numbers → Add phone number**: رقم مش مربوط بواتساب
   عادي (أو يتم ترحيله من تطبيق واتساب Business، والترحيل بيقفل التطبيق).
2. تحقق من ملكية الرقم (SMS أو مكالمة) → **Register** للـ Cloud API.
3. **Business verification** من Meta Business Suite + اعتماد اسم العرض (Display name).
4. توكن دائم: **Business settings → System users → Add** → صلاحية
   `whatsapp_business_messaging` → Generate token → حطه في `WA_ACCESS_TOKEN`.
5. الرسايل اللي البوت بيبدأها (تأكيد حجز، تذكير) محتاجة **Templates** معتمدة؛ الردود
   داخل نافذة ٢٤ ساعة مش محتاجة.
6. كل رقم/شركة ليها Phone number ID وتوكن خاص بيها، والفاتورة على حساب ميتا بتاعها.

## لو حصلت مشكلة

| اللي بيحصل | السبب |
|---|---|
| ميتا بتقول "Verify token doesn't match" | `WA_VERIFY_TOKEN` مختلف عن اللي مكتوب في ميتا |
| الويبهوك بيرجع 403 | نفس السبب فوق |
| الويبهوك بيرجع 401 | `WA_APP_SECRET` غلط أو ناقص |
| مفيش أي رد واللوج فاضي | مش مشترك في **messages**، أو الرقم مش مضاف كـ test recipient |
| رد بيقول "معلش مفهمتش" لكل حاجة | Gemini مش متظبط والكلمات مش متطابقة — اكتب `احجز` |
| `[whatsapp] send failed 401` في اللوج | التوكن انتهى (٢٤ ساعة) أو ناقص صلاحية |
