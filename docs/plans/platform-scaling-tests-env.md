# Plan: Scaling fixes, missing tests and environment setup

Issue: none yet
Owner (human): to be confirmed
Module: platform, auth, profiles, orders, fusions
Branch: to be confirmed (the working tree currently has uncommitted work on `main`)
Status: Draft

## Goal
Remove the bottlenecks that stop throughput growing when API and worker replicas are added, cover the untested logic, and make the environment template complete and usable.

## Scope - files allowed to change
- `src/platform/config.ts`, `src/platform/cache.ts`, `src/app.ts`
- `src/auth.ts` only if step 1 needs it
- `src/modules/profiles/service.ts`, `src/modules/reviews/routes.ts`
- `src/modules/catalog/admin-routes.ts`
- `src/modules/fusions/routes.ts`
- `src/modules/orders/outbox.ts`
- `compose.yaml`, `infra/k8s/` (environment values and worker)
- `.env.example`, `.env` (needs explicit approval)
- `tests/`, `docs/scalable-backend.md`

## Out of scope
- Existing ERP tables, existing migrations, schema changes
- New npm packages (so no Redis)
- CI/CD workflows
- Running migrations, seeds or load tests against the real database
- Sending real WhatsApp messages or ERP orders

## Current behavior
Baseline on 2026-12-15: typecheck and lint clean, 68 of 68 tests passing. All database tests use mocks.

Already in place: stateless API, bounded connection pool, overload rejection (503 + Retry-After), catalogue cache with request coalescing, cursor pagination, idempotent orders, transactional outbox, graceful shutdown.

Problems found by reading the code (not yet reproduced under load):

1. **Login limit is shared by everyone behind a load balancer.** `src/auth.ts` limits OTP requests to 20/hour per store and `req.ip`. `trust proxy` is never set, so behind a proxy `req.ip` is the proxy's address and the whole store can be limited to 20 logins/hour.
2. **Every review clears every customer's cached profile.** `src/modules/reviews/routes.ts` calls `invalidateProfiles()`, which empties the whole cache. Under write traffic the cache stops helping.
3. **Workers compete for the same order.** `src/modules/orders/outbox.ts` has every worker select the same oldest task, then race to claim it. Adding workers mostly adds failed claims.
4. **Recipe saves do not retry deadlocks.** `src/modules/fusions/routes.ts` uses a Serializable transaction without `retryTransaction`, so concurrent saves can return avoidable 503s.
5. **Listing updates respond before clearing the cache.** `src/modules/catalog/admin-routes.ts` sends the response first, so an immediate read can be stale.
6. **The deployed setup is incomplete.** `compose.yaml` passes only `DATABASE_URL` to the API, so OTP and admin features are disabled there. Neither compose nor k8s runs the worker, so orders would stay `ERP_PENDING`.
7. **Local login cannot work today.** Fixed for OTP on 2026-12-15: digests now use the provider token and `OTP_HMAC_SECRET` was removed. `.env` still has no `ADMIN_API_TOKEN`, so admin routes return 503.

## Steps
1. Add a validated `TRUST_PROXY` setting (hop count, default 0) and apply it in `app.ts`. Test that a spoofed `X-Forwarded-For` is ignored by default and that distinct clients are separated when it is set.
2. Invalidate only the reviewing customer's profiles. Keep full invalidation for product changes.
3. Claim outbox tasks atomically with a parameterized `UPDATE ... OUTPUT` using `UPDLOCK, READPAST, ROWLOCK`, so each worker takes a different task. Keep leases, the 8-attempt limit and the dead-letter state.
4. Wrap recipe saves in `retryTransaction`.
5. Clear the catalogue cache before responding to listing updates.
6. Pass the required variables in `compose.yaml`, and add a worker service (opt-in profile) and a k8s worker deployment.
7. Add the missing tests listed below.
8. Complete `.env.example`: every variable the code reads, grouped, marked required or optional, with no real secrets.
9. With approval, add a generated random value for `ADMIN_API_TOKEN` to the local `.env`, leaving existing values unchanged.
10. Update `docs/scalable-backend.md`.

## Database changes
None. Step 3 changes a query, not the schema.

## API changes
None to URLs, request bodies or response shapes.

## Acceptance criteria
- [ ] Clients behind a configured proxy have separate OTP limits
- [ ] A review by one customer leaves other customers' cached profiles intact
- [ ] Concurrent workers do not select the same task
- [ ] Every environment variable read by `src/` appears in `.env.example`
- [ ] No real secret appears in any tracked file
- [ ] Typecheck, lint, build and all tests pass

## How to verify
1. `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`
2. `npm run dev`, then open http://localhost:3000/health and http://localhost:3000/docs (adjust for `PORT`)
3. `npm run load:test` against local `/health`
4. Step 3 needs a disposable SQL Server to prove the locking. Mocked tests cannot prove it.

## Test plan
- Accounts: ownership scoping, paging and cursors
- Reviews: unpurchased items rejected, scope mismatch, targeted invalidation
- Orders over HTTP: Idempotency-Key validation, 202 for new and 200 for replay, other customers' orders return 404
- Order submission: simultaneous duplicate submits recover to one order
- Combo checkout: one price, with component allocations adding up exactly
- Admin: order status changes, incomplete ERP mapping, outbox retry, domain conflict
- Platform: config validation, response size limit, database errors mapped to 503, readiness
- Burst: many simultaneous requests give only 200 or 503, and capacity recovers afterwards
- Environment: `.env.example` covers every variable the code reads

## Risks and questions
- No backend can absorb unlimited simultaneous requests. The design scales by adding replicas up to SQL Server's limit and sheds the excess with 503. A target such as requests/second is needed to size it.
- `TRUST_PROXY` must match the real number of proxies. Setting it too high lets clients fake their IP.
- `.env` has an unused `PASSWORD` variable that differs from the password in `DATABASE_URL`. Is it needed?
- Expired OTPs, sessions and quotes are never deleted, so those tables grow without limit. A cleanup job needs a retention decision.
- README notes say TLS certificate validation blocked the database connection. Not rechecked here.
- `AGENTS.md` describes a JavaScript todo app, while this is a TypeScript/Prisma store. This plan follows the existing code's structure and response shapes.

## Progress log
- 2026-12-15 - Code read, baseline checks run, plan drafted. No source changes.

## Decision log
- 2026-12-15 - No Redis: it needs a new package and approval, and the problems above can be fixed without it.
