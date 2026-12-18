import 'dotenv/config';
import { z } from 'zod';
import { AppError } from '../../platform/errors.js';

export function shopifyConfig() {
  return z.object({
    SHOPIFY_SHOP: z.string().regex(/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/),
    SHOPIFY_CLIENT_ID: z.string().min(1), SHOPIFY_CLIENT_SECRET: z.string().min(1),
    SHOPIFY_API_VERSION: z.string().regex(/^\d{4}-\d{2}$/).default('2026-10'),
  }).parse(process.env);
}

let cached: { value: string; expiresAt: number } | undefined;
let pending: Promise<string> | undefined;
export async function accessToken(): Promise<string> {
  if (cached && cached.expiresAt > Date.now() + 300000) return cached.value;
  if (pending) return pending;
  pending = (async () => {
    const c = shopifyConfig();
    const response = await fetch(`https://${c.SHOPIFY_SHOP}/admin/oauth/access_token`, {
      method: 'POST', body: new URLSearchParams({ grant_type: 'client_credentials',
        client_id: c.SHOPIFY_CLIENT_ID, client_secret: c.SHOPIFY_CLIENT_SECRET }),
      signal: AbortSignal.timeout(15000), redirect: 'error',
    });
    if (!response.ok) {
      // Shopify can return an HTML installation error rather than OAuth JSON.
      // Inspect it locally for fixed categories; never log or return the provider body.
      const rawFailure = await response.text();
      let failure: { error?: unknown; error_description?: unknown } | null = null;
      try { failure = JSON.parse(rawFailure) as { error?: unknown; error_description?: unknown }; } catch { /* Non-JSON Shopify error. */ }
      const known = ['invalid_client', 'invalid_request', 'invalid_scope', 'unauthorized_client', 'unsupported_grant_type', 'access_denied'];
      const detail = `${typeof failure?.error === 'string' ? failure.error : ''} ${typeof failure?.error_description === 'string' ? failure.error_description : ''}`;
      const match = known.find(item => detail.includes(item));
      const category = /not installed|installation.{0,20}required/i.test(rawFailure) ? 'APP_NOT_INSTALLED' : /same organization|same organisation|owned by|organization/i.test(detail) ? 'ORGANIZATION_RESTRICTION' :
        /invalid.*(?:secret|client|credentials)|(?:secret|client|credentials).*invalid/i.test(detail) ? 'INVALID_CREDENTIALS' : undefined;
      const code = match ? `_${match.toUpperCase()}` : category ? `_${category}` : '';
      throw new Error(`SHOPIFY_TOKEN_HTTP_${response.status}${code}`);
    }
    const token = z.object({ access_token: z.string().min(1), expires_in: z.number().positive() }).parse(await response.json());
    cached = { value: token.access_token, expiresAt: Date.now() + token.expires_in * 1000 };
    return cached.value;
  })();
  try { return await pending; } finally { pending = undefined; }
}

export async function graphql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const c = shopifyConfig();
  for (let attempt = 0; attempt < 5; attempt++) {
    const response = await fetch(`https://${c.SHOPIFY_SHOP}/admin/api/${c.SHOPIFY_API_VERSION}/graphql.json`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': await accessToken() },
      body: JSON.stringify({ query, variables }), signal: AbortSignal.timeout(20000), redirect: 'error',
    });
    if (response.status === 401 && attempt === 0) { cached = undefined; await response.body?.cancel(); continue; }
    if (response.status === 429 || response.status >= 500) {
      const delay = Math.min(30000, Math.max(1000 * 2 ** attempt, Number(response.headers.get('retry-after') || 0) * 1000));
      await response.body?.cancel();
      await new Promise(resolve => setTimeout(resolve, delay)); continue;
    }
    if (!response.ok) throw new Error(`SHOPIFY_HTTP_${response.status}`);
    const body = await response.json() as { data?: T; errors?: { message?: string; extensions?: { code?: string } }[] };
    if (body.errors?.some(e => e.extensions?.code === 'THROTTLED')) {
      await new Promise(resolve => setTimeout(resolve, 1000 * 2 ** attempt)); continue;
    }
    if (body.errors?.some(e => e.extensions?.code === 'ACCESS_DENIED' || /access denied|not approved to access/i.test(e.message || ''))) {
      throw new AppError(403, 'SHOPIFY_ACCESS_DENIED', 'Shopify denied access. Check the scopes listed for this endpoint and protected customer data approval.');
    }
    if (body.errors?.length || !body.data) throw new AppError(502, 'SHOPIFY_GRAPHQL_FAILED', 'Shopify rejected the API query; verify access and the configured API version.');
    return body.data;
  }
  throw new Error('SHOPIFY_RETRIES_EXHAUSTED');
}
