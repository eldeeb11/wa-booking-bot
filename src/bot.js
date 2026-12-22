import { randomBytes } from 'node:crypto';
import { COPY } from './replies.js';

export const STATE = {
  IDLE: 'idle',
  SERVICE: 'service',
  DATETIME: 'datetime',
  AREA: 'area',
  CONFIRM: 'confirm',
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
  cancel: ['الغاء', 'الغي', 'ألغي', 'الغى', 'cancel', 'بلاش', 'وقف'],
  thanks: ['شكرا', 'متشكر', 'تسلم', 'thanks', 'thank'],
  yes: ['اه', 'ايوه', 'اكيد', 'تمام', 'ماشي', 'اوكي', 'اوك', 'صح', 'موافق', 'تاكيد', 'اكد', 'yes', 'y', '1', 'ok', 'okay'],
  no: ['لا', 'لاء', 'لأ', 'غلط', 'تعديل', 'no', 'n', '0'],
};

const DAY_HINTS = [
  'بكره', 'النهارده', 'اليوم', 'السبت', 'الاحد', 'الاتنين', 'الثلاثاء', 'الاربع',
  'الخميس', 'الجمعه', 'بعد', 'يوم', 'شهر', 'الجاي', 'الجيه',
];

const TIME_HINTS = ['الساعه', 'الصبح', 'العصر', 'الليل', 'بالليل', 'الظهر', 'المغرب', 'الفجر', 'بعد', 'ساعه'];

// Address words win over time words: "١٢ شارع عباس" is an address, not a time.
const ADDRESS_HINTS = [
  'شارع', 'ش', 'عماره', 'ميدان', 'حي', 'منطقه', 'بجوار', 'جنب', 'امام', 'فيلا', 'شقه',
  'الدور', 'الطابق', 'كمبوند', 'مدينه', 'قريه', 'محافظه', 'مول', 'برج', 'عقار', 'شارعنا',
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
  services = [],
  now = () => Date.now(),
  log = console,
} = {}) {
  const bookings = [];

  function newRef() {
    return `BK-${randomBytes(2).toString('hex').toUpperCase()}`;
  }

  async function freeChat(text, normalized) {
    if (gemini.enabled) {
      const answer = await gemini.ask(
        'انت مساعد خدمه عملاء مصري لشركه خدمات منزليه. رد بالعاميه المصريه في سطرين بالكتير، ' +
          'من غير ماركداون ومن غير لينكات. الخدمات المتاحه: ' +
          `${services.join('، ')}. لو العميل عايز يحجز قوله يكتب كلمه (احجز).`,
        text,
      );
      const clean = cleanModelReply(answer);
      if (clean) return clean;
    }
    return COPY.fallback;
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

    if (hasWord(tokens, WORDS.prices)) {
      return COPY.prices(services);
    }

    if (hasWord(tokens, WORDS.human)) {
      return COPY.human;
    }

    if (hasWord(tokens, WORDS.thanks) && current.state === STATE.IDLE) {
      return COPY.thanks;
    }

    if (hasWord(tokens, WORDS.book)) {
      store.set(from, { state: STATE.SERVICE, updatedAt: now() });
      return COPY.askService(services);
    }

    switch (current.state) {
      case STATE.SERVICE: {
        if (normalized.length < 2) return COPY.askService(services);
        const next = { ...current, state: STATE.DATETIME, service: raw.slice(0, 80), updatedAt: now() };
        store.set(from, next);
        return COPY.askDateTime;
      }
      case STATE.DATETIME: {
        const time = hasClockTime(normalized);
        const day = hasDay(normalized);

        // "الخميس" alone: keep the day, ask for the hour instead of accepting it.
        if (day && !time) {
          store.set(from, { ...current, state: STATE.DATETIME, dayText: raw.slice(0, 60), needTime: true, updatedAt: now() });
          return COPY.askTime;
        }

        if (current.needTime) {
          const combined = current.dayText ? `${current.dayText} ${raw}`.slice(0, 80) : raw.slice(0, 80);
          store.set(from, { ...current, state: STATE.AREA, dateTime: combined, needTime: false, updatedAt: now() });
          return COPY.askArea;
        }

        if (!time && !day) {
          store.set(from, { ...current, updatedAt: now() });
          return COPY.badDateTime;
        }

        store.set(from, { ...current, state: STATE.AREA, dateTime: raw.slice(0, 80), updatedAt: now() });
        return COPY.askArea;
      }
      case STATE.AREA: {
        if (normalized.length < 2) return COPY.askArea;
        if (looksLikeTimeNotAddress(normalized)) return COPY.areaLooksLikeTime;
        const draft = { ...current, state: STATE.CONFIRM, area: raw.slice(0, 120), updatedAt: now() };
        store.set(from, draft);
        return COPY.summary(draft);
      }
      case STATE.CONFIRM: {
        if (hasWord(tokens, WORDS.yes)) {
          const booking = {
            ref: newRef(),
            phone: from,
            service: current.service,
            dateTime: current.dateTime,
            area: current.area,
            createdAt: new Date(now()).toISOString(),
          };
          bookings.push(booking);
          if (bookings.length > 200) bookings.shift();
          store.delete(from);
          log.log(`[booking] ${JSON.stringify(booking)}`);
          return COPY.confirmed(booking.ref);
        }
        if (hasWord(tokens, WORDS.no)) {
          store.set(from, { state: STATE.SERVICE, updatedAt: now() });
          return COPY.restart;
        }
        return COPY.confirmHint;
      }
      default:
        return freeChat(raw, normalized);
    }
  }

  return { handle, bookings };
}
