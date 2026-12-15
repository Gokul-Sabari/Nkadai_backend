type OtpMessage = { requestId: string; phone: string; code: string };

// Details must stay safe to log: never include provider text, codes, phones or tokens.
class DeliveryFailure extends Error {
  constructor(readonly reason: string, readonly details: Record<string, unknown> = {}) { super(reason); }
}

function logDeliveryFailure(requestId: string, provider: string, error: unknown) {
  const cause = error instanceof Error ? error.cause : undefined;
  const networkCode = cause && typeof cause === 'object' && 'code' in cause ? String(cause.code) : undefined;
  const failure = error instanceof DeliveryFailure
    ? { reason: error.reason, ...error.details }
    : { reason: error instanceof Error ? error.name : 'unknown', networkCode };
  console.error(JSON.stringify({ event: 'otp_delivery_failed', otpRequestId: requestId, provider, ...failure }));
}

export function otpDeliveryConfig() {
  const provider = process.env.WHATSAPP_OTP_PROVIDER ?? 'gateway';
  const endpoint = provider === 'askeva' ? process.env.ASKEVA_API_ENDPOINT : process.env.WHATSAPP_OTP_GATEWAY_URL;
  const token = provider === 'askeva' ? process.env.ASKEVA_TOKEN : process.env.WHATSAPP_OTP_GATEWAY_TOKEN;
  if (!['gateway', 'askeva'].includes(provider) || !endpoint || !token) return null;
  try {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
    if (provider === 'askeva' && (!process.env.ASKEVA_TEMPLATE_NAME || !process.env.ASKEVA_TEMPLATE_LANGUAGE)) return null;
    return { provider, endpoint, token };
  } catch { return null; }
}

export async function sendOtp(message: OtpMessage): Promise<string | undefined> {
  const config = otpDeliveryConfig();
  if (!config) throw new Error('WhatsApp delivery is not configured');
  try {
    const url = new URL(config.endpoint);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    let payload: object;
    if (config.provider === 'askeva') {
      // This provider's published client uses a query token. Do not log this URL.
      url.searchParams.set('token', config.token);
      payload = {
        to: message.phone.replace(/^\+/, ''), type: 'template',
        template: {
          name: process.env.ASKEVA_TEMPLATE_NAME,
          language: { policy: 'deterministic', code: process.env.ASKEVA_TEMPLATE_LANGUAGE },
          components: [
            { type: 'body', parameters: [{ type: 'text', text: message.code }] },
            { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: message.code }] },
          ],
        },
      };
    } else {
      headers.Authorization = `Bearer ${config.token}`;
      payload = { ...message, expiresInSeconds: 300 };
    }
    const response = await fetch(url.toString(), { method: 'POST', headers,
      body: JSON.stringify(payload), signal: AbortSignal.timeout(10_000), redirect: 'error' });
    if (!response.ok) { await response.body?.cancel(); throw new DeliveryFailure('provider_http_error', { providerStatus: response.status }); }
    if (config.provider === 'gateway') { await response.body?.cancel(); return; }
    const result: unknown = await response.json();
    if (!result || typeof result !== 'object') throw new DeliveryFailure('invalid_provider_response');
    const record = result as Record<string, unknown>;
    if (record.error || record.success === false || record.status === false || ['error', 'failed', 'failure'].includes(String(record.status).toLowerCase())) {
      throw new DeliveryFailure('provider_reported_failure', { providerStatus: response.status });
    }
    const data = record.data && typeof record.data === 'object' ? record.data as Record<string, unknown> : record;
    const first = Array.isArray(data.messages) ? data.messages[0] as Record<string, unknown> | undefined : undefined;
    const messageId = first?.id ?? data.message_id ?? data.messageId;
    // Do not create a usable challenge on an ambiguous HTTP 200 response.
    if (typeof messageId !== 'string' || !messageId || messageId.length > 200) throw new DeliveryFailure('missing_message_id', { providerStatus: response.status, responseFields: Object.keys(record).slice(0, 20) });
    return messageId;
  } catch (error) {
    logDeliveryFailure(message.requestId, config.provider, error);
    // Never expose provider response bodies, OTPs, URLs or tokens to logs/clients.
    // eslint-disable-next-line preserve-caught-error -- the cause may contain the token URL
    throw new Error('WhatsApp delivery unavailable');
  }
}
