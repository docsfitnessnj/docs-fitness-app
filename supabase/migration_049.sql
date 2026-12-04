-- Doc's Fitness — migration 049
-- ============================================================================
-- Small round: a third, label-only team option on a Weekly Challenge (COW)
-- score entry — ONLINE, alongside the existing DAWN/YAWN Christmas Classic
-- pick (migration_034).
--
-- `challenge_entries.team` only allowed 'DAWN'/'YAWN' — widening its check
-- constraint is the entire change. The app's own display labels (DAWN ->
-- "DAWN PATROL", YAWN -> "YAWN PATROL") are a client-side-only mapping;
-- the stored value here stays exactly the plain word, so every existing
-- scored entry keeps its own team untouched, and ONLINE stores and
-- displays as the same literal string, never a second mapped label.
--
-- ONLINE never counts toward any Dawn vs Yawn team scoring or totals — but
-- that math has never lived in the database (or anywhere in the app) at
-- all, confirmed directly by a full sweep rather than assumed: it's
-- computed by the owner entirely outside this schema, exactly as
-- migration_034's own comment already documented. There is no team-scoring
-- query or view here to exclude ONLINE from.
--
-- The constraint has to be dropped before the new value can be written
-- (adding a CHECK validates immediately, not NOT VALID) and before the
-- narrower constraint can be re-added — same drop-then-write-then-re-add
-- order migration_025/028's own check-constraint widenings already use.
-- Nothing else about the column (nullable, no default) changes, so no
-- existing row needs rewriting at all.
--
-- Idempotent and safe to re-run: the drop+add always lands on the exact
-- same final definition regardless of how many times it runs.
-- ============================================================================

alter table public.challenge_entries drop constraint if exists challenge_entries_team_check;

alter table public.challenge_entries
  add constraint challenge_entries_team_check
  check (team in ('DAWN', 'YAWN', 'ONLINE'));
