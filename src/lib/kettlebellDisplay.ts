// Kettlebell size is free text ("2x24", "16/20", "24kg", plain pounds --
// never reliably just a number, see WorkoutLogContext's own comment on
// this). A few display sites append a unit suffix of their own when a
// member typed just a bare number, so the leaderboard/history line still
// reads as a weight -- doing that unconditionally used to double up on
// whatever the member had ALREADY typed its own unit for ("24kg" showed
// as "24kgKG"). This is the one shared check every such display now goes
// through first.
//
// EDIT EVERYTHING ROUND, item 1 -- the member's own exact unit list: kg,
// KG, Kg, k, kilo, lb, lbs, pood, any case, with or without a space before
// it. Deliberately no lookbehind/lookahead (not worth risking on an older
// browser for this): the bare "k" marker is matched by requiring a
// non-letter (or the start/end of the string) on both sides instead, which
// a plain alternation + character class already gives us for free.
const KETTLEBELL_UNIT_PATTERN = /kgs?|kilos?|lbs?|pood|(^|[^a-z])k($|[^a-z])/i;

// The one "no value was entered" placeholder this app's own COW score form
// already uses for every field a member leaves blank (see DocsCowsScreen's
// EntryForm.submit) -- never worth a unit suffix of its own.
const NO_VALUE_PLACEHOLDER = '·';

export function kettlebellHasUnit(raw: string): boolean {
  return KETTLEBELL_UNIT_PATTERN.test(raw);
}

// The COW leaderboard's own suffix style -- "24" -> "24KG" (no space,
// matching what it always rendered for a bare number); "24kg" -> "24kg",
// completely unchanged, since it already carries its own unit. Blank or
// the "no value entered" placeholder pass through untouched too -- "·KG"
// was its own small pre-existing display bug this same fix happens to
// close, since there's nothing to put a unit on there either.
export function formatKettlebellKg(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || trimmed === NO_VALUE_PLACEHOLDER) return trimmed;
  return kettlebellHasUnit(trimmed) ? trimmed : `${trimmed}KG`;
}

// My Workouts' own "KB" field label (a condensed "this was the kettlebell
// field" tag, not a weight unit on its own) -- "24" -> "24 KB", "24kg" ->
// "24kg" (no redundant " KB" once a real unit is already there).
export function formatKettlebellLabel(raw: string): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed || trimmed === NO_VALUE_PLACEHOLDER) return trimmed;
  return kettlebellHasUnit(trimmed) ? trimmed : `${trimmed} KB`;
}
