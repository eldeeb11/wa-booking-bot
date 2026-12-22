import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startHarness } from './helpers.js';

test('full booking flow: service, date/time, area, summary, confirm', async () => {
  const h = await startHarness();
  try {
    const first = await h.text('عايز أحجز');
    assert.match(first.reply, /أنهي خدمة/);
    assert.match(first.reply, /تنظيف منازل/);

    const second = await h.text('تنظيف منازل');
    assert.match(second.reply, /الميعاد/);

    const third = await h.text('بكرة الساعة ١٠ الصبح');
    assert.match(third.reply, /المنطقة|العنوان/);

    const fourth = await h.text('مدينة نصر، شارع عباس العقاد');
    assert.match(fourth.reply, /الملخص/);
    assert.match(fourth.reply, /تنظيف منازل/);
    assert.match(fourth.reply, /بكرة الساعة ١٠ الصبح/);
    assert.match(fourth.reply, /مدينة نصر/);
    assert.match(fourth.reply, /أأكد الحجز/);

    const fifth = await h.text('أيوه');
    assert.match(fifth.reply, /تم ✅/);
    assert.match(fifth.reply, /BK-[0-9A-F]{4}/);

    assert.equal(h.bot.bookings.length, 1);
    const booking = h.bot.bookings[0];
    assert.equal(booking.service, 'تنظيف منازل');
    assert.equal(booking.dateTime, 'بكرة الساعة ١٠ الصبح');
    assert.equal(booking.area, 'مدينة نصر، شارع عباس العقاد');
    assert.equal(booking.phone, '201111585529');

    // Conversation state is cleared after confirming.
    const after = await h.text('السلام عليكم');
    assert.doesNotMatch(after.reply, /الملخص/);
  } finally {
    await h.close();
  }
});

test('answering "لأ" at the summary offers a choice of what to change, and the new time wins', async () => {
  const h = await startHarness();
  try {
    await h.text('احجز');
    await h.text('كهرباء');
    await h.text('السبت ٣ العصر');
    const summary = await h.text('المعادي');
    assert.match(summary.reply, /الملخص/);

    const change = await h.text('لأ');
    assert.match(change.reply, /تعدل إيه/);
    assert.equal(h.bot.bookings.length, 0);

    const which = await h.text('الميعاد');
    assert.match(which.reply, /الميعاد/);

    const newTime = await h.text('الجمعة ٥ العصر');
    assert.match(newTime.reply, /الملخص/);
    assert.match(newTime.reply, /الجمعة ٥ العصر/);
    assert.doesNotMatch(newTime.reply, /السبت/);

    await h.text('أيوه');
    assert.equal(h.bot.bookings[0].dateTime, 'الجمعة ٥ العصر');
    assert.equal(h.bot.bookings[0].service, 'كهرباء');
  } finally {
    await h.close();
  }
});

test('a date/time answer without any date hint is rejected once, then accepted', async () => {
  const h = await startHarness();
  try {
    await h.text('احجز');
    await h.text('تنظيف منازل');
    const bad = await h.text('مش عارف');
    assert.match(bad.reply, /مفهمتش الميعاد/);

    const good = await h.text('الخميس الساعة ٦ بالليل');
    assert.match(good.reply, /المنطقة|العنوان/);
  } finally {
    await h.close();
  }
});

test('cancelling mid-flow clears the conversation', async () => {
  const h = await startHarness();
  try {
    await h.text('احجز');
    const cancelled = await h.text('الغاء');
    assert.match(cancelled.reply, /لغيت الحجز/);
    assert.equal(h.store.get('201111585529'), undefined);
  } finally {
    await h.close();
  }
});

test('price and human requests are answered without breaking the flow', async () => {
  const h = await startHarness();
  try {
    const prices = await h.text('بكام التنظيف؟');
    assert.match(prices.reply, /بعد المعاينة/);
    assert.doesNotMatch(prices.reply, /تنظيف منازل/);

    const human = await h.text('عايز أكلم موظف');
    assert.match(human.reply, /الفريق/);
  } finally {
    await h.close();
  }
});

test('a conversation left idle past the TTL starts over', async () => {
  const h = await startHarness({ ttlMs: 20 });
  try {
    await h.text('احجز');
    await h.text('تنظيف منازل');
    await new Promise((r) => setTimeout(r, 40));
    const reply = await h.text('مدينة نصر');
    assert.match(reply.reply, /مفهمتش|احجز|الخدمات/);
    assert.equal(h.bot.bookings.length, 0);
  } finally {
    await h.close();
  }
});

test('a day without an hour asks for the hour, then keeps both', async () => {
  const h = await startHarness();
  try {
    await h.text('احجز');
    await h.text('تنظيف سجاد');
    const dayOnly = await h.text('الخميس');
    assert.match(dayOnly.reply, /الساعة كام/);

    const timeOnly = await h.text('الساعة ١ بليل');
    assert.match(timeOnly.reply, /المنطقة|العنوان/);

    const area = await h.text('المعادي');
    assert.match(area.reply, /الملخص/);
    assert.match(area.reply, /الخميس الساعة ١ بليل/);

    await h.text('أيوه');
    assert.equal(h.bot.bookings[0].dateTime, 'الخميس الساعة ١ بليل');
  } finally {
    await h.close();
  }
});

test('a time typed into the area question is rejected, not stored as the area', async () => {
  const h = await startHarness();
  try {
    await h.text('احجز');
    await h.text('تنظيف منازل');
    await h.text('بكرة الساعة ١٠ الصبح');

    const wrong = await h.text('الساعة ١ بليل');
    assert.match(wrong.reply, /ده ميعاد مش منطقة/);
    assert.doesNotMatch(wrong.reply, /الملخص/);

    const right = await h.text('مدينة نصر، شارع عباس العقاد');
    assert.match(right.reply, /الملخص/);
    assert.match(right.reply, /المنطقة: مدينة نصر/);

    await h.text('تمام');
    assert.equal(h.bot.bookings[0].area, 'مدينة نصر، شارع عباس العقاد');
  } finally {
    await h.close();
  }
});

test('an address with a number is still accepted as the area', async () => {
  const h = await startHarness();
  try {
    await h.text('احجز');
    await h.text('كهرباء');
    await h.text('بكرة ١٠');
    const address = await h.text('١٢ شارع عباس العقاد، الدور ٣');
    assert.match(address.reply, /الملخص/);
  } finally {
    await h.close();
  }
});

test('an unclear answer at the confirmation repeats a short hint, not the whole summary', async () => {
  const h = await startHarness();
  try {
    await h.text('احجز');
    await h.text('تنظيف منازل');
    await h.text('بكرة ١٠ الصبح');
    await h.text('فيصل');
    const summary = await h.text('مش متأكد');
    assert.match(summary.reply, /مفهمتش/);
    assert.doesNotMatch(summary.reply, /الملخص/);
    assert.equal(h.bot.bookings.length, 0);

    const yes = await h.text('أيوه');
    assert.match(yes.reply, /BK-/);
    assert.equal(h.bot.bookings.length, 1);
  } finally {
    await h.close();
  }
});
