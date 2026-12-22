import { randomBytes } from 'node:crypto';
import { COPY } from './replies.js';

export const STATE = {
  IDLE: 'idle',
  SERVICE: 'service',
  DATETIME: 'datetime',
  AREA: 'area',
  CONFIRM: 'confirm',
  EDIT: 'edit',
};

// Matching only: strip tashkeel/tatweel and unify alef/ya/ta-marbuta, then lowercase.
export function normalize(text = '') {
  return String(text)
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const WORDS = {
  book: ['احجز', 'حجز', 'احجزلي', 'بوكينج', 'book', 'booking', 'reserve'],
  prices: ['سعر', 'اسعار', 'بكام', 'كام', 'تكلفه', 'عرض', 'price', 'prices', 'cost'],
  human: ['موظف', 'بشري', 'انسان', 'اتكلم', 'كلمني', 'human', 'agent', 'support'],
  cancel: ['الغاء', 'الغي', 'الغى', 'cancel', 'بلاش', 'وقف'],
  thanks: ['شكرا', 'متشكر', 'تسلم', 'thanks', 'thank'],
  yes: ['اه', 'ايوه', 'اكيد', 'تمام', 'ماشي', 'اوكي', 'اوك', 'صح', 'موافق', 'تاكيد', 'اكد', 'yes', 'y', '1', 'ok', 'okay'],
  no: ['لا', 'لاء', 'لأ', 'غلط', 'تعديل', 'no', 'n', '0'],
  edit: ['تعديل', 'اعدل', 'غير', 'غيّر', 'بدل', 'مش عايز', 'لأ مش'],
  note: ['ملاحظ', 'ملاحظات', 'اكتب', 'سجل'],
};

const DAY_HINTS = [
  'بكره', 'النهارده', 'اليوم', 'السبت', 'الاحد', 'الاتنين', 'الثلاثاء', 'الاربع',
  'الخميس', 'الجمعه', 'بعد', 'يوم', 'شهر', 'الجاي', 'الجيه',
];

const TIME_HINTS = ['الساعه', 'الصبح', 'العصر', 'الليل', 'بالليل', 'الظهر', 'المغرب', 'الفجر', 'بعد', 'ساعه'];

// Address words win over time words: "١٢ شارع عباس" is an address, not a time.
const ADDRESS_HINTS = [
  'شارع', 'ش', 'عماره', 'ميدان', 'حي', 'منطقه', 'بجوار', 'جنب', 'امام', 'فيلا', 'شقه',
  'الدور', 'الطابق', 'كمبوند', 'مدينه', 'قريه', 'محافظه', 'مول', 'برج', 'عقار',
];

function hasWord(tokens, list) {
  return tokens.some((t) => list.includes(t));
}

function hasClockTime(normalized) {
  if (/\d/.test(normalized)) return true;
  return TIME_HINTS.some((hint) => normalized.includes(hint));
}

function hasDay(normalized) {
  return DAY_HINTS.some((hint) => normalized.includes(hint));
}

// A time-only answer such as "الساعة ١ بليل" is not an address.
function looksLikeTimeNotAddress(normalized) {
  if (ADDRESS_HINTS.some((hint) => normalized.includes(hint))) return false;
  if (normalized.split(' ').length > 6) return false;
  return TIME_HINTS.some((hint) => normalized.includes(hint));
}

// "قصر النيل يوم الخميس الساعة 10" + area "قصر النيل" → "يوم الخميس الساعة 10"
function stripOtherFields(value, others) {
  let out = String(value || '');
  for (const other of others) {
    if (!other || other.length < 3) continue;
    out = out.split(other).join(' ');
  }
  return out.replace(/\s+/g, ' ').replace(/^[،,\-\s]+|[،,\-\s]+$/g, '').trim();
}

function cleanModelReply(text) {
  if (!text) return '';
  const cleaned = String(text)
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > 400 ? `${cleaned.slice(0, 397)}...` : cleaned;
}

export function createBot({
  store,
  gemini = { ask: async () => null, enabled: false },
  understanding = null,
  services = [],
  now = () => Date.now(),
  log = console,
} = {}) {
  const bookings = [];

  function newRef() {
    return `BK-${randomBytes(2).toString('hex').toUpperCase()}`;
  }

  function askNext(draft) {
    if (!draft.service) return COPY.askService(services);
    if (!draft.dateTime) return COPY.askDateTime;
    if (!draft.area) return COPY.askArea;
    return COPY.summary(draft);
  }

  function createBooking(from, draft) {
    const booking = {
      ref: newRef(),
      phone: from,
      service: draft.service,
      dateTime: draft.dateTime,
      area: draft.area,
      notes: draft.notes || '',
      createdAt: new Date(now()).toISOString(),
    };
    bookings.push(booking);
    if (bookings.length > 200) bookings.shift();
    store.delete(from);
    log.log(`[booking] ${JSON.stringify(booking)}`);
    return COPY.confirmed(booking.ref);
  }

  // Model result → state machine. Returns null when the intent is not actionable.
  function applyModel(result, draft, from) {
    const next = { ...draft };
    switch (result.intent) {
      case 'provide_service':
        if (result.valid && result.service) {
          next.service = result.service;
          if (result.area) next.area = result.area;
          if (result.dateTime) next.dateTime = stripOtherFields(result.dateTime, [result.area, result.service]);
          next.state = STATE.DATETIME;
          store.set(from, next);
          return COPY.askDateTime;
        }
        return null;
      case 'provide_datetime':
        if (result.valid && result.dateTime) {
          if (result.area) next.area = result.area;
          if (result.service) next.service = result.service;
          next.dateTime = stripOtherFields(result.dateTime, [result.area, result.service]) || result.dateTime;
          next.state = next.area ? STATE.CONFIRM : STATE.AREA;
          next.needTime = false;
          store.set(from, next);
          return askNext(next);
        }
        if (result.dateTime && hasDay(normalize(result.dateTime)) && !hasClockTime(normalize(result.dateTime))) {
          next.dayText = result.dateTime;
          next.needTime = true;
          next.state = STATE.DATETIME;
          store.set(from, next);
          return COPY.askTime;
        }
        return null;
      case 'provide_area':
        if (result.valid && result.area) {
          next.area = result.area;
          if (result.dateTime) next.dateTime = stripOtherFields(result.dateTime, [result.area]);
          if (result.service) next.service = result.service;
          next.state = STATE.CONFIRM;
          store.set(from, next);
          return COPY.summary(next);
        }
        return null;
      case 'add_note':
        if (result.note) {
          next.notes = next.notes ? `${next.notes}، ${result.note}` : result.note;
          next.state = next.service && next.dateTime && next.area ? STATE.CONFIRM : next.state;
          store.set(from, next);
          if (next.state === STATE.CONFIRM) return COPY.noteAdded(next.notes);
          return COPY.noteAdded(next.notes);
        }
        return null;
      case 'confirm':
        if (next.service && next.dateTime && next.area) return createBooking(from, next);
        store.set(from, next);
        return askNext(next);
      case 'reject':
        next.state = STATE.EDIT;
        store.set(from, next);
        return COPY.askEdit;
      case 'ask_price':
        return COPY.priceInfo;
      case 'ask_human':
        return COPY.human;
      default:
        return null;
    }
  }

  async function handle({ from, text }) {
    const raw = String(text || '').trim();
    const normalized = normalize(raw);
    const tokens = normalized.split(/[\s،,.!?؟:;()-]+/).filter(Boolean);
    const current = store.get(from) || { state: STATE.IDLE };

    if (hasWord(tokens, WORDS.cancel)) {
      store.delete(from);
      return COPY.cancelled;
    }

    // AI layer first: it understands corrections, notes and messy dates.
    if (understanding && gemini.enabled) {
      const result = await understanding.interpret({ text: raw, state: current.state, draft: current });
      if (result) {
        const applied = applyModel(result, current, from);
        if (applied) return applied;
        const smallTalk = result.intent === 'other' || result.intent === 'greet';
        if (smallTalk && result.reply) return cleanModelReply(result.reply);
      }
    }

    if (hasWord(tokens, WORDS.prices)) return COPY.priceInfo;
    if (hasWord(tokens, WORDS.human)) return COPY.human;
    if (hasWord(tokens, WORDS.thanks) && current.state === STATE.IDLE) return COPY.thanks;

    if (hasWord(tokens, WORDS.book)) {
      store.set(from, { state: STATE.SERVICE, updatedAt: now() });
      return COPY.askService(services);
    }

    switch (current.state) {
      case STATE.EDIT: {
        if (normalized.includes('خدم')) {
          store.set(from, { ...current, state: STATE.SERVICE });
          return COPY.askService(services);
        }
        if (normalized.includes('ميعاد') || normalized.includes('وقت') || normalized.includes('يوم')) {
          store.set(from, { ...current, state: STATE.DATETIME, needTime: false });
          return COPY.askDateTime;
        }
        if (normalized.includes('منطق') || normalized.includes('عنوان')) {
          store.set(from, { ...current, state: STATE.AREA });
          return COPY.askArea;
        }
        return COPY.askEdit;
      }
      case STATE.SERVICE: {
        if (normalized.length < 2) return COPY.askService(services);
        const next = { ...current, state: STATE.DATETIME, service: raw.slice(0, 80), updatedAt: now() };
        if (next.dateTime && next.area) next.state = STATE.CONFIRM;
        store.set(from, next);
        return askNext(next);
      }
      case STATE.DATETIME: {
        const time = hasClockTime(normalized);
        const day = hasDay(normalized);

        if (day && !time) {
          store.set(from, { ...current, state: STATE.DATETIME, dayText: raw.slice(0, 60), needTime: true, updatedAt: now() });
          return COPY.askTime;
        }

        if (current.needTime) {
          const combined = current.dayText ? `${current.dayText} ${raw}`.slice(0, 80) : raw.slice(0, 80);
          const draft = { ...current, state: current.area ? STATE.CONFIRM : STATE.AREA, dateTime: combined, needTime: false, updatedAt: now() };
          store.set(from, draft);
          return askNext(draft);
        }

        if (!time && !day) {
          store.set(from, { ...current, updatedAt: now() });
          return COPY.badDateTime;
        }

        const filled = { ...current, state: current.area ? STATE.CONFIRM : STATE.AREA, dateTime: raw.slice(0, 80), updatedAt: now() };
        store.set(from, filled);
        return askNext(filled);
      }
      case STATE.AREA: {
        if (normalized.length < 2) return COPY.askArea;
        if (looksLikeTimeNotAddress(normalized)) return COPY.areaLooksLikeTime;
        const draft = { ...current, state: STATE.CONFIRM, area: raw.slice(0, 120), updatedAt: now() };
        store.set(from, draft);
        return COPY.summary(draft);
      }
      case STATE.CONFIRM: {
        if (hasWord(tokens, WORDS.yes)) return createBooking(from, current);
        if (hasWord(tokens, WORDS.no) || hasWord(tokens, WORDS.edit)) {
          store.set(from, { ...current, state: STATE.EDIT, updatedAt: now() });
          return COPY.askEdit;
        }
        const isNote = hasWord(tokens, WORDS.note) || normalized.startsWith('عايز') || normalized.startsWith('عاوز');
        if (isNote) {
          const note = raw.replace(/^(اكتب|سجل)\s*(في|ف)\s*الملاحظ(ات|ه)\s*/i, '').trim() || raw;
          const draft = { ...current, notes: note.slice(0, 200), updatedAt: now() };
          store.set(from, draft);
          return COPY.noteAdded(draft.notes);
        }
        return COPY.confirmHint;
      }
      default: {
        if (gemini.enabled) {
          const answer = await gemini.ask(
            'انت مساعد خدمه عملاء مصري لشركه خدمات منزليه. رد بالعاميه المصريه في سطرين بالكتير، ' +
              'من غير ماركداون ومن غير لينكات. الخدمات المتاحه: ' +
              `${services.join('، ')}. لو العميل عايز يحجز قوله يكتب كلمه (احجز).`,
            raw,
          );
          const clean = cleanModelReply(answer);
          if (clean) return clean;
        }
        return COPY.fallback;
      }
    }
  }

  return { handle, bookings };
}
