import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { otpDeliveryConfig, sendOtp } from '../src/otp-delivery.js';

const message = { requestId: 'test-challenge', phone: '+919876543210', code: '123456' };
beforeEach(() => {
  vi.stubEnv('WHATSAPP_OTP_PROVIDER', 'askeva');
  vi.stubEnv('ASKEVA_API_ENDPOINT', 'https://backend.askeva.io/v1/message/send-message');
  vi.stubEnv('ASKEVA_TOKEN', 'fake-test-token');
  vi.stubEnv('ASKEVA_TEMPLATE_NAME', 'otpenglish');
  vi.stubEnv('ASKEVA_TEMPLATE_LANGUAGE', 'en');
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('Askeva OTP delivery', () => {
  it('sends the same code in the body and authentication button and captures acceptance', async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({ messages: [{ id: 'wamid.test' }] }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await sendOtp(message)).toBe('wamid.test');
    const [endpoint, options] = fetchMock.mock.calls[0];
    expect(new URL(endpoint).searchParams.get('token')).toBe('fake-test-token');
    expect(JSON.parse(options.body)).toEqual({ to: '919876543210', type: 'template', template: {
      name: 'otpenglish', language: { policy: 'deterministic', code: 'en' }, components: [
        { type: 'body', parameters: [{ type: 'text', text: '123456' }] },
        { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: '123456' }] },
      ],
    } });
    expect(options.redirect).toBe('error');
  });
  it('fails on HTTP errors, logical errors and ambiguous acceptance', async () => {
    for (const response of [new Response('', { status: 401 }), Response.json({ success: false }), Response.json({ error: { message: 'bad template' } }), Response.json({ success: true })]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
      await expect(sendOtp(message)).rejects.toThrow('WhatsApp delivery unavailable');
    }
  });
  it('does not leak provider errors that may contain credentials', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('secret-token-in-url')));
    await expect(sendOtp(message)).rejects.toThrow(/^WhatsApp delivery unavailable$/);
  });
  it('rejects missing tokens and insecure/credential-bearing URLs before sending', async () => {
    vi.stubEnv('ASKEVA_TOKEN', '');
    expect(otpDeliveryConfig()).toBeNull();
    vi.stubEnv('ASKEVA_TOKEN', 'fake-token');
    for (const url of ['http://backend.askeva.io', 'https://user:password@example.com', 'https://example.com?token=secret']) {
      vi.stubEnv('ASKEVA_API_ENDPOINT', url);
      expect(otpDeliveryConfig()).toBeNull();
    }
  });
  it('preserves the existing HTTPS gateway contract', async () => {
    vi.stubEnv('WHATSAPP_OTP_PROVIDER', 'gateway');
    vi.stubEnv('WHATSAPP_OTP_GATEWAY_URL', 'https://gateway.example/send');
    vi.stubEnv('WHATSAPP_OTP_GATEWAY_TOKEN', 'gateway-token');
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 202 }));
    vi.stubGlobal('fetch', fetchMock);
    await sendOtp(message);
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer gateway-token');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ ...message, expiresInSeconds: 300 });
  });
});
