# Plan: Rename ec_ tables to tbl_ec_

Issue: none yet
Owner (human): to be confirmed
Module: database (affects catalog, profiles)
Branch: to be confirmed
Status: Done

## Goal
All 27 ecommerce tables use the `tbl_ec_` prefix, for example `tbl_ec_whatsapp_otp_challenges`, with existing rows kept.

## Scope - files allowed to change
- `prisma/migrations/202612150003_rename_tables/migration.sql` (new)
- `prisma/schema.prisma` (the 27 `@@map` names)
- `src/modules/catalog/routes.ts`, `src/modules/profiles/service.ts` (raw SQL)
- `scripts/db-status.ts`, `tests/migration.test.ts`
- README and docs that name the tables

## Out of scope
- The two migrations already applied (never edited)
- Existing ERP tables
- `_prisma_migrations` (Prisma requires this name)
- Column, API and Prisma model names

## Current behavior
Checked on 2026-12-15 in `DEVOP_DB_SMT`: 27 `ec_` tables, no name collisions, no views, procedures or triggers using them, and the login has ALTER permission. Rows exist in 4 tables: flavours 4, storefronts 3, storefront domains 1, OTP challenges 5.

## Steps
1. Add a migration that renames each table with `sp_rename`, in one transaction.
2. In the same migration, rename the primary key, unique, foreign key, default and index names that Prisma derives from table names, so future migrations do not report false differences. Hand-written CHECK constraints and filtered indexes keep their names.
3. Update the schema mappings, raw SQL, status script, migration test and docs.
4. Regenerate the Prisma client, then run typecheck, lint, tests and build.
5. Stop the API, run `npm run db:deploy`, run `npm run db:status`, then restart the API.

## Database changes
- Migration: `202612150003_rename_tables`
- Affects only the 27 tables created by this project. No data is copied or deleted.
- Rollback: a new migration that renames them back, with the previous code.

## API changes
None.

## Acceptance criteria
- [x] 27 `tbl_ec_` tables and no `ec_` tables
- [x] Row counts unchanged
- [x] ERP table count unchanged
- [x] Prisma reports no pending migrations, and no unexpected differences from the schema
- [x] Typecheck, lint, tests and build pass

## Test plan
- Extend the migration test so the rename migration can touch only `ec_` objects
- Run the catalogue and brand-profile SQL once, read-only, against the renamed tables

## Risks and questions
- Old code fails after the rename and new code fails before it, so the API must be stopped during the change.
- No backup history was found for this database.

## Progress log
- 2026-12-15 - Impact checked read-only. Plan drafted. No changes made.
- 2026-12-15 - Approved and applied to `DEVOP_DB_SMT`. 27 tables renamed, row counts and 286 other tables unchanged, 70 tests passing.

## Decision log
- 2026-12-15 - Rename in place instead of dropping and recreating, to keep data and migration history.
