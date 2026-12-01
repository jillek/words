---
applyTo:
  - "src/db/**"
  - "src/server/**"
  - "drizzle/**"
---

# Cloudflare D1 & Drizzle ORM Rules

## Schema & SQLite Dialect
- Always use `drizzle-orm/sqlite-core` (`sqliteTable`, `text`, `integer`, `real`, `index`, `uniqueIndex`). Never import from `pg-core` or `mysql-core`.
- Store timestamps as integer Unix epoch milliseconds (`integer('created_at', { mode: 'timestamp_ms' })`) or ISO-8601 UTC strings.
- Store booleans as `integer('...', { mode: 'boolean' })`.
- Store pre-computed reference pitch contours in `audio_assets.pitch_contour_json` as `text` (JSON-serialized normalized semitone array) so client devices never decode reference MP3s at runtime.
- Define explicit `index()` on all foreign keys (`concept_id`, `lexeme_id`, `track_id`, `profile_id`) and filter columns (`lang_code`, `is_free_tier`) to minimize D1 `rows_read` billing.

## D1 Execution & Transaction Constraints
- Cloudflare D1 does **not** support interactive SQL transactions (`BEGIN` / `COMMIT` / `ROLLBACK`). Never call `db.transaction(...)` with interactive callbacks.
- For atomic multi-statement writes, always use `await db.batch([...])` with prepared Drizzle statements.
- D1 enforces a strict limit of **100 bound parameters per SQL statement**. When bulk-inserting or upserting seed data (e.g., HSK, EDB K1–K4, or BAK word lists), always chunk arrays so `rows * columns <= 90`.
- Always use parameterized Drizzle query builders (`eq`, `and`, `inArray`)—never interpolate raw user strings into `sql\`...\``.

## Migrations & Seeding
- Generate migrations via `drizzle-kit generate` into `drizzle/migrations`.
- Design all track/vocabulary seed scripts to be **idempotent** using `onConflictDoUpdate` keyed on deterministic slugs (`concept.slug`, `track.slug`) so re-importing CSV/Markdown updates never duplicates rows or breaks existing `user_progress` foreign keys.