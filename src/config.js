const REQUIRED = ['WA_VERIFY_TOKEN', 'WA_ACCESS_TOKEN', 'WA_PHONE_NUMBER_ID', 'WA_APP_SECRET'];

export function loadConfig(env = process.env) {
  return {
    port: Number(env.PORT || 3000),
    verifyToken: env.WA_VERIFY_TOKEN || '',
    accessToken: env.WA_ACCESS_TOKEN || '',
    phoneNumberId: env.WA_PHONE_NUMBER_ID || '',
    appSecret: env.WA_APP_SECRET || '',
    graphApiVersion: env.GRAPH_API_VERSION || 'v27.0',
    graphBaseUrl: env.GRAPH_BASE_URL || 'https://graph.facebook.com',
    geminiApiKey: env.GEMINI_API_KEY || '',
    geminiModel: env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    geminiBaseUrl: env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com',
    stateTtlMinutes: Number(env.STATE_TTL_MINUTES || 30),
    bookingsToken: env.BOOKINGS_TOKEN || '',
    wabaId: env.WA_WABA_ID || '',
    subscribeApp: env.WA_SUBSCRIBE_APP === '1',
    publicUrl: env.PUBLIC_WEBHOOK_URL || '',
    setSubscription: env.WA_SET_SUBSCRIPTION === '1',
    services: (env.SERVICES || 'تنظيف منازل,تنظيف سجاد,صيانة تكييف,كهرباء,سباكة')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    missing: REQUIRED.filter((k) => !env[k]),
  };
}
