// AI understanding layer: one Gemini call turns a free-text reply into structured
// fields for the booking state machine. Any failure returns null and the caller
// falls back to keyword rules, so the flow never depends on the model.
const SCHEMA_PROMPT = `انت بتفهم رسايل عملاء شركة خدمات منزلية بالعامية المصرية.
هترجع JSON بس، من غير أي كلام حواليه، بالشكل ده:
{"intent":"provide_service|provide_datetime|provide_area|confirm|reject|add_note|ask_price|ask_human|greet|other",
 "valid":true|false,
 "service":"","dateTime":"","area":"","note":"","reply":""}

قواعد:
- intent = اللي العميل عايز يعمله في الرسالة دي، مش اللي إحنا سألنا عنه.
- لو الرسالة إجابة على السؤال الحالي، اختار intent المناسب للسؤال (خدمة/ميعاد/منطقة) واملأ الحقل.
- dateTime لازم يحتوي يوم وساعة لو الاتنين موجودين في الرسالة. لو فيه يوم من غير ساعة، سيب dateTime فاضي و valid=false.
- متحكمش على الميعاد: أي يوم وساعة قالهم العميل يبقوا صالحين، حتى لو بالليل أو متأخر. مفيش مواعيد عمل عندنا في المحادثة دي.
- area لازم تكون عنوان أو منطقة. لو الرسالة وقت مش عنوان، سيب area فاضي و valid=false.
- لو العميل بيصحح حاجة (مثال: "لأ عايز يوم تاني"، "غير الميعاد")، intent=reject.
- لو بيضيف طلب زي "عاوز بنت" أو "اكتب في الملاحظات..."، intent=add_note واملأ note.
- reply = رد قصير بالعامية المصرية (سطرين بالكتير) لو محتاج ترد، وإلا سيبها فاضية.
- ممنوع تخترع أي معلومة عن الشركة: مفيش مواعيد عمل، مفيش أسعار، مفيش سياسات. لو محتاج توضيح اسأل سؤال بس.
- الخدمات المتاحة: %SERVICES%.`;

export function createUnderstanding({
  gemini,
  services = [],
  timeoutMs = 8000,
  log = console,
} = {}) {
  const system = SCHEMA_PROMPT.replace('%SERVICES%', services.join('، '));

  async function interpret({ text, state, draft }) {
    if (!gemini?.enabled) return null;
    const context =
      `الخطوة الحالية: ${state}\n` +
      `اللي اتجمع لحد دلوقتي: خدمة=${draft?.service || '-'} | ميعاد=${draft?.dateTime || '-'} | منطقة=${draft?.area || '-'} | ملاحظات=${draft?.notes || '-'}\n` +
      `رسالة العميل: ${text}`;
    const answer = await gemini.ask(system, context);
    if (!answer) return null;
    return parse(answer, log);
  }

  return { interpret };
}

export function parse(answer, log = console) {
  if (!answer) return null;
  const start = answer.indexOf('{');
  const end = answer.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    const json = JSON.parse(answer.slice(start, end + 1));
    if (!json || typeof json !== 'object' || !json.intent) return null;
    return {
      intent: String(json.intent),
      valid: json.valid !== false,
      service: typeof json.service === 'string' ? json.service.trim().slice(0, 80) : '',
      dateTime: typeof json.dateTime === 'string' ? json.dateTime.trim().slice(0, 80) : '',
      area: typeof json.area === 'string' ? json.area.trim().slice(0, 120) : '',
      note: typeof json.note === 'string' ? json.note.trim().slice(0, 200) : '',
      reply: typeof json.reply === 'string' ? json.reply.trim().slice(0, 300) : '',
    };
  } catch (err) {
    log.warn?.('[understand] bad JSON from model', String(err?.message || err));
    return null;
  }
}
