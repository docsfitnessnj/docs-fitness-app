import React, { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ScreenContainer } from '../components/ScreenContainer';
import { BackendErrorNotice } from '../components/BackendErrorNotice';
import { LockedDayCard } from '../components/LockedDayCard';
import { ChallengeVideoCover } from '../components/cows/ChallengeVideoCover';
import { TappableMovementText } from '../components/movement/TappableMovementText';
import { ScheduledReleaseCountdown } from '../components/ScheduledReleaseCountdown';
import { useAuth } from '../context/AuthContext';
import { useBadges } from '../context/BadgeContext';
import { ContentCowScoringType, KettlebellLevels } from '../context/ContentLibraryContext';
import {
  ChallengeScoreLevel,
  ChallengeTeam,
  CurrentChallenge,
  EditableChallengeFields,
  LeaderboardEntry,
  pastCowLeaderboard,
  scheduledCowBody,
  useChallenge,
  useChallengeLeaderboard,
  useCurrentChallenge,
  useMostRecentTeamPick,
} from '../context/ChallengeContext';
import { ScheduledWeek, useScheduledContent } from '../context/ScheduledContentContext';
import { useMembership } from '../context/MembershipContext';
import { useCanModerate, useDisplayName } from '../context/ProfileContext';
import { formatChallengePrimaryScore } from '../lib/challengeResultsLine';
import { formatEtTime, isChristmasClassicLive } from '../lib/challengeSchedule';
import { FIRST_COW_BODY, FIRST_COW_HEADING } from '../lib/launchWeek';
import { formatKettlebellKg } from '../lib/kettlebellDisplay';
import { openMovementVault } from '../lib/movementVaultModal';
import { fitTextWidth, getMeasureCtx } from '../lib/videoThumbnailShared';
import { colors, fonts } from '../theme';

// Free text ("2x24", "16/20 kg", pounds) — no format validation, just a
// sane ceiling so the leaderboard row never has to wrap onto a second line.
const KETTLEBELL_SIZE_MAX_LENGTH = 40;

type Entry = LeaderboardEntry;

const LEVEL_OPTIONS: ChallengeScoreLevel[] = ['Rx', 'Scaled', 'Modified'];

const TEAM_OPTIONS: ChallengeTeam[] = ['DAWN', 'YAWN', 'ONLINE'];

// Display labels only — the stored value (and this screen's own testIDs,
// built from it) stay exactly DAWN/YAWN/ONLINE, so existing scores keep
// their team and nothing downstream (the database, the admin's own export)
// ever sees anything but the plain stored word. DAWN/YAWN reuse this gym's
// own real class names (Dawn Patrol, Yawn Patrol — see schedule.ts) on
// purpose, matching the Christmas Classic's own Dawn vs Yawn framing; ONLINE
// has no separate display text at all, since it's a label, not a side.
const TEAM_DISPLAY_LABELS: Record<ChallengeTeam, string> = {
  DAWN: 'DAWN PATROL',
  YAWN: 'YAWN PATROL',
  ONLINE: 'ONLINE',
};

// "SATURDAY 12 PM ET" (formatEtTime's own output) -> "SCORES CLOSE
// SATURDAY · 12 PM ET" — reuses the one shared, real-data-derived
// formatter rather than hardcoding a weekday/time, inserting the
// mockup's own "·" separator after the weekday word.
function scoresCloseLine(closeAtMs: number): string {
  const formatted = formatEtTime(closeAtMs);
  const firstSpace = formatted.indexOf(' ');
  if (firstSpace === -1) return `SCORES CLOSE ${formatted}`;
  return `SCORES CLOSE ${formatted.slice(0, firstSpace)} · ${formatted.slice(firstSpace + 1)}`;
}

// "DUDES  Rx 32kg · Scaled 28kg · Modified 24kg" with only the weights
// bold -- the label and the line are nested inside the SAME Text tree
// (not a sibling in a row View) so the browser can genuinely word-wrap
// the whole thing at the text-flow level if it ever needs to, instead of
// the label and the line wrapping to separate lines as two whole flex
// items the moment they don't both fit on the first line -- which is what
// the reference's own single-line row relies on.
export function KettlebellLine({ label, levels }: { label: string; levels: KettlebellLevels }) {
  return (
    <Text style={styles.kettlebellLine}>
      <Text style={styles.kettlebellLevelLabel}>{label}  </Text>
      <Text>Rx </Text>
      <Text style={styles.kettlebellWeight}>{levels.rx}</Text>
      <Text> · Scaled </Text>
      <Text style={styles.kettlebellWeight}>{levels.scaled}</Text>
      <Text> · Modified </Text>
      <Text style={styles.kettlebellWeight}>{levels.modified}</Text>
    </Text>
  );
}

// One prescribed kettlebell line, always on a single line: it starts a touch
// smaller than the text around it and steps down only if it has to.
const PRESCRIBED_SIZE = 14;
function PrescribedLine({ text, spaced = false }: { text: string; spaced?: boolean }) {
  const [width, setWidth] = useState(0);
  const ctx = getMeasureCtx();
  const fontSize = width && ctx ? fitTextWidth(ctx, text, fonts.labelBold, PRESCRIBED_SIZE, 10, width, 0) : PRESCRIBED_SIZE;
  return (
    <Text
      style={[styles.prescribedLine, spaced && styles.kettlebellRow, { fontSize }]}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      testID="cow-prescribed-line"
    >
      {text}
    </Text>
  );
}

const levelsLine = (label: string, levels: KettlebellLevels) =>
  `${label}: ${levels.rx} RX / ${levels.scaled} Scaled / ${levels.modified} Modified`;

// COW THUMBNAIL ROUND, item 3: a scheduled-system COW's own prescribed
// kettlebells are stored as ONE flat free-text field (migration_030's own
// deliberately flatter shape -- see ChallengeContext's own comment), which
// Doc often types as a single sentence joining both halves with a period,
// e.g. "Dudes: 24kg Rx / 20kg Scaled / 16kg Modified. Girls: 16kg Rx / 14kg
// Scaled / 12kg Modified" -- rendering that as one paragraph is the real
// bug this splits. Only ever splits when BOTH a "Dudes" label and a
// "Girls"/"Females" label are genuinely present, in that order -- any other
// text (no labels at all, a label typo, girls-before-dudes) renders
// completely unchanged, exactly as Doc entered it, per the brief's own
// explicit "if the text has no Dudes/Girls labels, show it as is" rule.
// The one piece of punctuation this ever removes is the trailing period
// (plus any whitespace before the next label) that was only ever joining
// the two halves into one sentence -- every other character on both sides,
// including any OTHER punctuation, stays exactly as typed.
export function splitKettlebellsText(text: string): string[] {
  const trimmed = text.trim();
  const dudesMatch = /\bdudes\b/i.exec(trimmed);
  const otherMatch = /\b(girls|gals|females)\b/i.exec(trimmed);
  if (!dudesMatch || !otherMatch || otherMatch.index <= dudesMatch.index) {
    return [trimmed];
  }
  const firstPart = trimmed.slice(0, otherMatch.index).replace(/\.\s*$/, '').trimEnd();
  const secondPart = trimmed.slice(otherMatch.index).trim();
  if (!firstPart || !secondPart) return [trimmed];
  return [firstPart, secondPart];
}

// THE WORK's own first line bold, every following line (if any) regular —
// a plain structural rule, not markup embedded in the stored copy.
export function FirstLineBoldText({ text, style, boldStyle }: { text: string; style: object; boldStyle: object }) {
  const lines = text.split('\n');
  return (
    <Text style={style}>
      <Text style={boldStyle}>{lines[0]}</Text>
      {lines.length > 1 ? `\n${lines.slice(1).join('\n')}` : ''}
    </Text>
  );
}

// The finish note's own key phrase (its first sentence) bold, the rest
// regular — same structural rule as FirstLineBoldText, just split on the
// first sentence boundary instead of the first line break.
export function FirstSentenceBoldText({ text, style, boldStyle }: { text: string; style: object; boldStyle: object }) {
  const boundary = text.indexOf('. ');
  if (boundary === -1) {
    return (
      <Text style={style}>
        <Text style={boldStyle}>{text}</Text>
      </Text>
    );
  }
  const firstSentence = text.slice(0, boundary + 1);
  const rest = text.slice(boundary + 1);
  return (
    <Text style={style}>
      <Text style={boldStyle}>{firstSentence}</Text>
      {rest}
    </Text>
  );
}

function ChallengeHero({ current, past = false }: { current: CurrentChallenge; past?: boolean }) {
  // A Challenge authored with the new structured body (any one of these
  // set) gets the full DOC'S PRESCRIBED KETTLEBELLS / THE WORK / THE CATCH
  // / finish note treatment; an older or simpler Challenge (none of this
  // set) falls back to the plain format description + movements list this
  // screen always had, never a half-rendered new section with nothing in
  // it.
  const hasRichBody = !!(
    current.theWork ||
    current.catchIntro ||
    current.kettlebellsDudes ||
    current.kettlebellsFemales ||
    // Round 46: a scheduled-system COW's own flatter shape (see
    // ChallengeContext's own comment on CurrentChallenge.kettlebells/
    // catchText) also counts as "has a real structured body."
    current.kettlebells ||
    current.catchText
  );

  return (
    <View style={styles.hero} testID="cow-hero">
      <Text style={styles.ghostWatermark} testID="cow-ghost-watermark">COW</Text>
      <View style={styles.badge} testID="cow-badge">
        <Ionicons name="flame" size={14} color={colors.text} />
        <Text style={styles.badgeText}>COW = CHALLENGE OF THE WEEK</Text>
      </View>
      <Text style={styles.heroTitle}>{current.title}</Text>
      {/* Round 40: the approved reference-cow-screen.png orders the format
          line and the "SCORES CLOSE ..." line directly under the title,
          with the video cover BELOW both -- Round 39 shipped the cover
          directly under the title instead, from written prose alone. */}
      {!!current.format && <Text style={styles.heroFormat}>{current.format.toUpperCase()}</Text>}
      {!past && <Text style={styles.scoresCloseLine}>{scoresCloseLine(current.closeAt)}</Text>}
      <ChallengeVideoCover videoUrl={current.videoUrl} title={current.title} />

      {hasRichBody ? (
        <>
          {/* FIX ROUND, item 7: the prescribed kettlebells box moves to sit
              directly below WORKOUT (it used to render above it) -- same
              box/row/line styling as before, just reordered. */}
          {!!current.theWork && (
            <View style={styles.bodySection}>
              <Text style={styles.sectionHeading}>WORKOUT</Text>
              <FirstLineBoldText
                text={current.theWork}
                style={styles.bodyText}
                boldStyle={styles.bodyTextBold}
              />
            </View>
          )}

          {(current.kettlebellsDudes || current.kettlebellsFemales) && (
            <View style={styles.kettlebellBox} testID="cow-kettlebells-box">
              <Text style={styles.sectionHeading}>DOC'S PRESCRIBED KETTLEBELLS</Text>
              {current.kettlebellsDudes && <PrescribedLine text={levelsLine('DUDES', current.kettlebellsDudes)} spaced />}
              {current.kettlebellsFemales && (
                <PrescribedLine text={levelsLine('FEMALES', current.kettlebellsFemales)} spaced />
              )}
            </View>
          )}

          {/* Round 46: a scheduled-system COW's own flat kettlebells text --
              one plain-text box, since there's no dudes/females split
              stored separately for this shape. COW THUMBNAIL ROUND, item 3:
              splitKettlebellsText() above now breaks a "Dudes: ... . Girls:
              ..."-shaped string onto two lines (DocCards gave the WOD
              screens a matching prescribed-kettlebells box to check too --
              confirmed directly neither DayPanel.tsx nor DocsWodsScreen.tsx
              has one at all, so there's nothing there to apply this to). */}
          {!!current.kettlebells && (
            <View style={styles.kettlebellBox} testID="cow-kettlebells-box">
              <Text style={styles.sectionHeading}>DOC'S PRESCRIBED KETTLEBELLS</Text>
              {splitKettlebellsText(current.kettlebells).map((line, i, lines) =>
                lines.length > 1 ? (
                  <PrescribedLine key={i} text={line} spaced={i > 0} />
                ) : (
                  <Text key={i} style={styles.bodyText}>
                    {line}
                  </Text>
                )
              )}
            </View>
          )}

          {!!current.catchIntro && (
            <View style={styles.bodySection}>
              <Text style={styles.sectionHeading}>HOW TO SCORE</Text>
              <Text style={styles.bodyText}>{current.catchIntro}</Text>
              {current.catchPenalties && current.catchPenalties.length > 0 && (
                <View style={styles.catchBox} testID="cow-catch-box">
                  {current.catchPenalties.map((line, i) => (
                    <TappableMovementText
                      key={i}
                      style={styles.catchLine}
                      linkStyle={styles.catchLineLink}
                      text={line}
                      onOpenMovement={(movementId) => openMovementVault(movementId, 'CHALLENGE')}
                    />
                  ))}
                </View>
              )}
              {!!current.catchFollowUp && <Text style={styles.followUpLine}>{current.catchFollowUp}</Text>}
            </View>
          )}

          {/* Round 46: a scheduled-system COW's own flat "The Catch" text
              -- one plain paragraph in the same box treatment, since there's
              no intro/penalty-list/follow-up split for this shape. */}
          {!!current.catchText && (
            <View style={styles.bodySection}>
              <Text style={styles.sectionHeading}>HOW TO SCORE</Text>
              <View style={styles.catchBox} testID="cow-catch-box">
                <TappableMovementText
                  style={styles.catchLine}
                  linkStyle={styles.catchLineLink}
                  text={current.catchText}
                  onOpenMovement={(movementId) => openMovementVault(movementId, 'CHALLENGE')}
                />
              </View>
            </View>
          )}

          {!!current.finishNote && (
            <View style={styles.finishNoteBox} testID="cow-finish-note">
              <FirstSentenceBoldText
                text={current.finishNote}
                style={styles.finishNoteText}
                boldStyle={styles.finishNoteTextBold}
              />
            </View>
          )}
        </>
      ) : (
        <>
          {!!current.formatDescription && (
            <TappableMovementText
              style={styles.heroSubtext}
              linkStyle={styles.heroSubtextLink}
              text={current.formatDescription}
              onOpenMovement={(movementId) => openMovementVault(movementId, 'CHALLENGE')}
            />
          )}
          {current.movements.length > 0 && (
            <View style={styles.heroMovements}>
              {current.movements.map((move, i) => (
                <View key={i} style={styles.heroMoveRow}>
                  <View style={styles.heroMoveDot} />
                  <TappableMovementText
                    style={styles.heroMoveText}
                    linkStyle={styles.heroSubtextLink}
                    text={move}
                    onOpenMovement={(movementId) => openMovementVault(movementId, 'CHALLENGE')}
                  />
                </View>
              ))}
            </View>
          )}
        </>
      )}

      {/* Round 40: the approved reference-cow-screen.png shows no bottom
          CLOSES footer at all for an open, rich-body COW -- the top
          "SCORES CLOSE ..." line already carries that info, and repeating
          it here would be redundant. There's no closed-state reference to
          confirm against, so the footer stays for the one case it's the
          ONLY place that info appears: CLOSED (no open-state equivalent
          exists) and the plain/fallback body (which has no top line at
          all here, since scoresCloseLine is about the live countdown, not
          the closed state). */}
      {!past && (current.isClosed || !hasRichBody) && (
        <>
          <View style={styles.heroDivider} />
          {current.isClosed ? (
            <>
              <Text style={styles.daysLeftLabel}>CLOSED</Text>
              <Text style={styles.closedTiming} testID="challenge-closed-timing">
                NEW CHALLENGE DROPS {formatEtTime(current.nextRevealAt)}
              </Text>
            </>
          ) : (
            <>
              <Text style={styles.daysLeftLabel}>CLOSES</Text>
              <Text style={styles.closedTiming} testID="challenge-open-timing">
                {formatEtTime(current.closeAt)}
              </Text>
            </>
          )}
        </>
      )}
    </View>
  );
}

function LevelPicker({ value, onChange }: { value: ChallengeScoreLevel | null; onChange: (v: ChallengeScoreLevel | null) => void }) {
  return (
    <>
      <Text nativeID="cowkiller-level-label" style={styles.label}>LEVEL (OPTIONAL)</Text>
      <View style={styles.levelRow}>
        {LEVEL_OPTIONS.map((level) => {
          const active = value === level;
          return (
            <Pressable
              key={level}
              style={[styles.levelPill, active && styles.levelPillActive]}
              onPress={() => onChange(active ? null : level)}
              testID={`cowkiller-level-${level.toLowerCase()}`}
            >
              <Text style={[styles.levelPillText, active && styles.levelPillTextActive]}>{level.toUpperCase()}</Text>
            </Pressable>
          );
        })}
      </View>
    </>
  );
}

// Round 62: the Dawn vs Yawn Christmas Classic team pick, directly modeled
// on LevelPicker above — same optional, deselectable pill pair, now DAWN
// PATROL / YAWN PATROL / ONLINE (display only — see TEAM_DISPLAY_LABELS)
// instead of Rx/Scaled/Modified.
function TeamPicker({ value, onChange }: { value: ChallengeTeam | null; onChange: (v: ChallengeTeam | null) => void }) {
  return (
    <>
      <Text nativeID="cowkiller-team-label" style={styles.label}>PICK YOUR TEAM</Text>
      <View style={styles.levelRow}>
        {TEAM_OPTIONS.map((team) => {
          const active = value === team;
          return (
            <Pressable
              key={team}
              style={[styles.levelPill, active && styles.levelPillActive]}
              onPress={() => onChange(active ? null : team)}
              testID={`cowkiller-team-${team.toLowerCase()}`}
            >
              <Text style={[styles.levelPillText, styles.teamPillText, active && styles.levelPillTextActive]}>
                {TEAM_DISPLAY_LABELS[team]}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </>
  );
}

// EDIT EVERYTHING ROUND, item 2 -- the COW score form stored "nothing was
// typed here" placeholder (DocsCowsScreen's own "·" convention, matching
// the leaderboard's own meta-line join separator). Seeding that literal
// character back into an editable TextInput would show a lone middle dot
// where blank used to be -- converts it back to a genuinely empty string
// for display, the exact inverse of what `submit` below does on the way
// out.
function deplaceholder(value: string | undefined): string {
  return value === '·' || value === undefined ? '' : value;
}

function EntryForm({
  scoringType,
  onSubmit,
  initial,
  submitLabel = 'POST SCORE',
  onCancel,
}: {
  scoringType: ContentCowScoringType | null;
  // May return a real Promise (the new-post path's addEntry does) or
  // plain undefined (the edit path's own inline wrapper, below) -- submit()
  // treats either the same way via Promise.resolve().
  onSubmit: (entry: EditableChallengeFields) => void | Promise<void>;
  // Present only when editing an EXISTING score -- seeds every field from
  // it instead of starting blank, and skips the "most recent team pick"
  // prefill guess (an edit shows the entry's OWN real team, never a
  // different guess).
  initial?: EditableChallengeFields;
  submitLabel?: string;
  // Shown as a CANCEL control alongside the submit button whenever
  // provided -- the score form's own "way out" (EDIT EVERYTHING ROUND,
  // item 5) for both the brand-new post flow and the brand-new edit flow.
  onCancel?: () => void;
}) {
  const { recordCowKillerScore } = useBadges();
  const isEditing = !!initial;
  const [time, setTime] = useState(deplaceholder(initial?.time));
  const [rounds, setRounds] = useState(deplaceholder(initial?.rounds));
  const [reps, setReps] = useState(deplaceholder(initial?.reps));
  const [kettlebell, setKettlebell] = useState(deplaceholder(initial?.kettlebell));
  const [level, setLevel] = useState<ChallengeScoreLevel | null>(initial?.level ?? null);

  // Round 62 — the Dawn vs Yawn Christmas Classic. The picker only ever
  // renders while the Classic's own window is live (re-checked live, every
  // render — this form never caches "was it live a moment ago"). A brand
  // new score prefills once from this member's own most recent prior
  // entry (any challenge) that carries a team, so a member picks their
  // team once, not three times — they can still change or deselect it on
  // any entry. Editing an EXISTING score instead shows that entry's own
  // real team (never a different guess) -- the hook is still called
  // either way (hooks can't be called conditionally), its result is just
  // ignored while editing. Deliberately never reset on a successful ADD
  // submit, unlike every other field above: the team choice is sticky for
  // the whole Classic, not a fresh pick per score.
  const classicLive = isChristmasClassicLive();
  const mostRecentTeam = useMostRecentTeamPick();
  const [team, setTeam] = useState<ChallengeTeam | null>(isEditing ? initial?.team ?? null : mostRecentTeam ?? null);

  // null (the built-in fallback challenge) shows both TIME and ROUNDS, same
  // as this screen always has — a real Content Library Challenge narrows
  // to just the field(s) its own scoring type calls for.
  const showTime = scoringType === null || scoringType === 'time';
  const showRounds = scoringType === null || scoringType === 'rounds' || scoringType === 'rounds_reps' || scoringType === 'emom';
  // Round 44 — an endless EMOM scores on completed minutes (stored in the
  // same `rounds` field, relabeled below) PLUS the reps reached in the
  // minute the member broke — the identical "+REPS" field AMRAP already
  // has, just also offered for 'emom'.
  const showReps = scoringType === 'rounds_reps' || scoringType === 'emom';
  const isEmom = scoringType === 'emom';
  const roundsLabel = isEmom ? 'MINUTES' : 'ROUNDS';
  const repsLabel = isEmom ? 'REPS' : '+ REPS';

  const canSubmit = showRounds && !showTime ? rounds.trim().length > 0 : time.trim().length > 0;

  // SABOTEUR ROUND: a genuine fast double tap on POST SCORE (confirmed
  // directly, two near simultaneous presses with nothing in between)
  // fired addEntry's own real insert twice before either request's
  // response could land and clear the typed fields -- canSubmit alone
  // never catches this, since it only ever reads whatever is CURRENTLY
  // typed, and both presses still see the same not yet cleared text. A
  // plain ref, checked and set on the very first line below, is not
  // subject to React's own render/state batching timing the way a
  // useState guard would be -- it takes effect the instant this line
  // runs, so the second press's own call to this same function sees it
  // already true and returns immediately, before onSubmit is ever called
  // a second time. Released once onSubmit's own return value settles
  // (Promise.resolve() handles a plain void return too, for the edit
  // path's own inline wrapper below, which has no real duplication risk
  // of its own -- it's an UPDATE by id, not an INSERT -- but shares this
  // same guard for free since it shares this same submit function).
  const submittingRef = useRef(false);

  const submit = () => {
    if (!canSubmit || submittingRef.current) return;
    submittingRef.current = true;
    Promise.resolve(
      onSubmit({
        kettlebell: kettlebell.trim() || '·',
        rounds: rounds.trim() || '·',
        reps: showReps ? reps.trim() || '·' : undefined,
        time: showTime ? time.trim() || '·' : '·',
        level: level ?? undefined,
        team: classicLive ? team ?? undefined : undefined,
      })
    ).finally(() => {
      submittingRef.current = false;
    });
    if (!isEditing) {
      recordCowKillerScore();
      setTime('');
      setRounds('');
      setReps('');
      setKettlebell('');
      setLevel(null);
      // `team` is deliberately not reset here — see the comment above its
      // own state declaration.
    }
  };

  return (
    <View testID={isEditing ? 'cow-edit-form' : 'cow-entry-form'}>
      <View style={styles.formRow}>
        {showTime && (
          <View style={styles.formField}>
            <Text nativeID="cowkiller-time-label" style={styles.label}>TIME</Text>
            <TextInput
              style={styles.input}
              value={time}
              onChangeText={setTime}
              placeholder="e.g. 9:42"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              nativeID="cowkiller-time-input"
              aria-label="Time"
            />
          </View>
        )}
        {showRounds && (
          <View style={styles.formField}>
            <Text nativeID="cowkiller-rounds-label" style={styles.label}>{roundsLabel}</Text>
            <TextInput
              style={styles.input}
              value={rounds}
              onChangeText={setRounds}
              placeholder={isEmom ? 'e.g. 14' : 'e.g. 12'}
              placeholderTextColor={colors.textMuted}
              keyboardType="numeric"
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              nativeID="cowkiller-rounds-input"
              aria-label={roundsLabel}
            />
          </View>
        )}
        {showReps && (
          <View style={styles.formField}>
            <Text nativeID="cowkiller-reps-label" style={styles.label}>{repsLabel}</Text>
            <TextInput
              style={styles.input}
              value={reps}
              onChangeText={setReps}
              placeholder="e.g. 8"
              placeholderTextColor={colors.textMuted}
              keyboardType="numeric"
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              nativeID="cowkiller-reps-input"
              aria-label={repsLabel}
            />
          </View>
        )}
      </View>

      <Text nativeID="cowkiller-kettlebell-label" style={styles.label}>KETTLEBELL SIZE</Text>
      <TextInput
        style={styles.input}
        value={kettlebell}
        onChangeText={setKettlebell}
        placeholder="e.g. 16 or 2x12"
        placeholderTextColor={colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        maxLength={KETTLEBELL_SIZE_MAX_LENGTH}
        nativeID="cowkiller-kettlebell-input"
        aria-label="Kettlebell size"
      />

      <LevelPicker value={level} onChange={setLevel} />

      {classicLive && <TeamPicker value={team} onChange={setTeam} />}

      {/* EDIT EVERYTHING ROUND, item 5 -- a clear CANCEL, always rendered
          alongside the submit button whenever this form can be backed out
          of: the brand new "tap into posting a score" flow (fixes the
          exact bug the brief names -- there used to be no way out of this
          form short of switching tabs) and the brand new "edit an existing
          score" flow (built with this from the very first line, since
          that's exactly the shape of thing a round like this one exists
          to catch before it ships). Clears whatever was typed -- EntryForm
          only ever mounts while its own parent has it expanded (see
          PostScoreCard/the edit row below), so collapsing back out
          unmounts this component entirely, discarding its local state by
          construction; nothing extra needs resetting here. */}
      <View style={styles.formActionRow}>
        {onCancel && (
          <Pressable style={styles.cancelButton} onPress={onCancel} testID={isEditing ? 'cow-cancel-edit' : 'cow-cancel-score'}>
            <Text style={styles.cancelButtonText}>CANCEL</Text>
          </Pressable>
        )}
        <Pressable
          style={[styles.submitButton, !canSubmit && styles.submitButtonDisabled]}
          disabled={!canSubmit}
          onPress={submit}
          testID={isEditing ? 'cow-save-edit' : 'cow-submit-score'}
        >
          <Text style={styles.submitButtonText}>{submitLabel}</Text>
        </Pressable>
      </View>
    </View>
  );
}

// Round 39, Part 5: a gold-bordered teaser card holding just the full
// width POST YOUR SCORE button and the owner's own reassurance line —
// tapping it reveals the real entry form (TIME/ROUNDS/KETTLEBELL/LEVEL)
// directly below, inside the same card. The entry form's own mechanism
// (what happens on submit) is completely unchanged — this only changes
// what's visible before a member decides to post.
function PostScoreCard({
  scoringType,
  onSubmit,
}: {
  scoringType: ContentCowScoringType | null;
  onSubmit: (entry: EditableChallengeFields) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <View style={styles.formCard}>
      {!expanded ? (
        <>
          <Pressable style={styles.postScoreButton} onPress={() => setExpanded(true)} testID="cow-post-score-button">
            <Text style={styles.postScoreButtonText}>POST YOUR SCORE</Text>
          </Pressable>
          <Text style={styles.postScoreHint}>
            Done? Drop your score and bell below. Posting is optional, but the board is a lot more fun with you on it.
          </Text>
        </>
      ) : (
        <EntryForm scoringType={scoringType} onSubmit={onSubmit} onCancel={() => setExpanded(false)} />
      )}
    </View>
  );
}

// Round 40: the reference leaderboard uses two-letter initials ("MK",
// "TF") in the avatar circle, never the shared app-wide Avatar component's
// single-letter fallback -- and the signed-in member's own row gets a
// distinct muted-gold circle instead of the normal green. Both are scoped
// to this one screen's leaderboard rather than changing the shared
// Avatar component everywhere else in the app uses it.
function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  if (words.length === 1) return words[0].charAt(0).toUpperCase();
  return (words[0].charAt(0) + words[1].charAt(0)).toUpperCase();
}

function LeaderboardAvatar({ name, isMine }: { name: string; isMine: boolean }) {
  return (
    <View style={[styles.avatar, isMine && styles.avatarMine]}>
      <Text style={[styles.avatarText, isMine && styles.avatarTextMine]}>{initials(name)}</Text>
    </View>
  );
}

// A Challenge's leaderboard shows exactly one of these two displays, driven
// by its own scoring type — never a per-row guess, so it can never mix
// time-scored and rounds-scored rows even by accident.
//
// EDIT EVERYTHING ROUND, item 2 -- `canEdit`/`canDelete` (own row, scores
// still open, OR admin, always) are this screen's own answer to "may this
// viewer touch this row at all"; the real, enforced gate lives server side
// in challenge_entries' own widened UPDATE/DELETE policies
// (migration_050.sql, cow_entry_is_still_open), these are only ever a
// convenience for which controls to even show. They're deliberately two
// separate booleans, not one shared `canManage` -- the server's own UPDATE
// policy additionally requires has_full_content_access(), while its DELETE
// policy never has, matching the ACCESS ROUND follow-up's own explicit
// decision to leave "a member can always delete their own score" untouched.
// Without this split, a member who posted a score while on a full-access
// plan and later downgraded to Dockside would still see a working pencil
// icon on their own old score, tap it, fill in a change, and have the save
// silently reverted by the server's own RLS -- confirmed, not assumed, by
// reading both policies directly. Tapping the pencil swaps this row's own
// content for an inline EntryForm, prefilled -- the exact same component
// the POST YOUR SCORE flow uses, just in edit mode (see EntryForm's own
// `initial` prop). Tapping the trash can deletes immediately, with the
// shared undo bar as the only safety net (item 4) -- never a confirm
// popup.
function LeaderboardRow({
  entry,
  isMine,
  canEdit,
  canDelete,
  scoringType,
  onUpdateEntry,
  onDeleteEntry,
}: {
  entry: Entry;
  isMine: boolean;
  canEdit: boolean;
  canDelete: boolean;
  scoringType: ContentCowScoringType | null;
  onUpdateEntry: (id: string, fields: EditableChallengeFields) => void;
  onDeleteEntry: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <View style={[styles.row, styles.rowEditing]} testID={`cow-leaderboard-editing-${entry.id}`}>
        <EntryForm
          scoringType={scoringType}
          initial={{
            kettlebell: entry.kettlebell,
            rounds: entry.rounds,
            reps: entry.reps,
            time: entry.time,
            level: entry.level,
            team: entry.team,
          }}
          submitLabel="SAVE"
          onCancel={() => setEditing(false)}
          onSubmit={(fields) => {
            onUpdateEntry(entry.id, fields);
            setEditing(false);
          }}
        />
      </View>
    );
  }

  const primaryScore = formatChallengePrimaryScore(entry, scoringType);
  // "DAWN PATROL · RX · 24kg" — team (Round 62, display label only — the
  // stored value stays the plain word) and level each omitted entirely
  // when not picked, never a blank/dangling "· 24kg". The join itself
  // generalizes cleanly to any number of optional leading tokens, so a
  // future third one would need no new logic here either. EDIT EVERYTHING
  // ROUND, item 1: formatKettlebellKg never appends KG a second time when
  // the member already typed their own unit ("24kg" stays "24kg", not
  // "24kgKG") — see kettlebellDisplay.ts.
  const metaParts = [entry.team ? TEAM_DISPLAY_LABELS[entry.team] : undefined, entry.level?.toUpperCase()].filter(Boolean) as string[];
  const metaLine = [...metaParts, formatKettlebellKg(entry.kettlebell)].join(' · ');
  return (
    <View style={[styles.row, isMine && styles.rowMine]} testID={isMine ? 'cow-leaderboard-own-row' : undefined}>
      <Text style={styles.rank}>{entry.rank}</Text>
      <LeaderboardAvatar name={entry.name} isMine={isMine} />
      <View style={styles.rowMain}>
        <View style={styles.rowNameLine}>
          <Text style={styles.name}>{entry.name}</Text>
          {entry.edited && (
            <Text style={styles.editedTag} testID={`cow-leaderboard-edited-${entry.id}`}>
              EDITED
            </Text>
          )}
        </View>
        <Text style={styles.rowMeta}>{metaLine}</Text>
      </View>
      <View style={styles.scoreBadge}>
        <Text style={styles.scoreBadgeText}>{primaryScore}</Text>
      </View>
      {(canEdit || canDelete) && (
        <View style={styles.rowActions}>
          {canEdit && (
            <Pressable onPress={() => setEditing(true)} hitSlop={8} testID={`cow-leaderboard-edit-${entry.id}`}>
              <Ionicons name="pencil" size={15} color={colors.textMuted} />
            </Pressable>
          )}
          {canDelete && (
            <Pressable onPress={() => onDeleteEntry(entry.id)} hitSlop={8} testID={`cow-leaderboard-delete-${entry.id}`}>
              <Ionicons name="trash-outline" size={15} color={colors.textMuted} />
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

function Leaderboard({
  entries,
  closed,
  myUserId,
  scoringType,
  isAdmin,
  // EDIT EVERYTHING ROUND, item 2 -- whether the SIGNED-IN VIEWER (not the
  // row's own author) currently has full content access. Both call sites
  // below hardcode this rather than threading cowsAccess generically: the
  // Dockside/locked call site only ever renders once this screen's own
  // early `!cowsAccess` return has already confirmed the viewer lacks it,
  // and the normal call site only ever renders once that same check has
  // confirmed they have it -- so each call site already knows the answer
  // for itself. Default true so every OTHER Leaderboard-rendering context
  // in this file (there is only this one) never has to think about it.
  viewerHasFullAccess = true,
  onUpdateEntry,
  onDeleteEntry,
}: {
  entries: Entry[];
  closed: boolean;
  myUserId?: string;
  scoringType?: ContentCowScoringType | null;
  isAdmin?: boolean;
  viewerHasFullAccess?: boolean;
  onUpdateEntry?: (id: string, fields: EditableChallengeFields) => void;
  onDeleteEntry?: (id: string) => void;
}) {
  const count = entries.length;
  return (
    <View>
      <View style={styles.leaderboardHeader}>
        <Text style={styles.subtitle}>{closed ? 'FINAL LEADERBOARD' : "THIS WEEK'S LEADERBOARD"}</Text>
        <Text style={styles.leaderboardCount}>
          {closed ? 'FINAL' : 'THIS WEEK'} · {count} SCORE{count === 1 ? '' : 'S'}
        </Text>
      </View>
      <View style={styles.list}>
        {entries.length === 0 ? (
          <Text style={styles.emptyText}>{closed ? 'No scores posted this week.' : 'No scores posted yet. Be the first.'}</Text>
        ) : (
          entries.map((entry) => {
            const isMine = !!myUserId && entry.userId === myUserId;
            // EDIT EVERYTHING ROUND, item 2 — a member may touch only their
            // own row, and only while scores are still open; Doc may touch
            // any row, anytime. canDelete additionally requires neither
            // onUpdateEntry nor onDeleteEntry be missing (both are always
            // passed together in this file, but this keeps the two props
            // genuinely optional for any future caller that doesn't want
            // management controls at all). canEdit further requires
            // viewerHasFullAccess -- the server's own UPDATE policy does
            // too, so a Dockside viewer looking at their own pre-downgrade
            // score never sees a pencil that would just silently fail on
            // save (see LeaderboardRow's own comment for the full case).
            const hasHandlers = !!onUpdateEntry && !!onDeleteEntry;
            const canDelete = hasHandlers && (isAdmin || (isMine && !closed));
            const canEdit = hasHandlers && (isAdmin || (isMine && !closed && viewerHasFullAccess));
            return (
              <LeaderboardRow
                key={entry.id}
                entry={entry}
                isMine={isMine}
                canEdit={canEdit}
                canDelete={canDelete}
                scoringType={scoringType ?? null}
                onUpdateEntry={onUpdateEntry ?? (() => {})}
                onDeleteEntry={onDeleteEntry ?? (() => {})}
              />
            );
          })
        )}
      </View>
    </View>
  );
}

// The quiet closed-week line replacing POST YOUR SCORE once scores lock —
// same treatment style as every other "nothing here yet" quiet line in the
// app (see e.g. Steady State Saturday's "Coming this week."), not a
// disabled-looking form.
function ClosedNotice() {
  return (
    <View style={styles.closedNoticeCard} testID="cow-score-closed">
      <Text style={styles.closedNoticeText}>THIS WEEK'S COW IS CLOSED</Text>
    </View>
  );
}

// No real Challenge published for the current (OPEN) cycle yet — never
// invented placeholder content, just a quiet line, same as the rest of the
// app's "nothing here yet" states. Only valid while the cycle is still
// open — see the isClosed check where this is used below.
function NoChallengeNotice() {
  return (
    <View style={styles.noChallengeCard} testID="cow-coming-this-week">
      <Text style={styles.noChallengeText}>Coming this week.</Text>
    </View>
  );
}

function FirstCowCard() {
  return (
    <View style={[styles.closedNoticeCard, styles.firstCowCard]} testID="first-cow-card">
      <Text style={styles.firstCowHeading}>{FIRST_COW_HEADING}</Text>
      <Text style={styles.firstCowBody}>{FIRST_COW_BODY}</Text>
    </View>
  );
}

// The rare case where the cycle that just closed never had a real Challenge
// published for it at all — still the celebration window (Saturday noon to
// Sunday 6pm), so this must read as CLOSED, never as "Coming this week"
// (that line is reserved for an OPEN cycle awaiting content — showing it
// here would misreport the week as still running with nothing planned).
// No title/movements exist to show, so this skips the full green hero card
// and just states the timing, same quiet-card treatment as every other
// "nothing here yet" state.
function ClosedNoChallengeNotice({ current }: { current: CurrentChallenge }) {
  return (
    <View style={styles.closedNoticeCard} testID="cow-closed-no-challenge">
      <Text style={styles.closedNoticeText}>THIS WEEK'S COW IS CLOSED</Text>
      <Text style={styles.closedNoChallengeTiming}>NEW CHALLENGE DROPS {formatEtTime(current.nextRevealAt)}</Text>
    </View>
  );
}

// CHECKPOINT 6 TUNE UP 2, item 3: exported so a WOD/COW detail reached from
// elsewhere (Your Workouts' own THIS WEEK list) can render the
// exact same COW content -- kettlebells, how to score, score entry, the
// leaderboard, and the real cowsAccess lock -- that DocsCowsScreen's own
// bottom-tab home screen already shows below, with nothing duplicated. This
// component already reads everything it needs from context on its own
// (no props), so reusing it elsewhere is just rendering it a second place.
export function DocsCowsContent() {
  const { addEntry: addChallengeEntry, updateEntry, deleteEntry, error } = useChallenge();
  const current = useCurrentChallenge();
  const { loading: scheduleLoading } = useScheduledContent();
  const entries = useChallengeLeaderboard();
  const { user } = useAuth();
  const { cowsAccess } = useMembership();
  const isAdmin = useCanModerate();

  // Round 36: the completion share card no longer opens from a COW entry
  // at all, by owner decision -- the card is reserved exclusively for a
  // real MARK COMPLETE button press (a Doc's WOD or a deck card), and the
  // COW has no such button. See AGENTS.md's "Round 36" section.
  const addEntry = (entry: EditableChallengeFields) => {
    addChallengeEntry({
      challengeTitle: current.title,
      kettlebell: entry.kettlebell,
      rounds: entry.rounds,
      reps: entry.reps,
      time: entry.time,
      level: entry.level,
      team: entry.team,
    });
  };

  // Launch week, for every member: no COW and no leaderboard yet.
  if (current.beforeFirstCow) return <FirstCowCard />;

  // ACCESS ROUND, change 3: Dockside can now OPEN the COW room at all
  // (MembershipGate, which used to replace the whole tab with the generic
  // JOIN THE BOATHOUSE lock, is gone) -- but everywhere the real hero/
  // workout/score form would render, it instead sees the exact same
  // JOIN THE CREW locked card every other locked day already uses, with
  // the Wednesday copy (final and authoritative, word for word) -- never
  // the real Challenge's own name or content, regardless of whether a real
  // Challenge is published, closed, or missing entirely. The leaderboard
  // underneath is untouched: every signed-in member, Dockside included,
  // sees the exact same full leaderboard THE CREW sees (challenge_entries'
  // own RLS already allows this -- see this round's own access audit).
  if (!cowsAccess) {
    return (
      <View>
        <ScheduledReleaseCountdown />
        <LockedDayCard
          line="WEDNESDAY · DOC'S COW"
          body="One challenge. One leaderboard. Every week."
          testIDPrefix="cow-room-locked"
        />
        <View style={styles.lockedCardSpacer} />
        <Leaderboard
          entries={entries}
          closed={current.isClosed}
          myUserId={user?.id}
          scoringType={current.scoringType}
          isAdmin={isAdmin}
          viewerHasFullAccess={false}
          onUpdateEntry={updateEntry}
          onDeleteEntry={deleteEntry}
        />
      </View>
    );
  }

  // "Coming this week" only ever describes an OPEN cycle with nothing
  // published yet — once the cycle is closed (the Saturday-noon-to-Sunday-
  // 6pm celebration window), the tab must always read as CLOSED, even in
  // the rare case no real Challenge was ever published for the week that
  // just closed. Checking isClosed here is exactly what was missing before:
  // this used to return NoChallengeNotice purely off `!current.sourceId`,
  // with no regard for whether the cycle was open or closed, so a closed
  // cycle with an empty sourceId (nothing published for it) rendered as if
  // the challenge were still upcoming instead of celebrating a finished one.
  if (!current.sourceId && !current.isClosed) {
    return scheduleLoading ? null : <NoChallengeNotice />;
  }

  return (
    <View>
      <ScheduledReleaseCountdown />
      {current.sourceId ? <ChallengeHero current={current} /> : <ClosedNoChallengeNotice current={current} />}
      {error ? (
        <BackendErrorNotice message={error} />
      ) : (
        <>
          {current.sourceId &&
            (current.isClosed ? <ClosedNotice /> : <PostScoreCard scoringType={current.scoringType} onSubmit={addEntry} />)}
          <Leaderboard
            entries={entries}
            closed={current.isClosed}
            myUserId={user?.id}
            scoringType={current.scoringType}
            isAdmin={isAdmin}
            viewerHasFullAccess
            onUpdateEntry={updateEntry}
            onDeleteEntry={deleteEntry}
          />
        </>
      )}
    </View>
  );
}

export default function DocsCowsScreen() {
  return (
    <ScreenContainer>
      <DocsCowsContent />
    </ScreenContainer>
  );
}

// A past week's COW, opened from PAST WEEKS on YOUR WORKOUTS: the challenge
// as it was and how the crew finished. Its scores closed that Saturday.
export function PastCowContent({ week }: { week: ScheduledWeek }) {
  const { entries, updateEntry, deleteEntry, error } = useChallenge();
  const { user } = useAuth();
  const isAdmin = useCanModerate();
  const { cowsAccess } = useMembership();
  if (!week.cow) return null;
  if (!cowsAccess) {
    return (
      <LockedDayCard
        line="WEDNESDAY · DOC'S COW"
        body="One challenge. One leaderboard. Every week."
        testIDPrefix="past-cow-locked"
      />
    );
  }
  return (
    <View testID="past-cow">
      <ChallengeHero past current={{ ...scheduledCowBody(week.cow), sourceId: week.cow.id, closeAt: 0, nextRevealAt: 0, isClosed: true }} />
      {error ? (
        <BackendErrorNotice message={error} />
      ) : (
        <Leaderboard
          entries={pastCowLeaderboard(entries, week)}
          closed
          myUserId={user?.id}
          scoringType={week.cow.scoringType}
          isAdmin={isAdmin}
          onUpdateEntry={updateEntry}
          onDeleteEntry={deleteEntry}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    // Round 40: the approved reference-cow-screen.png is a WHITE card with
    // dark text and gold used only as accents (border/badge/watermark) --
    // not the dark-green-filled card Round 39 shipped from written prose
    // alone.
    backgroundColor: colors.card,
    borderRadius: 14,
    padding: 20,
    marginBottom: 16,
    overflow: 'hidden',
    // Part 1, item 1: the hero's own gold identity border.
    borderWidth: 1.5,
    borderColor: colors.gold,
  },
  ghostWatermark: {
    position: 'absolute',
    top: -22,
    right: -8,
    // Round 40: translucent GOLD on the now-white card -- colors.gold at
    // ~14% opacity, not goldBright (which read too light/washed out
    // against a white background in the reference).
    color: 'rgba(229,184,11,0.14)',
    fontFamily: fonts.headline,
    fontSize: 96,
    letterSpacing: 2,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    // Part 1, item 2: filled gold pill.
    backgroundColor: colors.gold,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginBottom: 12,
    gap: 5,
  },
  badgeText: {
    // Near-black text on gold.
    color: colors.text,
    fontFamily: fonts.labelBold,
    fontSize: 11,
    letterSpacing: 1,
  },
  heroTitle: {
    // Round 40: dark text on the now-white card. fontSize corrected from
    // 40 to 34 -- at 40 with this screen's real card padding, a title the
    // length of "PULL YOURSELF TOGETHER" wraps to two lines; the reference
    // fits it on one, confirmed by direct ink-height measurement against
    // reference-cow-screen.png (~37px est. fontSize) and by the title
    // genuinely fitting on one line once rebuilt at this size.
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 34,
    letterSpacing: 0.5,
  },
  heroFormat: {
    // Round 40: the format line reads in the house's own deep green on a
    // white card, not gold-on-white (which read too close to the
    // watermark/border's own gold and lost contrast).
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
    marginTop: 4,
  },
  // Part 1, item 4: "Scores close Saturday · 12 PM ET" — condensed caps,
  // muted, directly under the format line.
  scoresCloseLine: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 0.8,
    marginTop: 4,
  },
  heroSubtext: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 15,
    marginTop: 8,
    lineHeight: 20,
  },
  heroSubtextLink: {
    color: colors.green,
    fontFamily: fonts.bodySemiBold,
    textDecorationLine: 'underline',
  },
  heroMovements: {
    marginTop: 12,
    gap: 6,
  },
  heroMoveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  heroMoveDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.textMuted,
  },
  heroMoveText: {
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
  },
  // Part 3, item 1: DOC'S PRESCRIBED KETTLEBELLS — a soft gray rounded box.
  kettlebellBox: {
    backgroundColor: '#F3F2EE',
    borderRadius: 10,
    padding: 14,
    marginTop: 16,
  },
  sectionHeading: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
    marginBottom: 8,
  },
  // Round 40: no longer a row of two sibling Text/View flex items -- see
  // KettlebellLine's own comment. A plain block spacer is all this needs
  // now that label+line are one Text tree.
  kettlebellRow: {
    marginTop: 4,
  },
  prescribedLine: {
    color: colors.text,
    fontFamily: fonts.labelBold,
    lineHeight: 20,
  },
  // Confirmed by direct pixel sampling against reference-cow-screen.png:
  // the DUDES/FEMALES label is colors.textMuted, not full black.
  kettlebellLevelLabel: {
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 0.6,
  },
  kettlebellLine: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 13,
  },
  kettlebellWeight: {
    fontFamily: fonts.bodyBold,
  },
  bodySection: {
    marginTop: 16,
  },
  bodyText: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
  },
  bodyTextBold: {
    fontFamily: fonts.bodyBold,
  },
  // Part 3, item 3: THE CATCH's own penalty list — a box with a 3px gold
  // left border on a faint cream background.
  catchBox: {
    backgroundColor: '#FDF8E7',
    borderLeftWidth: 3,
    borderLeftColor: colors.gold,
    borderRadius: 8,
    padding: 12,
    marginTop: 10,
  },
  catchLine: {
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 15,
    lineHeight: 22,
  },
  catchLineLink: {
    color: colors.green,
    fontFamily: fonts.bodySemiBold,
    textDecorationLine: 'underline',
  },
  // Round 40: the reference's own follow-up line reads in the same dark
  // body-text color as THE CATCH's intro sentence above the toll box, not
  // muted gray -- confirmed by direct pixel sampling (colors.text,
  // #12211C) against reference-cow-screen.png.
  followUpLine: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
    marginTop: 10,
  },
  // Part 3, item 5: the finish note — a soft green box.
  finishNoteBox: {
    backgroundColor: '#EAF3F0',
    borderRadius: 10,
    padding: 14,
    marginTop: 16,
  },
  // Round 40: confirmed by direct pixel sampling against
  // reference-cow-screen.png -- only the bold first sentence is
  // colors.greenDeep; the rest of the note is the plain house text color,
  // not green throughout.
  finishNoteText: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
  },
  finishNoteTextBold: {
    color: colors.greenDeep,
    fontFamily: fonts.bodyBold,
  },
  heroDivider: {
    height: 1,
    backgroundColor: colors.hairline,
    marginVertical: 16,
  },
  daysLeftLabel: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  // Round 40: no closed-state reference image exists to confirm this
  // against -- colors.green (matching heroFormat's own corrected color) is
  // this round's own best-faith guess for a white card, kept as goldBright
  // under the old dark-card scheme would now read as nearly invisible.
  closedTiming: {
    color: colors.green,
    fontFamily: fonts.headline,
    fontSize: 22,
    letterSpacing: 0.5,
    marginTop: 2,
  },
  // ACCESS ROUND: breathing room between the locked card and the full
  // leaderboard it sits above for Dockside -- LockedDayCard itself carries
  // no bottom margin of its own (every other caller sits directly above
  // the next day's own content, not a second card needing a visible gap).
  lockedCardSpacer: {
    height: 16,
  },
  // Part 5: the score card gets a 1.5px gold border (replacing the
  // hairline border every other card in this app uses).
  formCard: {
    backgroundColor: colors.card,
    borderWidth: 1.5,
    borderColor: colors.gold,
    borderRadius: 14,
    padding: 20,
    marginBottom: 20,
  },
  postScoreButton: {
    backgroundColor: colors.gold,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  postScoreButtonText: {
    color: colors.text,
    fontFamily: fonts.labelBold,
    fontSize: 15,
    letterSpacing: 1,
  },
  postScoreHint: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    marginTop: 10,
  },
  closedNoticeCard: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    paddingVertical: 24,
    marginBottom: 20,
    alignItems: 'center',
  },
  closedNoticeText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  closedNoChallengeTiming: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.5,
    marginTop: 6,
  },
  firstCowCard: {
    borderColor: colors.gold,
    borderWidth: 1.5,
    paddingHorizontal: 20,
  },
  firstCowHeading: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 30,
    lineHeight: 34,
    letterSpacing: 0.5,
    textAlign: 'center',
    marginBottom: 10,
  },
  firstCowBody: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
  },
  noChallengeCard: {
    alignItems: 'center',
    paddingVertical: 60,
  },
  noChallengeText: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 15,
  },
  formRow: {
    flexDirection: 'row',
    gap: 12,
  },
  formField: {
    flex: 1,
  },
  label: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 1,
    marginBottom: 6,
  },
  input: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 16,
    marginBottom: 14,
  },
  levelRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  levelPill: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 8,
    paddingVertical: 10,
    alignItems: 'center',
  },
  levelPillActive: {
    backgroundColor: colors.greenDeep,
    borderColor: colors.greenDeep,
  },
  levelPillText: {
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.8,
  },
  levelPillTextActive: {
    color: colors.goldBright,
  },
  // TeamPicker's own pills carry real text ("DAWN PATROL"/"YAWN PATROL"),
  // genuinely longer than LevelPicker's "Rx"/"Scaled"/"Modified" at the
  // same flex:1/no-horizontal-padding width — measured directly against
  // the real rendered app rather than guessed at, both the two-pill (Round
  // 62) and the new three-pill width comfortably fit this size with real
  // margin on both sides, so no further shrink was needed.
  teamPillText: {
    fontSize: 11,
    letterSpacing: 0.4,
    textAlign: 'center',
  },
  // EDIT EVERYTHING ROUND, item 5 -- the CANCEL/submit pair sits in one
  // row whenever a CANCEL is present (the post flow and the edit flow
  // both always pass onCancel) -- both cancelButton and submitButton
  // already carry their own flex: 1, so they split the row evenly with
  // no extra style needed to make that happen.
  formActionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  cancelButton: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
  },
  cancelButtonText: {
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 14,
    letterSpacing: 1,
  },
  submitButton: {
    flex: 1,
    backgroundColor: colors.gold,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
  },
  submitButtonDisabled: {
    opacity: 0.5,
  },
  submitButtonText: {
    color: colors.text,
    fontFamily: fonts.labelBold,
    fontSize: 14,
    letterSpacing: 1,
  },
  // Round 40: the reference's own leaderboard header is a two-ended row --
  // the open-cycle subtitle on the left (Round 74: "THIS WEEK'S
  // LEADERBOARD", "live" retired from member-facing copy), "THIS WEEK ·
  // N SCORES" on the right -- not a single stacked subtitle line.
  leaderboardHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  subtitle: {
    color: colors.green,
    fontFamily: fonts.labelSemiBold,
    fontSize: 14,
    letterSpacing: 1,
  },
  leaderboardCount: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 0.6,
  },
  // Round 40: the reference shows discrete, separately-carded rows with a
  // real gap between them -- not a single bordered list each row shares a
  // hairline with. `list` is now just a gap container; each row carries
  // its own card background/border/radius.
  list: {
    gap: 10,
  },
  emptyText: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 20,
    paddingHorizontal: 16,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 12,
  },
  // Part 5: the signed-in member's own row, highlighted with a gold
  // border -- the same per-row card, just with a thicker gold ring instead
  // of the plain hairline every other row uses.
  rowMine: {
    borderWidth: 1.5,
    borderColor: colors.gold,
  },
  // EDIT EVERYTHING ROUND, item 2 -- a row that's switched into its own
  // inline edit form drops the normal row's flex-row layout (the form needs
  // the full width to itself, stacked top to bottom) while keeping the same
  // card chrome (background/border/radius) every other row already has.
  rowEditing: {
    flexDirection: 'column',
    alignItems: 'stretch',
    paddingVertical: 14,
  },
  // The pencil/trash icon pair on a row this member (or admin) can manage --
  // sits at the row's own trailing edge, same gap as everything else in the
  // row.
  rowActions: {
    flexDirection: 'row',
    gap: 14,
  },
  rank: {
    width: 20,
    color: colors.textMuted,
    fontFamily: fonts.bodyBold,
    fontSize: 16,
  },
  // Round 40: two-letter initials circle, replacing the shared app-wide
  // Avatar component's single-letter photo/fallback for this one screen's
  // leaderboard only.
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // The signed-in member's own row gets a distinct muted-gold circle
  // instead of the normal green, echoing the row's own gold ring.
  avatarMine: {
    backgroundColor: colors.gold,
  },
  avatarText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 0.3,
  },
  // White text has poor contrast against the gold circle -- the near-black
  // house text color reads correctly there instead.
  avatarTextMine: {
    color: colors.text,
  },
  rowMain: {
    flex: 1,
  },
  // EDIT EVERYTHING ROUND, item 2 -- the name and its own "EDITED" tag
  // share one row, so the tag never pushes the kettlebell/level meta line
  // below it out of place.
  rowNameLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  name: {
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 16,
  },
  editedTag: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 10,
    letterSpacing: 0.8,
  },
  rowMeta: {
    color: colors.textMuted,
    fontFamily: fonts.label,
    fontSize: 12,
    marginTop: 1,
    letterSpacing: 0.5,
  },
  // Part 5: the score in "the scoreboard red badge."
  scoreBadge: {
    backgroundColor: colors.scoreboardRed,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  scoreBadgeText: {
    color: colors.white,
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
});
