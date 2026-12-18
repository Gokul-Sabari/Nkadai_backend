import { afterEach, beforeEach, expect, it, vi } from 'vitest';

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('SHOPIFY_SHOP', 'test-shop.myshopify.com');
  vi.stubEnv('SHOPIFY_CLIENT_ID', 'test-client');
  vi.stubEnv('SHOPIFY_CLIENT_SECRET', 'test-only-secret');
  vi.stubEnv('SHOPIFY_API_VERSION', '2026-10');
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers(); });

it('shares concurrent token requests and renews before the 24-hour expiry', async () => {
  vi.useFakeTimers();
  const mockedFetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ access_token: 'token-1', expires_in: 86400 }))
    .mockResolvedValueOnce(Response.json({ access_token: 'token-2', expires_in: 86400 }));
  vi.stubGlobal('fetch', mockedFetch);
  const { accessToken } = await import('../src/modules/shopify/client.js');
  expect(await Promise.all([accessToken(), accessToken(), accessToken()])).toEqual(['token-1', 'token-1', 'token-1']);
  expect(mockedFetch).toHaveBeenCalledTimes(1);
  vi.setSystemTime(Date.now() + (86400 - 240) * 1000);
  expect(await accessToken()).toBe('token-2');
  expect(mockedFetch).toHaveBeenCalledTimes(2);
  expect(mockedFetch.mock.calls[0][0]).toBe('https://test-shop.myshopify.com/admin/oauth/access_token');
  expect(mockedFetch.mock.calls[0][1].body.get('grant_type')).toBe('client_credentials');
});

it('reacquires a rejected token once and retries the GraphQL request', async () => {
  const mockedFetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ access_token: 'token-1', expires_in: 86400 }))
    .mockResolvedValueOnce(new Response('', { status: 401 }))
    .mockResolvedValueOnce(Response.json({ access_token: 'token-2', expires_in: 86400 }))
    .mockResolvedValueOnce(Response.json({ data: { shop: { name: 'Test' } } }));
  vi.stubGlobal('fetch', mockedFetch);
  const { graphql } = await import('../src/modules/shopify/client.js');
  expect(await graphql('{shop{name}}')).toEqual({ shop: { name: 'Test' } });
  expect(mockedFetch.mock.calls[1][1].headers['X-Shopify-Access-Token']).toBe('token-1');
  expect(mockedFetch.mock.calls[3][1].headers['X-Shopify-Access-Token']).toBe('token-2');
});

it('reports a safe OAuth error code without returning the secret or provider description', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ error: 'invalid_client',
    error_description: 'sensitive-provider-body' }, { status: 400 })));
  const { accessToken } = await import('../src/modules/shopify/client.js');
  await expect(accessToken()).rejects.toThrow(/^SHOPIFY_TOKEN_HTTP_400_INVALID_CLIENT$/);
});

it('identifies Shopify HTML installation failures without exposing the HTML body', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>App is not installed. sensitive-provider-body</html>', {
    status: 400, headers: { 'Content-Type': 'text/html' },
  })));
  const { accessToken } = await import('../src/modules/shopify/client.js');
  await expect(accessToken()).rejects.toThrow(/^SHOPIFY_TOKEN_HTTP_400_APP_NOT_INSTALLED$/);
});
