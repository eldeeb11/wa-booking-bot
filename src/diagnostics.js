// Boot-time check of the WhatsApp account so a silent webhook is visible in the
// logs: which number the ID points at, its status, and whether this app is
// subscribed to the business account (no subscription = no inbound messages).
export async function logWhatsAppState({
  phoneNumberId,
  accessToken,
  appSecret = '',
  verifyToken = '',
  publicUrl = '',
  setSubscription = false,
  wabaId = '',
  subscribe = false,
  apiVersion = 'v27.0',
  baseUrl = 'https://graph.facebook.com',
  fetchImpl = globalThis.fetch,
  log = console,
} = {}) {
  if (!phoneNumberId || !accessToken) return;

  const call = async (path, method = 'GET') => {
    const url = `${baseUrl}/${apiVersion}/${path}${path.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(accessToken)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetchImpl(url, { method, signal: controller.signal });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return { http: res.status, error: json?.error?.message, code: json?.error?.code };
      return json;
    } catch (err) {
      return { error: String(err?.message || err) };
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    const number = await call(
      `${phoneNumberId}?fields=display_phone_number,verified_name,status,quality_rating,code_verification_status,platform_type`,
    );
    log.log(`[diag] phone ${phoneNumberId} -> ${JSON.stringify(number)}`);

    const app = await call('app?fields=id,name,link');
    log.log(`[diag] token-app -> ${JSON.stringify(app)}`);

    if (app?.id && appSecret) {
      const subsUrl = `${baseUrl}/${apiVersion}/${app.id}/subscriptions?access_token=${encodeURIComponent(`${app.id}|${appSecret}`)}`;
      try {
        const res = await fetchImpl(subsUrl);
        const json = await res.json().catch(() => ({}));
        log.log(`[diag] app-subscriptions ${app.id} -> ${JSON.stringify(json)}`);
      } catch (err) {
        log.log(`[diag] app-subscriptions failed -> ${String(err?.message || err)}`);
      }
    }

    if (setSubscription && app?.id && appSecret && verifyToken && publicUrl) {
      const token = encodeURIComponent(`${app.id}|${appSecret}`);
      const qs = new URLSearchParams({
        object: 'whatsapp_business_account',
        callback_url: publicUrl,
        fields: 'messages',
        verify_token: verifyToken,
        access_token: `${app.id}|${appSecret}`,
      });
      try {
        const res = await fetchImpl(`${baseUrl}/${apiVersion}/${app.id}/subscriptions?${qs.toString()}`, { method: 'POST' });
        log.log(`[diag] set-subscription ${app.id} -> ${res.status} ${JSON.stringify(await res.json().catch(() => ({})))}`);
        const check = await fetchImpl(`${baseUrl}/${apiVersion}/${app.id}/subscriptions?access_token=${token}`);
        log.log(`[diag] app-subscriptions(after) -> ${JSON.stringify(await check.json().catch(() => ({})))}`);
      } catch (err) {
        log.log(`[diag] set-subscription failed -> ${String(err?.message || err)}`);
      }
    }

    const accounts = await call('me/whatsapp_business_accounts?fields=id,name');
    log.log(`[diag] waba-list -> ${JSON.stringify(accounts)}`);

    const ids = new Set((accounts?.data || []).map((a) => String(a.id)));
    if (wabaId) ids.add(String(wabaId));

    for (const id of ids) {
      const subs = await call(`${id}/subscribed_apps`);
      log.log(`[diag] subscribed_apps ${id} -> ${JSON.stringify(subs)}`);
      if (subscribe) {
        const result = await call(`${id}/subscribed_apps`, 'POST');
        log.log(`[diag] subscribe ${id} -> ${JSON.stringify(result)}`);
        const after = await call(`${id}/subscribed_apps`);
        log.log(`[diag] subscribed_apps(after) ${id} -> ${JSON.stringify(after)}`);
      }
    }
  } catch (err) {
    log.error('[diag] failed', err?.message || err);
  }
}
