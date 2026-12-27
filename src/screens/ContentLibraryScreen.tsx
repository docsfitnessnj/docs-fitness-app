import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from '../components/AppPressable';
import { ModalHeader } from '../components/ModalHeader';
import {
  ContentWorkout,
  ContentWorkoutStatus,
  ContentWorkoutType,
  SCORING_TYPE_LABELS,
  useContentLibrary,
} from '../context/ContentLibraryContext';
import {
  dateForScheduledDay,
  ScheduledCow,
  ScheduledWeek,
  ScheduledWod,
  useScheduledContent,
} from '../context/ScheduledContentContext';
import { dateForWeekdayKey, getNextSunday } from '../data/content';
import { defaultQuoteIndexForSunday, SUNDAY_QUOTES } from '../data/sundayQuotes';
import { showAlert } from '../lib/alert';
import { getChallengeCycle } from '../lib/challengeSchedule';
import { formatHistoryDate } from '../lib/historyDateFormat';
import { preventBlurOnPress } from '../lib/preventBlurOnPress';
import { wordStartsWithQuery } from '../lib/searchMatch';
import { ArchivedWorkoutScreen, ArchiveSection } from './ArchivedWorkouts';
import { ContentWorkoutForm } from './ContentWorkoutForm';
import { ScheduledWeekImportScreen } from './ScheduledWeekImportScreen';
import { CowEditor, hasVideo, ScheduledWeeksScreen, VideoCheck, WodEditor } from './ScheduledWeeksScreen';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
};

type LibraryView =
  | { kind: 'list' }
  | { kind: 'form'; workout: ContentWorkout | null; defaultType: ContentWorkoutType }
  | { kind: 'scheduled-import' };

type LibraryTab = 'wod' | 'cow' | 'weekend' | 'weekly-releases';
type WeekendSubTab = 'saturday' | 'sunday';

const TABS: { key: LibraryTab; label: string }[] = [
  { key: 'wod', label: "DOC'S WODS" },
  { key: 'cow', label: "DOC'S COWS" },
  { key: 'weekend', label: 'WEEKEND' },
  { key: 'weekly-releases', label: 'WEEKLY RELEASES' },
];

const DOW_NAMES = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];

function StatusPill({ status }: { status: ContentWorkoutStatus }) {
  return (
    <View style={[styles.statusPill, statusPillStyle(status)]}>
      <Text style={[styles.statusPillText, statusPillTextStyle(status)]}>{status.toUpperCase()}</Text>
    </View>
  );
}

function statusPillStyle(status: ContentWorkoutStatus) {
  if (status === 'published') return styles.statusPillPublished;
  if (status === 'scheduled') return styles.statusPillScheduled;
  return styles.statusPillDraft;
}
function statusPillTextStyle(status: ContentWorkoutStatus) {
  if (status === 'published') return styles.statusPillTextPublished;
  if (status === 'scheduled') return styles.statusPillTextScheduled;
  return undefined;
}

function isSameCalendarDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function scheduleDayLabel(date: Date): string {
  const dow = DOW_NAMES[date.getDay()];
  const month = date.toLocaleDateString('en-US', { month: 'long' }).toUpperCase();
  return `${dow}, ${month} ${date.getDate()}`;
}

function formatReleaseAt(ms: number): string {
  return (
    new Date(ms).toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }) +
    ' · ' +
    // hour12 explicit, not just relying on the en-US locale's own default
    // -- see AGENTS.md's "12 hour clock everywhere" writeup.
    new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true })
  );
}

// Every WOD, or every COW, on the server release schedule, newest first. A row
// opens the very editor WEEKLY RELEASES uses, so there is only one copy.
function ScheduledList({ kind, query }: { kind: 'wod' | 'cow'; query: string }) {
  const { weeks, loading, error } = useScheduledContent();
  const [editing, setEditing] = useState<string | null>(null);

  const rows = useMemo(() => {
    const all: { date: number; week: ScheduledWeek; wod?: ScheduledWod; cow?: ScheduledCow }[] =
      kind === 'wod'
        ? weeks.flatMap((week) =>
            week.wods.map((wod) => ({ date: dateForScheduledDay(week.weekStartDate, wod.dayOfWeek).getTime(), week, wod }))
          )
        : weeks.flatMap((week) =>
            week.cow ? [{ date: dateForWeekdayKey(new Date(week.weekStartDate), 'wed').getTime(), week, cow: week.cow }] : []
          );
    return all.sort((a, b) => b.date - a.date);
  }, [weeks, kind]);
  const shown = useMemo(
    () => (query.trim() ? rows.filter(({ wod, cow }) => wordStartsWithQuery((wod ?? cow)!.name, query)) : rows),
    [rows, query]
  );

  if (rows.length === 0) {
    return (
      <Text style={styles.emptyText} testID="content-scheduled-empty">
        {loading
          ? 'Loading'
          : error || `No ${kind === 'wod' ? 'WODs' : 'COWs'} on the release schedule yet. Add them on WEEKLY RELEASES.`}
      </Text>
    );
  }

  if (shown.length === 0) {
    return (
      <Text style={styles.emptyText} testID="content-search-none">
        No workouts match.
      </Text>
    );
  }

  return (
    <View testID={`content-scheduled-${kind}s`}>
      {shown.map(({ date, week, wod, cow }) => {
        const workout = (wod ?? cow)!;
        const format = wod ? wod.format : SCORING_TYPE_LABELS[cow!.scoringType];
        return (
          <View key={workout.id}>
            <AppPressable
              style={styles.inventoryRow}
              onPress={() => setEditing(editing === workout.id ? null : workout.id)}
              testID={`content-scheduled-row-${workout.id}`}
            >
              <View style={styles.rowText}>
                <Text style={styles.scheduledDate}>{formatHistoryDate(date)}</Text>
                <Text style={styles.workoutName}>{workout.name}</Text>
                {!!format && <Text style={styles.scheduledFormat}>{format}</Text>}
              </View>
              <VideoCheck done={hasVideo(workout)} testID={`content-video-${workout.id}`} />
              <Ionicons name="pencil" size={14} color={colors.textMuted} />
            </AppPressable>
            {editing === workout.id &&
              (wod ? <WodEditor week={week} wod={wod} onClose={() => setEditing(null)} /> : <CowEditor week={week} cow={cow!} />)}
          </View>
        );
      })}
    </View>
  );
}

// One search for both lists. It stays as typed when switching between them,
// and typing here redraws only the list, never the ARCHIVE below.
function SearchableSchedule({ kind }: { kind: 'wod' | 'cow' }) {
  const [query, setQuery] = useState('');
  return (
    <>
      <View style={styles.searchBar}>
        <Ionicons name="search" size={16} color={colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder="Search workouts"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          aria-label="Search workouts"
          testID="content-search"
        />
        {!!query && (
          <AppPressable
            {...preventBlurOnPress}
            style={styles.searchClear}
            onPress={() => setQuery('')}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            testID="content-search-clear"
          >
            <Ionicons name="close" size={20} color={colors.textMuted} />
          </AppPressable>
        )}
      </View>
      <ScheduledList key={kind} kind={kind} query={query} />
    </>
  );
}

// Admin only. DOC'S WODS and DOC'S COWS are the server release schedule, the
// same on every device, with the older workouts in a read only ARCHIVE below.
// WEEKEND is still kept on this device (ContentLibraryContext).
export function ContentLibraryScreen({ visible, onClose }: Props) {
  const {
    workouts,
    addWorkout,
    updateWorkout,
    deleteWorkout,
    quoteCycleAnchor,
    restartQuoteCycle,
  } = useContentLibrary();
  const { weeks: scheduledWeeks, refetch } = useScheduledContent();
  const [view, setView] = useState<LibraryView>({ kind: 'list' });
  const [archived, setArchived] = useState<ContentWorkout | null>(null);
  // Kept in this same component instance (not reset by switching to the
  // form/bulk-import sub-views and back) so the tab choice persists while
  // navigating within the library — it only resets if the whole screen is
  // closed and reopened.
  const [activeTab, setActiveTab] = useState<LibraryTab>('wod');
  const [weekendSubTab, setWeekendSubTab] = useState<WeekendSubTab>('saturday');
  const steadyStateList = useMemo(
    () => workouts.filter((w) => w.type === 'steady_state').sort((a, b) => a.releaseAt - b.releaseAt),
    [workouts]
  );
  const sundaySetupList = useMemo(
    () => workouts.filter((w) => w.type === 'sunday_setup').sort((a, b) => a.releaseAt - b.releaseAt),
    [workouts]
  );

  const upcomingSunday = useMemo(() => getNextSunday(), []);
  const upcomingSundayEntry = sundaySetupList.find((w) => isSameCalendarDay(new Date(w.releaseAt), upcomingSunday) && w.status === 'published');
  const upcomingSundayQuoteIndex =
    upcomingSundayEntry?.quoteOverrideIndex ?? defaultQuoteIndexForSunday(upcomingSunday, new Date(quoteCycleAnchor));

  // Reads the schedule again on every open, so a week imported on another
  // device is here too.
  useEffect(() => {
    if (visible) refetch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  if (!visible) return null;

  // Part 6/edge case: the coming Sunday 6pm ET release instant — reusing
  // getChallengeCycle's own DST-correct math (identical Sunday-6pm-ET
  // anchor migration_030.sql's own release_at generated column uses) means
  // this never needs its own date arithmetic. "No week loaded" is checked
  // against every scheduled week this admin session can see (RLS lets
  // admin see unreleased ones too), not just released ones — the whole
  // point is catching the gap BEFORE it happens.
  const comingSunday = getChallengeCycle(new Date()).nextCycleStart;
  const weekLoadedForComingSunday = scheduledWeeks.some((w) => isSameCalendarDay(new Date(w.releaseAt), comingSunday));

  if (view.kind === 'form') {
    return (
      <ContentWorkoutForm
        workout={view.workout}
        defaultType={view.defaultType}
        onBack={() => setView({ kind: 'list' })}
        onSave={(input) => {
          if (view.workout) updateWorkout(view.workout.id, input);
          else addWorkout(input);
          setView({ kind: 'list' });
        }}
        onDelete={
          view.workout
            ? () => {
                deleteWorkout(view.workout!.id);
                setView({ kind: 'list' });
              }
            : undefined
        }
      />
    );
  }

  if (view.kind === 'scheduled-import') {
    return (
      <ScheduledWeekImportScreen onBack={() => setView({ kind: 'list' })} onImported={() => setView({ kind: 'list' })} />
    );
  }

  const renderInventoryList = (list: ContentWorkout[], type: ContentWorkoutType) => (
    <>
      <View style={styles.actionRow}>
        <Pressable
          style={styles.actionButton}
          onPress={() => setView({ kind: 'form', workout: null, defaultType: type })}
          testID="content-new-workout"
        >
          <Ionicons name="add-circle-outline" size={16} color={colors.white} />
          <Text style={styles.actionButtonText}>NEW WORKOUT</Text>
        </Pressable>
      </View>

      {list.length === 0 ? (
        <Text style={styles.emptyText}>Nothing here yet. Add one above.</Text>
      ) : (
        list.map((w, i) => (
          <Pressable
            key={w.id}
            style={styles.inventoryRow}
            onPress={() => setView({ kind: 'form', workout: w, defaultType: w.type })}
            testID={`content-workout-${w.id}`}
          >
            <Text style={styles.inventoryIndex}>{i + 1}.</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.workoutName} numberOfLines={1}>
                {w.name}
              </Text>
              <View style={styles.workoutMetaRow}>
                <Text style={styles.workoutDate}>{formatReleaseAt(w.releaseAt)}</Text>
              </View>
            </View>
            <StatusPill status={w.status} />
            <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
          </Pressable>
        ))
      )}
    </>
  );

  const handleRestartQuoteCycle = () => {
    showAlert(
      'Restart quotes from the top?',
      `The upcoming Sunday (${scheduleDayLabel(upcomingSunday)}) will use quote #1, and every Sunday after it will count forward from there. This doesn't change any week's quote you've already overridden by hand.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Restart', onPress: restartQuoteCycle },
      ]
    );
  };

  const renderWeekend = () => (
    <>
      <View style={styles.weekendSubTabRow}>
        <Pressable
          style={[styles.weekendSubTab, weekendSubTab === 'saturday' && styles.weekendSubTabActive]}
          onPress={() => setWeekendSubTab('saturday')}
          testID="content-weekend-sub-saturday"
        >
          <Text style={[styles.weekendSubTabText, weekendSubTab === 'saturday' && styles.weekendSubTabTextActive]}>
            STEADY STATE SATURDAY
          </Text>
        </Pressable>
        <Pressable
          style={[styles.weekendSubTab, weekendSubTab === 'sunday' && styles.weekendSubTabActive]}
          onPress={() => setWeekendSubTab('sunday')}
          testID="content-weekend-sub-sunday"
        >
          <Text style={[styles.weekendSubTabText, weekendSubTab === 'sunday' && styles.weekendSubTabTextActive]}>
            SUNDAY SETUP
          </Text>
        </Pressable>
      </View>

      {weekendSubTab === 'sunday' && (
        <View style={styles.quoteLibraryCard} testID="content-quote-library">
          <Text style={styles.quoteLibraryTitle}>SUNDAY QUOTE LIBRARY</Text>
          <Text style={styles.quoteLibraryUpcoming}>
            Upcoming Sunday ({scheduleDayLabel(upcomingSunday)}) uses quote #{upcomingSundayQuoteIndex + 1}
            {upcomingSundayEntry?.quoteOverrideIndex != null ? ' (picked for this week)' : ' (from the cycle)'}.
          </Text>
          {SUNDAY_QUOTES.map((q, i) => (
            <View
              key={i}
              style={[styles.quoteLibraryRow, i === upcomingSundayQuoteIndex && styles.quoteLibraryRowUpcoming]}
            >
              <Text style={styles.quoteLibraryNumber}>{i + 1}.</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.quoteLibraryText}>"{q.text}"</Text>
                <Text style={styles.quoteLibraryAttribution}>{q.attribution}</Text>
              </View>
            </View>
          ))}
          <Pressable style={styles.restartButton} onPress={handleRestartQuoteCycle} testID="content-restart-quotes">
            <Ionicons name="refresh-outline" size={14} color={colors.white} />
            <Text style={styles.restartButtonText}>RESTART QUOTES FROM THE TOP</Text>
          </Pressable>
        </View>
      )}

      {weekendSubTab === 'saturday'
        ? renderInventoryList(steadyStateList, 'steady_state')
        : renderInventoryList(sundaySetupList, 'sunday_setup')}
    </>
  );

  return (
    <View style={styles.container}>
      <ModalHeader title="CONTENT LIBRARY" onBack={onClose} backTestID="close-content-library" />
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {!weekLoadedForComingSunday && (
          <View style={styles.noWeekBanner} testID="content-no-week-warning">
            <Ionicons name="warning-outline" size={16} color={colors.scoreboardRed} />
            <Text style={styles.noWeekBannerText}>
              No week loaded for Sunday {comingSunday.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}.
            </Text>
          </View>
        )}

        <View style={styles.tabRow}>
          {TABS.map(({ key, label }) => (
            <Pressable
              key={key}
              style={[styles.tab, activeTab === key && styles.tabActive]}
              onPress={() => setActiveTab(key)}
              testID={`content-tab-${key}`}
            >
              <Text style={[styles.tabText, activeTab === key && styles.tabTextActive]}>{label}</Text>
            </Pressable>
          ))}
        </View>

        {(activeTab === 'wod' || activeTab === 'cow') && (
          <>
            <SearchableSchedule kind={activeTab} />
            <ArchiveSection onOpen={setArchived} />
          </>
        )}
        {activeTab === 'weekend' && renderWeekend()}
        {activeTab === 'weekly-releases' && <ScheduledWeeksScreen onImport={() => setView({ kind: 'scheduled-import' })} />}
      </ScrollView>
      {archived && <ArchivedWorkoutScreen workout={archived} onBack={() => setArchived(null)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  // No paddingTop here -- ScreenOverlay's own fill (topBasePadding={60})
  // provides it as a single additive source with the real top inset. See
  // AGENTS.md's "Web safe-area insets always report zero" writeup.
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  body: {
    paddingHorizontal: 20,
    paddingBottom: 48,
  },
  noWeekBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.scoreboardRed,
    borderRadius: 10,
    padding: 12,
    marginBottom: 16,
  },
  noWeekBannerText: {
    flex: 1,
    color: colors.scoreboardRed,
    fontFamily: fonts.bodySemiBold,
    fontSize: 12,
    lineHeight: 17,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 20,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.green,
    borderRadius: 10,
    paddingVertical: 13,
  },
  actionButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.5,
  },
  tabRow: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: colors.hairline,
    borderRadius: 12,
    padding: 4,
    marginBottom: 20,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 9,
  },
  tabActive: {
    backgroundColor: colors.green,
  },
  tabText: {
    textAlign: 'center',
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.5,
  },
  tabTextActive: {
    color: colors.white,
  },
  emptyText: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 46,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 10,
    paddingLeft: 14,
    marginBottom: 16,
  },
  // 16 or larger, or iPhone zooms in.
  searchInput: {
    flex: 1,
    minWidth: 0,
    height: 44,
    paddingHorizontal: 10,
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 16,
  },
  searchClear: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inventoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
  },
  inventoryIndex: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
    width: 28,
  },
  workoutName: {
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
  },
  rowText: {
    flex: 1,
  },
  scheduledDate: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 11,
    letterSpacing: 0.5,
    marginBottom: 2,
  },
  scheduledFormat: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12,
    marginTop: 2,
  },
  workoutMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  workoutDate: {
    color: colors.textMuted,
    fontFamily: fonts.label,
    fontSize: 11,
    letterSpacing: 0.3,
  },
  statusPill: {
    borderRadius: 6,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  statusPillDraft: {
    backgroundColor: colors.hairline,
  },
  statusPillScheduled: {
    // Opaque (not a tint) so this reads clearly on either a white list row
    // or a dark card — a translucent green tint nearly disappears on dark.
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.green,
  },
  statusPillPublished: {
    backgroundColor: colors.green,
  },
  statusPillText: {
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 9,
    letterSpacing: 0.5,
  },
  statusPillTextPublished: {
    color: colors.white,
  },
  statusPillTextScheduled: {
    color: colors.green,
  },
  weekendSubTabRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  weekendSubTab: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
    backgroundColor: colors.card,
  },
  weekendSubTabActive: {
    backgroundColor: colors.green,
    borderColor: colors.green,
  },
  weekendSubTabText: {
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 10,
    letterSpacing: 0.5,
    textAlign: 'center',
  },
  weekendSubTabTextActive: {
    color: colors.white,
  },
  quoteLibraryCard: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 12,
    padding: 14,
    marginBottom: 20,
  },
  quoteLibraryTitle: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 16,
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  quoteLibraryUpcoming: {
    color: colors.green,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 0.3,
    lineHeight: 15,
    marginBottom: 12,
  },
  quoteLibraryRow: {
    flexDirection: 'row',
    gap: 8,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: colors.background,
  },
  quoteLibraryRowUpcoming: {
    backgroundColor: 'rgba(229,184,11,0.12)',
    borderRadius: 8,
    paddingHorizontal: 6,
  },
  quoteLibraryNumber: {
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    width: 20,
  },
  quoteLibraryText: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 16,
  },
  quoteLibraryAttribution: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 10,
    letterSpacing: 0.3,
    marginTop: 3,
  },
  restartButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.green,
    borderRadius: 10,
    paddingVertical: 12,
    marginTop: 14,
  },
  restartButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 11,
    letterSpacing: 0.5,
  },
});
