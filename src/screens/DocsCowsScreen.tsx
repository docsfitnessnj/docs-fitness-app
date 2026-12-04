import React, { useState } from 'react';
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
  LeaderboardEntry,
  useChallenge,
  useChallengeLeaderboard,
  useCurrentChallenge,
  useMostRecentTeamPick,
} from '../context/ChallengeContext';
import { useMembership } from '../context/MembershipContext';
import { useDisplayName } from '../context/ProfileContext';
import { formatEtTime, isChristmasClassicLive } from '../lib/challengeSchedule';
import { openMovementVault } from '../lib/movementVaultModal';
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
function KettlebellLine({ label, levels }: { label: string; levels: KettlebellLevels }) {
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
function splitKettlebellsText(text: string): string[] {
  const trimmed = text.trim();
  const dudesMatch = /\bdudes\b/i.exec(trimmed);
  const otherMatch = /\b(girls|females)\b/i.exec(trimmed);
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
function FirstLineBoldText({ text, style, boldStyle }: { text: string; style: object; boldStyle: object }) {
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
function FirstSentenceBoldText({ text, style, boldStyle }: { text: string; style: object; boldStyle: object }) {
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

function ChallengeHero({ current }: { current: CurrentChallenge }) {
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
      <Text style={styles.scoresCloseLine}>{scoresCloseLine(current.closeAt)}</Text>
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
              {current.kettlebellsDudes && (
                <View style={styles.kettlebellRow}>
                  <KettlebellLine label="DUDES" levels={current.kettlebellsDudes} />
                </View>
              )}
              {current.kettlebellsFemales && (
                <View style={styles.kettlebellRow}>
                  <KettlebellLine label="FEMALES" levels={current.kettlebellsFemales} />
                </View>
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
              {splitKettlebellsText(current.kettlebells).map((line, i) => (
                <Text key={i} style={[styles.bodyText, i > 0 && styles.kettlebellRow]}>
                  {line}
                </Text>
              ))}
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
      {(current.isClosed || !hasRichBody) && (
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

function EntryForm({
  scoringType,
  onSubmit,
}: {
  scoringType: ContentCowScoringType | null;
  onSubmit: (entry: Omit<Entry, 'rank' | 'tag' | 'userId'>) => void;
}) {
  const displayName = useDisplayName();
  const { recordCowKillerScore } = useBadges();
  const [time, setTime] = useState('');
  const [rounds, setRounds] = useState('');
  const [reps, setReps] = useState('');
  const [kettlebell, setKettlebell] = useState('');
  const [level, setLevel] = useState<ChallengeScoreLevel | null>(null);

  // Round 62 — the Dawn vs Yawn Christmas Classic. The picker only ever
  // renders while the Classic's own window is live (re-checked live, every
  // render — this form never caches "was it live a moment ago"). Prefilled
  // once, from this member's own most recent prior entry (any challenge)
  // that carries a team, so a member picks their team once, not three
  // times — they can still change or deselect it on any entry. Deliberately
  // never reset on submit, unlike every other field above: the team choice
  // is sticky for the whole Classic, not a fresh pick per score.
  const classicLive = isChristmasClassicLive();
  const mostRecentTeam = useMostRecentTeamPick();
  const [team, setTeam] = useState<ChallengeTeam | null>(mostRecentTeam ?? null);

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

  const submit = () => {
    if (!canSubmit) return;
    onSubmit({
      name: displayName,
      kettlebell: kettlebell.trim() || '·',
      rounds: rounds.trim() || '·',
      reps: showReps ? reps.trim() || '·' : undefined,
      time: showTime ? time.trim() || '·' : '·',
      level: level ?? undefined,
      team: classicLive ? team ?? undefined : undefined,
    });
    recordCowKillerScore();
    setTime('');
    setRounds('');
    setReps('');
    setKettlebell('');
    setLevel(null);
    // `team` is deliberately not reset here — see the comment above its
    // own state declaration.
  };

  return (
    <View testID="cow-entry-form">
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

      <Pressable style={[styles.submitButton, !canSubmit && styles.submitButtonDisabled]} disabled={!canSubmit} onPress={submit} testID="cow-submit-score">
        <Text style={styles.submitButtonText}>POST SCORE</Text>
      </Pressable>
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
  onSubmit: (entry: Omit<Entry, 'rank' | 'tag' | 'userId'>) => void;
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
        <EntryForm scoringType={scoringType} onSubmit={onSubmit} />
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
function LeaderboardRow({ entry, isTimeScoring, isMine }: { entry: Entry; isTimeScoring: boolean; isMine: boolean }) {
  const primaryScore = isTimeScoring ? entry.time : `${entry.rounds}${entry.reps ? ` +${entry.reps}` : ''}`;
  // "DAWN PATROL · RX · 24KG" — team (Round 62, display label only — the
  // stored value stays the plain word) and level each omitted entirely
  // when not picked, never a blank/dangling "· 24KG". The join itself
  // generalizes cleanly to any number of optional leading tokens, so a
  // future third one would need no new logic here either.
  const metaParts = [entry.team ? TEAM_DISPLAY_LABELS[entry.team] : undefined, entry.level?.toUpperCase()].filter(Boolean) as string[];
  const metaLine = [...metaParts, `${entry.kettlebell}KG`].join(' · ');
  return (
    <View style={[styles.row, isMine && styles.rowMine]} testID={isMine ? 'cow-leaderboard-own-row' : undefined}>
      <Text style={styles.rank}>{entry.rank}</Text>
      <LeaderboardAvatar name={entry.name} isMine={isMine} />
      <View style={styles.rowMain}>
        <Text style={styles.name}>{entry.name}</Text>
        <Text style={styles.rowMeta}>{metaLine}</Text>
      </View>
      <View style={styles.scoreBadge}>
        <Text style={styles.scoreBadgeText}>{primaryScore}</Text>
      </View>
    </View>
  );
}

function Leaderboard({ entries, isTimeScoring, closed, myUserId }: { entries: Entry[]; isTimeScoring: boolean; closed: boolean; myUserId?: string }) {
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
          entries.map((entry) => (
            <LeaderboardRow key={`${entry.rank}-${entry.name}`} entry={entry} isTimeScoring={isTimeScoring} isMine={!!myUserId && entry.userId === myUserId} />
          ))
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

function DocsCowsContent() {
  const { addEntry: addChallengeEntry, error } = useChallenge();
  const current = useCurrentChallenge();
  const entries = useChallengeLeaderboard();
  const { user } = useAuth();
  const { cowsAccess } = useMembership();

  // Round 36: the completion share card no longer opens from a COW entry
  // at all, by owner decision -- the card is reserved exclusively for a
  // real MARK COMPLETE button press (a Doc's WOD or a deck card), and the
  // COW has no such button. See AGENTS.md's "Round 36" section.
  const addEntry = (entry: Omit<Entry, 'rank' | 'tag' | 'userId'>) => {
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
          isTimeScoring={current.scoringType === 'time' || current.scoringType === null}
          closed={current.isClosed}
          myUserId={user?.id}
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
    return <NoChallengeNotice />;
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
            isTimeScoring={current.scoringType === 'time' || current.scoringType === null}
            closed={current.isClosed}
            myUserId={user?.id}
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
  submitButton: {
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
  name: {
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 16,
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
