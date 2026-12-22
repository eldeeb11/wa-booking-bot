import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startHarness } from './helpers.js';
import { parse } from '../src/understand.js';

const silent = { warn() {}, log() {}, error() {} };

function modelFromMap(map) {
  return {
    enabled: true,
    ask: async () => null,
    interpret: async ({ text }) => map[text] || null,
  };
}

test('the AI layer accepts a messy date the keyword rules would reject', async () => {
  const understanding = modelFromMap({
    'يزم الخميس الساعة ١ بليل': { intent: 'provide_datetime', valid: true, dateTime: 'الخميس الساعة ١ بليل', reply: '' },
    المعادي: { intent: 'provide_area', valid: true, area: 'المعادي', reply: '' },
    تمام: { intent: 'confirm', valid: true, reply: '' },
  });
  const h = await startHarness({ gemini: { enabled: true, ask: async () => null }, understanding });
  try {
    await h.text('احجز');
    await h.text('تنظيف سجاد');
    const messy = await h.text('يزم الخميس الساعة ١ بليل');
    assert.match(messy.reply, /المنطقة|العنوان/);

    await h.text('المعادي');
    const summary = await h.text('تمام');
    assert.match(summary.reply, /تم/);
    assert.equal(h.bot.bookings[0].dateTime, 'الخميس الساعة ١ بليل');
  } finally {
    await h.close();
  }
});

test('the AI layer treats a correction as a correction', async () => {
  const understanding = modelFromMap({
    'بس واحدة اللي تجي': { intent: 'reject', valid: true, reply: '' },
  });
  const h = await startHarness({ gemini: { enabled: true, ask: async () => null }, understanding });
  try {
    await h.text('احجز');
    await h.text('كهرباء');
    await h.text('بكرة ١٠');
    await h.text('فيصل');
    const correction = await h.text('بس واحدة اللي تجي');
    assert.match(correction.reply, /تعدل إيه/);
  } finally {
    await h.close();
  }
});

test('the AI layer stores a note like "عاوز بنت" on the booking', async () => {
  const understanding = modelFromMap({
    بنت: { intent: 'add_note', valid: true, note: 'عاوز بنت', reply: '' },
    أيوه: { intent: 'confirm', valid: true, reply: '' },
  });
  const h = await startHarness({ gemini: { enabled: true, ask: async () => null }, understanding });
  try {
    await h.text('احجز');
    await h.text('تنظيف منازل');
    await h.text('بكرة ١٠');
    await h.text('مدينة نصر');
    const note = await h.text('بنت');
    assert.match(note.reply, /سجلت ملاحظتك/);
    assert.match(note.reply, /عاوز بنت/);

    await h.text('أيوه');
    assert.equal(h.bot.bookings[0].notes, 'عاوز بنت');
  } finally {
    await h.close();
  }
});

test('without the model, a note written at the confirmation is still saved', async () => {
  const h = await startHarness();
  try {
    await h.text('احجز');
    await h.text('تنظيف منازل');
    await h.text('بكرة ١٠');
    await h.text('مدينة نصر');
    const note = await h.text('اكتب في الملاحظات اني عاوز بنت');
    assert.match(note.reply, /سجلت ملاحظتك/);

    await h.text('أيوه');
    assert.equal(h.bot.bookings[0].notes, 'اني عاوز بنت');
  } finally {
    await h.close();
  }
});

test('a failing AI layer falls back to the keyword flow', async () => {
  const understanding = { interpret: async () => null };
  const h = await startHarness({ gemini: { enabled: true, ask: async () => null }, understanding });
  try {
    await h.text('احجز');
    const service = await h.text('كهرباء');
    assert.match(service.reply, /الميعاد/);
    const time = await h.text('بكرة ١٠ الصبح');
    assert.match(time.reply, /المنطقة|العنوان/);
  } finally {
    await h.close();
  }
});

test('a model reply that is not valid JSON is ignored', () => {
  assert.equal(parse('معلش مش فاهم', silent), null);
  assert.equal(parse('{"intent":"confirm"}', silent).intent, 'confirm');
  assert.equal(parse('```json\n{"intent":"reject","valid":false}\n```', silent).intent, 'reject');
});

test('an area the model also returns is stripped out of the date/time', async () => {
  const understanding = modelFromMap({
    'قصر النيل يوم الخميس الساعه 10': {
      intent: 'provide_datetime',
      valid: true,
      dateTime: 'قصر النيل يوم الخميس الساعه   10',
      area: 'قصر النيل',
      reply: '',
    },
    أيوه: { intent: 'confirm', valid: true, reply: '' },
  });
  const h = await startHarness({ gemini: { enabled: true, ask: async () => null }, understanding });
  try {
    await h.text('احجز');
    await h.text('سباكة');
    const both = await h.text('قصر النيل يوم الخميس الساعه 10');
    assert.match(both.reply, /الملخص/);
    assert.match(both.reply, /يوم الخميس الساعه 10/);
    assert.doesNotMatch(both.reply, /الميعاد: قصر النيل/);

    await h.text('أيوه');
    assert.equal(h.bot.bookings[0].dateTime, 'يوم الخميس الساعه 10');
    assert.equal(h.bot.bookings[0].area, 'قصر النيل');
  } finally {
    await h.close();
  }
});
