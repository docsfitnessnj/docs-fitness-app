import React, { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SaveConfirmation } from '../components/SaveConfirmation';
import { RING_FILL_MS, WeekRing } from '../components/WeekRing';
import { SCORING_TYPE_LABELS, ContentCowScoringType } from '../context/ContentLibraryContext';
import {
  ScheduledCow,
  ScheduledDayOfWeek,
  ScheduledWeek,
  ScheduledWod,
  dateForScheduledDay,
  useScheduledContent,
} from '../context/ScheduledContentContext';
import { shouldNumberMovements } from '../data/content';
import { showAlert } from '../lib/alert';
import { useSaveConfirmation } from '../lib/useSaveConfirmation';
import { useWeekTicks, WeekSlot } from '../lib/useWeekTicks';
import { colors, fonts } from '../theme';

export const DAY_LABEL: Record<ScheduledDayOfWeek, string> = { mon: 'MONDAY', tue: 'TUESDAY', thu: 'THURSDAY', fri: 'FRIDAY' };
const COW_LABEL = 'WEDNESDAY · COW';
// Calendar order for a week's rows. The database hands them back in any order.
const ROW_ORDER: WeekSlot[] = ['mon', 'tue', 'cow', 'thu', 'fri'];
const SCORING_OPTIONS: ContentCowScoringType[] = ['time', 'rounds_reps', 'emom'];
// CHECKPOINT 6 TUNE UP 1: null is "automatic" (shouldNumberMovements()
// decides from Format) -- true/false always wins over that rule.
const NUMBERED_LIST_OPTIONS: { key: string; value: boolean | null; label: string }[] = [
  { key: 'auto', value: null, label: 'AUTOMATIC' },
  { key: 'on', value: true, label: 'ON' },
  { key: 'off', value: false, label: 'OFF' },
];

function weekLabel(week: ScheduledWeek): string {
  const monday = new Date(week.weekStartDate);
  const friday = new Date(week.weekStartDate);
  friday.setDate(friday.getDate() + 4);
  return `${monday.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} TO ${friday.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`.toUpperCase();
}

export const hasVideo = (workout: { videoUrl?: string | null }) => !!workout.videoUrl?.trim();

export function VideoCheck({ done, testID }: { done: boolean; testID: string }) {
  return (
    <Ionicons
      name={done ? 'checkmark-circle' : 'ellipse-outline'}
      size={16}
      color={done ? colors.green : colors.textMuted}
      accessibilityLabel={done ? 'Video saved' : 'No video yet'}
      testID={`${testID}-${done ? 'yes' : 'no'}`}
    />
  );
}

// Also what a row on the Content Library's DOC'S WODS list opens.
export function WodEditor({ week, wod, onClose }: { week: ScheduledWeek; wod: ScheduledWod; onClose: () => void }) {
  const { updateWod, removeWod } = useScheduledContent();
  const [name, setName] = useState(wod.name);
  const [format, setFormat] = useState(wod.format);
  const [formatDescription, setFormatDescription] = useState(wod.formatDescription);
  const [movements, setMovements] = useState(wod.movements.join('\n'));
  const [videoUrl, setVideoUrl] = useState(wod.videoUrl);
  const [notes, setNotes] = useState(wod.notes);
  // CHECKPOINT 6 TUNE UP 1: null means "let the automatic On/Off/EMOM/
  // Tabata/Interval rule in shouldNumberMovements() decide from Format" --
  // true/false always wins over that rule once Doc sets it either way.
  const [numberedList, setNumberedList] = useState<boolean | null>(wod.numberedList);
  const { state, errorMessage, start, succeed, fail } = useSaveConfirmation();

  const handleSave = async () => {
    start();
    try {
      await updateWod(wod.id, {
        name,
        format,
        formatDescription,
        movements: movements.split('\n').map((l) => l.trim()).filter(Boolean),
        videoUrl,
        notes,
        numberedList,
      });
      succeed();
    } catch (e) {
      fail((e as Error)?.message);
    }
  };

  const handleRemove = () => {
    showAlert(`Remove ${DAY_LABEL[wod.dayOfWeek]}'s WOD?`, 'This deletes the workout from this scheduled week.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          await removeWod(wod.id);
          onClose();
        },
      },
    ]);
  };

  return (
    <View style={styles.editPanel} testID={`scheduled-wod-editor-${wod.id}`}>
      <Text style={styles.fieldLabel}>WORKOUT NAME</Text>
      <TextInput style={styles.input} value={name} onChangeText={setName} testID="scheduled-wod-name" />
      <Text style={styles.fieldLabel}>FORMAT</Text>
      <TextInput style={styles.input} value={format} onChangeText={setFormat} testID="scheduled-wod-format" />
      <Text style={styles.fieldLabel}>FORMAT DESCRIPTION</Text>
      <TextInput style={styles.input} value={formatDescription} onChangeText={setFormatDescription} />
      <Text style={styles.fieldLabel}>MOVEMENTS (ONE PER LINE)</Text>
      <TextInput
        style={[styles.input, styles.textArea]}
        value={movements}
        onChangeText={setMovements}
        multiline
        testID="scheduled-wod-movements"
      />
      <Text style={styles.fieldLabel}>VIDEO URL</Text>
      <TextInput style={styles.input} value={videoUrl} onChangeText={setVideoUrl} autoCapitalize="none" />
      <Text style={styles.fieldLabel}>NOTES</Text>
      <TextInput style={[styles.input, styles.textArea]} value={notes} onChangeText={setNotes} multiline />

      <Text style={styles.fieldLabel}>NUMBERED LIST</Text>
      <View style={styles.segmentRow}>
        {NUMBERED_LIST_OPTIONS.map((opt) => (
          <Pressable
            key={String(opt.value)}
            style={[styles.segment, numberedList === opt.value && styles.segmentActive]}
            onPress={() => setNumberedList(opt.value)}
            testID={`scheduled-wod-numbered-list-${opt.key}`}
          >
            <Text style={[styles.segmentText, numberedList === opt.value && styles.segmentTextActive]}>{opt.label}</Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.hint} testID="scheduled-wod-numbered-list-hint">
        {numberedList === null
          ? shouldNumberMovements(format, null)
            ? 'Automatic: this format will show numbers (it mentions On/Off, EMOM, Tabata, or Interval).'
            : 'Automatic: this format will show bullets.'
          : numberedList
            ? 'Forced on: members always see numbers for this workout.'
            : 'Forced off: members always see bullets for this workout.'}
      </Text>

      <View style={styles.editButtonRow}>
        <Pressable style={[styles.saveButton, styles.rowButton]} onPress={handleSave} testID="scheduled-wod-save">
          <Text style={styles.saveButtonText}>SAVE</Text>
        </Pressable>
        <Pressable style={[styles.removeButton, styles.rowButton]} onPress={handleRemove} testID="scheduled-wod-remove">
          <Text style={styles.removeButtonText}>REMOVE</Text>
        </Pressable>
      </View>
      <SaveConfirmation state={state} errorMessage={errorMessage} />
    </View>
  );
}

function AddWodForm({ week, dayOfWeek, onDone }: { week: ScheduledWeek; dayOfWeek: ScheduledDayOfWeek; onDone: () => void }) {
  const { addWod } = useScheduledContent();
  const [name, setName] = useState('');
  const [format, setFormat] = useState('');
  const [movements, setMovements] = useState('');
  const [videoUrl, setVideoUrl] = useState('');

  const handleAdd = async () => {
    if (!name.trim()) return;
    await addWod(week.id, {
      dayOfWeek,
      name: name.trim(),
      format,
      formatDescription: '',
      movements: movements.split('\n').map((l) => l.trim()).filter(Boolean),
      videoUrl,
      notes: '',
      numberedList: null,
    });
    onDone();
  };

  return (
    <View style={styles.editPanel} testID={`scheduled-add-wod-${dayOfWeek}`}>
      <Text style={styles.fieldLabel}>WORKOUT NAME</Text>
      <TextInput style={styles.input} value={name} onChangeText={setName} testID="scheduled-add-wod-name" />
      <Text style={styles.fieldLabel}>FORMAT</Text>
      <TextInput style={styles.input} value={format} onChangeText={setFormat} />
      <Text style={styles.fieldLabel}>MOVEMENTS (ONE PER LINE)</Text>
      <TextInput style={[styles.input, styles.textArea]} value={movements} onChangeText={setMovements} multiline />
      <Text style={styles.fieldLabel}>VIDEO URL</Text>
      <TextInput style={styles.input} value={videoUrl} onChangeText={setVideoUrl} autoCapitalize="none" />
      <Pressable style={styles.saveButton} onPress={handleAdd} testID="scheduled-add-wod-save">
        <Text style={styles.saveButtonText}>ADD {DAY_LABEL[dayOfWeek]} WORKOUT</Text>
      </Pressable>
    </View>
  );
}

// Also what a row on the Content Library's DOC'S COWS list opens.
export function CowEditor({ week, cow }: { week: ScheduledWeek; cow: ScheduledCow | null }) {
  const { updateCow } = useScheduledContent();
  const [name, setName] = useState(cow?.name ?? '');
  const [videoUrl, setVideoUrl] = useState(cow?.videoUrl ?? '');
  const [scoringType, setScoringType] = useState<ContentCowScoringType>(cow?.scoringType ?? 'time');
  const [kettlebells, setKettlebells] = useState(cow?.kettlebells ?? '');
  const [theWork, setTheWork] = useState(cow?.theWork ?? '');
  const [theCatch, setTheCatch] = useState(cow?.theCatch ?? '');
  const [finishNote, setFinishNote] = useState(cow?.finishNote ?? '');
  const { state, errorMessage, start, succeed, fail } = useSaveConfirmation();

  const handleSave = async () => {
    if (!name.trim()) return;
    start();
    try {
      await updateCow(week.id, {
        name: name.trim(),
        videoUrl,
        scoringType,
        kettlebells: kettlebells || undefined,
        theWork: theWork || undefined,
        theCatch: theCatch || undefined,
        finishNote: finishNote || undefined,
      });
      succeed();
    } catch (e) {
      fail((e as Error)?.message);
    }
  };

  return (
    <View style={styles.editPanel} testID="scheduled-cow-editor">
      <Text style={styles.fieldLabel}>CHALLENGE NAME</Text>
      <TextInput style={styles.input} value={name} onChangeText={setName} testID="scheduled-cow-name" />
      <Text style={styles.fieldLabel}>VIDEO URL</Text>
      <TextInput style={styles.input} value={videoUrl} onChangeText={setVideoUrl} autoCapitalize="none" />
      <Text style={styles.fieldLabel}>SCORING TYPE</Text>
      <View style={styles.scoringRow}>
        {SCORING_OPTIONS.map((opt) => (
          <Pressable
            key={opt}
            style={[styles.scoringPill, scoringType === opt && styles.scoringPillActive]}
            onPress={() => setScoringType(opt)}
            testID={`scheduled-cow-scoring-${opt}`}
          >
            <Text style={[styles.scoringPillText, scoringType === opt && styles.scoringPillTextActive]}>
              {SCORING_TYPE_LABELS[opt]}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.fieldLabel}>PRESCRIBED KETTLEBELLS</Text>
      <TextInput style={styles.input} value={kettlebells} onChangeText={setKettlebells} />
      <Text style={styles.fieldLabel}>WORKOUT</Text>
      <TextInput style={[styles.input, styles.textArea]} value={theWork} onChangeText={setTheWork} multiline />
      <Text style={styles.fieldLabel}>HOW TO SCORE</Text>
      <TextInput style={[styles.input, styles.textArea]} value={theCatch} onChangeText={setTheCatch} multiline />
      <Text style={styles.fieldLabel}>FINISH NOTE</Text>
      <TextInput style={[styles.input, styles.textArea]} value={finishNote} onChangeText={setFinishNote} multiline />
      <Pressable style={styles.saveButton} onPress={handleSave} testID="scheduled-cow-save">
        <Text style={styles.saveButtonText}>SAVE</Text>
      </Pressable>
      <SaveConfirmation state={state} errorMessage={errorMessage} />
    </View>
  );
}

// Plays once, when a save puts in the last video a week was missing. A week
// that is already done when the list opens never plays it. SAVE sits well
// below the row, so the row is brought into view before anything moves.
const SCROLL_MS = 450;
const DONE_NOTE_MS = 2600;

function useWeekDoneMoment(videoCount: number, total: number) {
  const card = useRef<View>(null);
  const last = useRef({ videoCount, total });
  // While waiting, the ring still shows how it was before this save.
  const [moment, setMoment] = useState<{ from: { videoCount: number; total: number }; playing: boolean } | null>(null);

  useLayoutEffect(() => {
    const from = last.current;
    last.current = { videoCount, total };
    if (videoCount < total) setMoment(null);
    else if (from.videoCount < from.total && videoCount > from.videoCount) setMoment({ from, playing: false });
  }, [videoCount, total]);

  useEffect(() => {
    if (!moment) return;
    if (moment.playing) {
      const over = setTimeout(() => setMoment(null), DONE_NOTE_MS);
      return () => clearTimeout(over);
    }
    const node = card.current as unknown as HTMLElement | null;
    const show = (behavior: ScrollBehavior) => node?.scrollIntoView?.({ block: 'start', behavior });
    const inView = () => {
      const top = node?.getBoundingClientRect?.().top;
      return top == null || document.elementFromPoint(window.innerWidth / 2, top + 20)?.closest(`[data-testid="${node?.dataset.testid}"]`) != null;
    };
    const scroll = setTimeout(() => !inView() && show('smooth'), 50);
    const play = setTimeout(() => {
      // Safari can drop a smooth scroll when the list changes under it.
      if (!inView()) show('auto');
      setMoment((m) => m && { ...m, playing: true });
    }, SCROLL_MS);
    return () => {
      clearTimeout(scroll);
      clearTimeout(play);
    };
  }, [moment]);

  return { card, moment };
}

// Covers the row's words for a moment, beside the ring, then fades away.
function WeekDoneNote() {
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const anim = Animated.sequence([
      Animated.timing(opacity, { toValue: 1, duration: 200, delay: RING_FILL_MS, useNativeDriver: false }),
      Animated.timing(opacity, { toValue: 0, duration: 300, delay: DONE_NOTE_MS - RING_FILL_MS - 600, useNativeDriver: false }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [opacity]);
  return (
    <Animated.View style={[styles.doneNote, { opacity }]} testID="scheduled-week-done-note">
      <Text style={styles.doneNoteTitle}>WEEK DONE</Text>
      <Text style={styles.doneNoteText}>Every video is in.</Text>
    </Animated.View>
  );
}

// One day of Doc's own checklist. Only his tap fills it, video or not. It sits
// inside the week's row, but its tap never opens or closes the week.
function TickBubble({ day, ticked, ready, onToggle }: { day: WeekSlot; ticked: boolean; ready: boolean; onToggle: () => void }) {
  const scale = useRef(new Animated.Value(1)).current;
  const press = () => {
    scale.setValue(ticked ? 0.85 : 0.5);
    Animated.spring(scale, { toValue: 1, friction: 4, tension: 200, useNativeDriver: false }).start();
    onToggle();
  };
  return (
    <Pressable
      style={styles.slot}
      onPress={press}
      disabled={!ready}
      accessibilityRole="checkbox"
      accessibilityLabel={day === 'cow' ? 'COW' : DAY_LABEL[day]}
      accessibilityState={{ checked: ticked }}
      aria-checked={ticked}
      testID={`scheduled-slot-${day}`}
    >
      <Animated.View style={[styles.bubble, ticked && styles.bubbleTicked, { transform: [{ scale }] }]}>
        {ticked && <Ionicons name="checkmark-sharp" size={19} color={colors.white} />}
      </Animated.View>
      <Text style={[styles.slotLabel, ticked && styles.slotLabelTicked]}>{day.toUpperCase()}</Text>
    </Pressable>
  );
}

type WeekCardProps = {
  week: ScheduledWeek;
  ticks: WeekSlot[];
  ticksReady: boolean;
  onTick: (weekId: string, slot: WeekSlot, ticked: boolean) => void;
};

const NO_TICKS: WeekSlot[] = [];

// Memoized, so a tap on one week's bubble redraws only that week.
const WeekCard = memo(function WeekCard({ week, ticks, ticksReady, onTick }: WeekCardProps) {
  const { deleteWeek } = useScheduledContent();
  const [expanded, setExpanded] = useState(false);
  const [editingWodId, setEditingWodId] = useState<string | null>(null);
  const [addingDay, setAddingDay] = useState<ScheduledDayOfWeek | null>(null);
  const [editingCow, setEditingCow] = useState(false);
  const missingDays = (['mon', 'tue', 'thu', 'fri'] as ScheduledDayOfWeek[]).filter(
    (d) => !week.wods.some((w) => w.dayOfWeek === d)
  );

  const workouts = [...week.wods, ...(week.cow ? [week.cow] : [])];
  const videoCount = workouts.filter(hasVideo).length;
  const allVideosIn = videoCount === workouts.length;
  // One per workout this week really has, in the same order as the rows.
  const slots = ROW_ORDER.filter((d) => (d === 'cow' ? !!week.cow : week.wods.some((w) => w.dayOfWeek === d)));
  const { card, moment } = useWeekDoneMoment(videoCount, workouts.length);
  const ring = moment && !moment.playing ? moment.from : { videoCount, total: workouts.length };

  const wodRow = (wod: ScheduledWod) => (
    <View key={wod.id}>
      <Pressable
        style={styles.wodRow}
        onPress={() => setEditingWodId(editingWodId === wod.id ? null : wod.id)}
        testID={`scheduled-wod-row-${wod.id}`}
      >
        <Text style={styles.wodRowDay}>{DAY_LABEL[wod.dayOfWeek]}</Text>
        <Text style={styles.wodRowName}>{wod.name}</Text>
        <VideoCheck done={hasVideo(wod)} testID={`scheduled-video-${wod.dayOfWeek}`} />
        <Ionicons name="pencil" size={14} color={colors.textMuted} />
      </Pressable>
      {editingWodId === wod.id && <WodEditor week={week} wod={wod} onClose={() => setEditingWodId(null)} />}
    </View>
  );

  // Always keyed 'cow' in the one list below, so its open editor survives
  // moving from the bottom to Wednesday when a missing COW is first saved.
  const cowRow = (
    <View key="cow">
      <Pressable style={styles.wodRow} onPress={() => setEditingCow((v) => !v)} testID="scheduled-cow-row">
        <Text style={styles.wodRowDay}>{COW_LABEL}</Text>
        <Text style={styles.wodRowName}>{week.cow ? week.cow.name : 'Not set'}</Text>
        {week.cow && <VideoCheck done={hasVideo(week.cow)} testID="scheduled-video-cow" />}
        <Ionicons name="pencil" size={14} color={colors.textMuted} />
      </Pressable>
      {editingCow && <CowEditor week={week} cow={week.cow} />}
    </View>
  );

  const addRow = (d: ScheduledDayOfWeek) => (
    <View key={`add-${d}`}>
      <Pressable
        style={styles.addDayRow}
        onPress={() => setAddingDay(addingDay === d ? null : d)}
        testID={`scheduled-add-day-${d}`}
      >
        <Ionicons name="add-circle-outline" size={16} color={colors.green} />
        <Text style={styles.addDayText}>ADD {DAY_LABEL[d]} WORKOUT</Text>
      </Pressable>
      {addingDay === d && <AddWodForm week={week} dayOfWeek={d} onDone={() => setAddingDay(null)} />}
    </View>
  );

  // The week's workouts in calendar order, then whatever can still be added.
  const rows = () => [
    ...ROW_ORDER.flatMap((d) =>
      d === 'cow' ? (week.cow ? [cowRow] : []) : week.wods.filter((w) => w.dayOfWeek === d).map(wodRow)
    ),
    ...missingDays.map(addRow),
    ...(week.cow ? [] : [cowRow]),
  ];

  const handleDelete = () => {
    showAlert(`Delete the week of ${weekLabel(week)}?`, 'This permanently deletes every WOD and the COW scheduled for this week. This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteWeek(week.id) },
    ]);
  };

  return (
    <View ref={card} style={styles.weekCard} testID={`scheduled-week-${week.id}`}>
      <Pressable style={styles.weekHeader} onPress={() => setExpanded((v) => !v)} testID={`scheduled-week-toggle-${week.id}`}>
        <View style={styles.weekTop}>
          <View style={{ flex: 1 }}>
            <Text style={styles.weekTitle}>{weekLabel(week)}</Text>
            <Text style={styles.weekMeta}>
              {week.releasedAt ? 'RELEASED' : 'SCHEDULED'} · {new Date(week.releaseAt).toLocaleString('en-US', {
                weekday: 'short',
                month: 'short',
                day: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              })}
            </Text>
            {workouts.length > 0 && (
              <Text style={[styles.weekMeta, allVideosIn && styles.weekVideosIn]} testID={`scheduled-week-videos-${week.id}`}>
                {allVideosIn ? 'WEEK DONE' : `VIDEOS ${videoCount} OF ${workouts.length}`}
              </Text>
            )}
            {moment?.playing && <WeekDoneNote />}
          </View>
          {workouts.length > 0 && (
            <WeekRing videos={ring.videoCount} total={ring.total} celebrate={!!moment?.playing} testID={`scheduled-ring-${week.id}`} />
          )}
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} />
        </View>
        <View style={styles.slotRow}>
          {slots.map((day) => (
            <TickBubble
              key={day}
              day={day}
              ticked={ticks.includes(day)}
              ready={ticksReady}
              onToggle={() => onTick(week.id, day, !ticks.includes(day))}
            />
          ))}
        </View>
      </Pressable>

      {expanded && (
        <View style={styles.weekBody}>
          {rows()}

          <Pressable style={styles.deleteWeekButton} onPress={handleDelete} testID={`scheduled-week-delete-${week.id}`}>
            <Text style={styles.deleteWeekButtonText}>DELETE THIS WEEK</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
});

export function ScheduledWeeksScreen({ onImport }: { onImport: () => void }) {
  const { weeks, loading } = useScheduledContent();
  const { ticks, loaded, loadFailed, setTicked } = useWeekTicks();
  const onTick = useCallback(
    async (weekId: string, slot: WeekSlot, ticked: boolean) => {
      const error = await setTicked(weekId, slot, ticked);
      if (error) showAlert("Couldn't Save That", error);
    },
    [setTicked]
  );

  return (
    <View>
      <Pressable style={styles.importButton} onPress={onImport} testID="scheduled-weeks-open-import">
        <Ionicons name="cloud-upload-outline" size={16} color={colors.green} />
        <Text style={styles.importButtonText}>IMPORT WEEKS</Text>
      </Pressable>

      {loadFailed && <Text style={styles.ticksNote}>Your checkmarks could not load. Open this tab again to retry.</Text>}
      {loading ? (
        <Text style={styles.emptyText}>Loading</Text>
      ) : weeks.length === 0 ? (
        <Text style={styles.emptyText}>No scheduled weeks yet.</Text>
      ) : (
        [...weeks]
          // Newest first, so the weeks that still need work are at the top.
          .sort((a, b) => b.weekStartDate - a.weekStartDate)
          .map((week) => <WeekCard key={week.id} week={week} ticks={ticks[week.id] ?? NO_TICKS} ticksReady={loaded} onTick={onTick} />)
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  importButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1.5,
    borderColor: colors.green,
    borderRadius: 10,
    paddingVertical: 14,
    marginBottom: 16,
  },
  importButtonText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  emptyText: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 14,
    textAlign: 'center',
    paddingVertical: 24,
  },
  weekCard: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 12,
    marginBottom: 10,
    overflow: 'hidden',
  },
  weekHeader: {
    padding: 14,
    paddingBottom: 8,
  },
  weekTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  slotRow: {
    flexDirection: 'row',
    marginTop: 4,
    marginLeft: -11,
  },
  slot: {
    width: 52,
    height: 54,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubble: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    borderColor: '#B9C0BC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bubbleTicked: {
    backgroundColor: colors.green,
    borderColor: colors.green,
  },
  slotLabel: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0.4,
    marginTop: 3,
  },
  slotLabelTicked: {
    color: colors.green,
  },
  ticksNote: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    marginBottom: 12,
  },
  doneNote: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    backgroundColor: colors.card,
  },
  doneNoteTitle: {
    color: colors.green,
    fontFamily: fonts.headline,
    fontSize: 30,
    lineHeight: 34,
    letterSpacing: 0.5,
  },
  doneNoteText: {
    color: colors.textMuted,
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
  },
  weekTitle: {
    color: colors.text,
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
  weekMeta: {
    color: colors.textMuted,
    fontFamily: fonts.label,
    fontSize: 11,
    letterSpacing: 0.4,
    marginTop: 2,
  },
  weekVideosIn: {
    color: colors.green,
    fontFamily: fonts.labelBold,
  },
  weekBody: {
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
    padding: 14,
  },
  wodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.background,
  },
  wodRowDay: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 11,
    letterSpacing: 0.5,
    width: 88,
  },
  wodRowName: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
  },
  addDayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 10,
  },
  addDayText: {
    color: colors.green,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 0.5,
  },
  editPanel: {
    backgroundColor: colors.background,
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
  },
  fieldLabel: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 0.6,
    marginBottom: 4,
    marginTop: 8,
  },
  input: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 16,
  },
  textArea: {
    minHeight: 70,
    textAlignVertical: 'top',
  },
  segmentRow: {
    flexDirection: 'row',
    gap: 8,
  },
  segment: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 8,
    paddingVertical: 9,
    alignItems: 'center',
  },
  segmentActive: {
    backgroundColor: colors.green,
    borderColor: colors.green,
  },
  segmentText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 0.6,
  },
  segmentTextActive: {
    color: colors.white,
  },
  hint: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12,
    marginTop: 6,
  },
  editButtonRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 24,
  },
  saveButton: {
    flex: 1,
    backgroundColor: colors.green,
    borderColor: colors.green,
    borderRadius: 8,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 12,
  },
  saveButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.8,
  },
  removeButton: {
    borderWidth: 1,
    borderColor: colors.scoreboardRed,
    borderRadius: 8,
    alignItems: 'center',
  },
  // SAVE and REMOVE side by side: the same height, half the row each.
  rowButton: {
    flex: 1,
    borderWidth: 1,
    height: 42,
    marginTop: 0,
    paddingVertical: 0,
    justifyContent: 'center',
  },
  removeButtonText: {
    color: colors.scoreboardRed,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.8,
  },
  scoringRow: {
    flexDirection: 'row',
    gap: 8,
  },
  scoringPill: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 8,
    paddingVertical: 9,
    alignItems: 'center',
  },
  scoringPillActive: {
    backgroundColor: colors.greenDeep,
    borderColor: colors.greenDeep,
  },
  scoringPillText: {
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 11,
  },
  scoringPillTextActive: {
    color: colors.goldBright,
  },
  deleteWeekButton: {
    borderWidth: 1,
    borderColor: colors.scoreboardRed,
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 14,
  },
  deleteWeekButtonText: {
    color: colors.scoreboardRed,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.8,
  },
});
