import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AddClassForm } from '../components/AddClassForm';
import { AppPressable } from '../components/AppPressable';
import { ModalHeader } from '../components/ModalHeader';
import { SaveConfirmation } from '../components/SaveConfirmation';
import { useClassBookingData } from '../context/ClassBookingContext';
import { showAlert } from '../lib/alert';
import { getEasternParts } from '../lib/challengeSchedule';
import { useSaveConfirmation } from '../lib/useSaveConfirmation';
import { isBackendUnavailableError, supabase } from '../lib/supabaseClient';
import { colors, fonts } from '../theme';

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

// CHECKPOINT 3, item 4's own admin half -- "when admin cancels a class or
// changes its time, everyone booked on it gets told." Dates/times here
// are plain Eastern wall clock values, matching session_date/
// start_time_local themselves (migration_023) -- no UTC round trip at
// all, unlike the Founding 50 window's own etDateStrOf/etTimeStrOf pair
// (which converts a stored UTC instant), since this admin screen edits
// those two plain local columns directly via admin_reschedule_class_
// session(p_session_id, p_new_date date, p_new_time time). Prefilling
// the two draft fields from the session's own real startAt (a derived
// UTC instant, class_sessions.start_at) still needs a real Eastern-time
// read, so Doc always sees the same wall clock values regardless of
// which timezone her own device happens to be in.
function etDateStrFromStartAt(startAtMs: number): string {
  const p = getEasternParts(new Date(startAtMs));
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}
function etTimeStrFromStartAt(startAtMs: number): string {
  const p = getEasternParts(new Date(startAtMs));
  const hour12 = p.hour % 12 === 0 ? 12 : p.hour % 12;
  const ampm = p.hour < 12 ? 'AM' : 'PM';
  return `${hour12}:${pad2(p.minute)} ${ampm}`;
}

// Same regex shape FoundingFiftyAdminScreen.tsx's own parseEtParts
// already established for this exact "YYYY-MM-DD" + "H:MM AM/PM" admin
// input convention -- case insensitive AM/PM, optional space before it.
// Returns the plain 24-hour "HH:MM:00" string admin_reschedule_class_
// session's own `time` parameter expects, or null for anything that
// doesn't parse.
function parseAdminDateStr(dateStr: string): string | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim()) ? dateStr.trim() : null;
}
function parseAdminTimeStrTo24h(timeStr: string): string | null {
  const m = timeStr.trim().match(/^(\d{1,2}):(\d{2})\s*([AaPp][Mm])$/);
  if (!m) return null;
  const [, h, mi, meridiem] = m;
  let hour = Number(h);
  const minute = Number(mi);
  if (hour < 1 || hour > 12 || minute > 59) return null;
  const isPM = meridiem.toUpperCase() === 'PM';
  hour = hour % 12;
  if (isPM) hour += 12;
  return `${pad2(hour)}:${pad2(minute)}:00`;
}

type Props = {
  visible: boolean;
  onClose: () => void;
};

// The templates Doc can bump a default cap on — Pilates is deliberately
// excluded, it has no cap at all ("DOWNBEACH PILATES WITH MARINA... has NO
// cap and deliberately shows no spots count or attendance number anywhere
// member facing").
const CAPACITY_TEMPLATES: { classKey: string; label: string }[] = [
  { classKey: 'mwf-530a', label: 'DAWN PATROL · MON/WED/FRI 5:30 AM' },
  { classKey: 'mwf-930a', label: 'YAWN PATROL · MON/WED/FRI 9:30 AM' },
  { classKey: 'tth-930a', label: 'YAWN PATROL · TUE/THU 9:30 AM' },
  { classKey: 'sat-815a', label: 'THE SATURDAY SPECIAL · SAT 8:15 AM' },
];

const ROSTER_DAYS_AHEAD_MS = 7 * 24 * 60 * 60 * 1000;

type RosterRow = {
  booking_id: string;
  user_id: string;
  display_name: string;
  payment_method: string;
  booked_at: string;
  is_first_class: boolean;
};

function paymentMethodLabel(method: string): string {
  switch (method) {
    case 'unlimited':
      return 'MONTHLY UNLIMITED';
    case 'pack_credit':
      return '10 CLASS PACK';
    case 'drop_in_paid':
      return 'DROP IN';
    case 'pilates_paid':
      return 'PILATES';
    case 'first_class_free':
      return 'FIRST CLASS';
    default:
      return method.toUpperCase();
  }
}

// CHECKPOINT 3, item 4's own admin half: CANCEL CLASS and CHANGE TIME,
// below the roster list in the same expanded card, and RESTORE CLASS on a
// canceled class that has not started. The database does everything that
// follows from each (credits, refunds, notifications, emails), so this screen
// only asks for the change and reads the class again.
function CancelRescheduleControls({
  sessionId,
  startAt,
  canceled,
  bookedCount,
  onChanged,
}: {
  sessionId: string;
  startAt: number;
  bookedCount: number;
  canceled: boolean;
  onChanged: () => void;
}) {
  const [rescheduling, setRescheduling] = useState(false);
  const [draftDate, setDraftDate] = useState(() => etDateStrFromStartAt(startAt));
  const [draftTime, setDraftTime] = useState(() => etTimeStrFromStartAt(startAt));
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const run = async (rpc: 'admin_cancel_class_session' | 'admin_restore_class_session') => {
    setBusy(true);
    setActionError(null);
    const { error } = await supabase.rpc(rpc, { p_session_id: sessionId });
    setBusy(false);
    if (error) {
      setActionError(error.message);
      return;
    }
    onChanged();
  };

  const confirmCancel = (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    const line =
      bookedCount === 0
        ? 'Nobody is booked on this class.'
        : `${bookedCount} ${bookedCount === 1 ? 'member is' : 'members are'} booked. They will be notified and refunded right away.`;
    showAlert('Cancel This Class?', line, [
      { text: 'KEEP IT', style: 'cancel' },
      { text: 'CANCEL CLASS', style: 'destructive', onPress: () => run('admin_cancel_class_session') },
    ]);
  };

  const confirmRestore = (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    showAlert(
      'Restore This Class?',
      'It goes back on the schedule and can be booked again. Members who lost their spot will be told. Nobody is booked or charged.',
      [
        { text: 'LEAVE IT CANCELED', style: 'cancel' },
        { text: 'RESTORE CLASS', onPress: () => run('admin_restore_class_session') },
      ]
    );
  };

  const errorLine = actionError ? (
    <Text style={styles.actionError} testID={`roster-action-error-${sessionId}`}>
      {actionError}
    </Text>
  ) : null;

  if (canceled) {
    return (
      <View style={styles.adminActions}>
        <View style={styles.canceledBadge} testID={`roster-canceled-${sessionId}`}>
          <Ionicons name="close-circle" size={14} color={colors.playingCardRed} />
          <Text style={styles.canceledBadgeText}>CLASS CANCELED</Text>
        </View>
        {startAt > Date.now() && (
          <View style={[styles.adminButtonRow, styles.restoreRow]}>
            <AppPressable
              style={[styles.adminButtonPrimary, busy && styles.disabled]}
              disabled={busy}
              onPress={confirmRestore}
              testID={`restore-class-${sessionId}`}
            >
              <Text style={styles.adminButtonPrimaryText}>RESTORE CLASS</Text>
            </AppPressable>
          </View>
        )}
        {errorLine}
      </View>
    );
  }

  const saveReschedule = async (e: { stopPropagation: () => void }) => {
    e.stopPropagation();
    const newDate = parseAdminDateStr(draftDate);
    const newTime = parseAdminTimeStrTo24h(draftTime);
    if (!newDate || !newTime) {
      setActionError('Enter the date as YYYY-MM-DD and the time as H:MM AM or H:MM PM.');
      return;
    }
    setBusy(true);
    setActionError(null);
    const { error } = await supabase.rpc('admin_reschedule_class_session', {
      p_session_id: sessionId,
      p_new_date: newDate,
      p_new_time: newTime,
    });
    setBusy(false);
    if (error) {
      setActionError(error.message);
      return;
    }
    setRescheduling(false);
    onChanged();
  };

  return (
    <View style={styles.adminActions}>
      {rescheduling ? (
        <View style={styles.rescheduleForm}>
          <Text style={styles.fieldHint}>DATE (YYYY-MM-DD)</Text>
          <TextInput
            value={draftDate}
            onChangeText={setDraftDate}
            style={styles.rescheduleInput}
            placeholder="2026-01-15"
            placeholderTextColor={colors.textMuted}
            testID={`reschedule-date-${sessionId}`}
          />
          <Text style={styles.fieldHint}>TIME (H:MM AM OR PM)</Text>
          <TextInput
            value={draftTime}
            onChangeText={setDraftTime}
            style={styles.rescheduleInput}
            placeholder="6:00 AM"
            placeholderTextColor={colors.textMuted}
            testID={`reschedule-time-${sessionId}`}
          />
          <View style={styles.adminButtonRow}>
            <AppPressable
              style={styles.adminButtonSecondary}
              onPress={(e) => {
                e.stopPropagation();
                setRescheduling(false);
                setActionError(null);
              }}
              testID={`reschedule-cancel-${sessionId}`}
            >
              <Text style={styles.adminButtonSecondaryText}>CANCEL</Text>
            </AppPressable>
            <AppPressable
              style={[styles.adminButtonPrimary, busy && styles.disabled]}
              disabled={busy}
              onPress={saveReschedule}
              testID={`reschedule-save-${sessionId}`}
            >
              <Text style={styles.adminButtonPrimaryText}>{busy ? 'SAVING...' : 'SAVE NEW TIME'}</Text>
            </AppPressable>
          </View>
        </View>
      ) : (
        <View style={styles.adminButtonRow}>
          <AppPressable
            style={[styles.adminButtonSecondary, busy && styles.disabled]}
            disabled={busy}
            onPress={(e) => {
              e.stopPropagation();
              setRescheduling(true);
            }}
            testID={`reschedule-open-${sessionId}`}
          >
            <Text style={styles.adminButtonSecondaryText}>CHANGE TIME</Text>
          </AppPressable>
          <AppPressable
            style={[styles.adminButtonDanger, busy && styles.disabled]}
            disabled={busy}
            onPress={confirmCancel}
            testID={`cancel-class-${sessionId}`}
          >
            <Text style={styles.adminButtonDangerText}>CANCEL CLASS</Text>
          </AppPressable>
        </View>
      )}
      {errorLine}
    </View>
  );
}

function ClassRosterCard({ sessionId, label, dateLabel, startAt, capacity, bookedCount }: {
  sessionId: string;
  label: string;
  dateLabel: string;
  startAt: number;
  capacity: number | null;
  bookedCount: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const [roster, setRoster] = useState<RosterRow[] | null>(null);
  const [canceled, setCanceled] = useState(false);
  const { refetch } = useClassBookingData();

  const loadRoster = () => {
    supabase
      .rpc('admin_class_roster', { p_session_id: sessionId })
      .then(({ data }) => setRoster((data as RosterRow[] | null) ?? []));
  };

  const loadCanceledStatus = () => {
    supabase
      .from('class_sessions')
      .select('canceled')
      .eq('id', sessionId)
      .maybeSingle()
      .then(({ data }) => setCanceled(!!(data as { canceled?: boolean } | null)?.canceled));
  };

  useEffect(() => {
    if (!expanded) return;
    loadRoster();
    loadCanceledStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expanded]);

  return (
    <AppPressable style={styles.classCard} onPress={() => setExpanded((v) => !v)} testID={`roster-class-${sessionId}`}>
      <View style={styles.classHeader}>
        <View style={{ flex: 1 }}>
          <Text style={styles.classDate}>{dateLabel.toUpperCase()}</Text>
          <Text style={styles.className}>{label}</Text>
        </View>
        <View style={styles.headcountBadge}>
          <Ionicons name="people" size={13} color={colors.white} />
          <Text style={styles.headcountText} testID={`roster-headcount-${sessionId}`}>
            {capacity !== null ? `${bookedCount}/${capacity}` : bookedCount}
          </Text>
        </View>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} style={{ marginLeft: 8 }} />
      </View>

      {expanded && (
        <View style={styles.expandedBody}>
          {roster === null ? (
            <Text style={styles.noBookers}>Loading...</Text>
          ) : roster.length === 0 ? (
            canceled ? null : <Text style={styles.noBookers}>No one booked yet.</Text>
          ) : (
            roster.map((r) => (
              <View key={r.booking_id} style={styles.bookerRow}>
                <Text style={styles.bookerName}>{r.display_name}</Text>
                <View style={styles.bookerBadges}>
                  {r.is_first_class && (
                    <View style={styles.firstClassBadge} testID={`first-class-tag-${r.display_name}`}>
                      <Text style={styles.firstClassBadgeText}>FIRST CLASS</Text>
                    </View>
                  )}
                  <View style={styles.planBadge}>
                    <Text style={styles.planBadgeText}>{paymentMethodLabel(r.payment_method)}</Text>
                  </View>
                </View>
              </View>
            ))
          )}
          <CancelRescheduleControls
            sessionId={sessionId}
            startAt={startAt}
            canceled={canceled}
            bookedCount={roster?.length ?? bookedCount}
            onChanged={() => {
              loadCanceledStatus();
              loadRoster();
              refetch();
            }}
          />
        </View>
      )}
    </AppPressable>
  );
}

function CapacityRow({ classKey, label }: { classKey: string; label: string }) {
  const { sessions, refetch } = useClassBookingData();
  const confirm = useSaveConfirmation();
  const [value, setValue] = useState<string | null>(null);

  useEffect(() => {
    if (value !== null) return;
    const session = sessions.find((s) => s.classKey === classKey);
    if (session) setValue(String(session.capacity ?? ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessions]);

  const save = async () => {
    const raw = (value ?? '').trim();
    const parsed = Number(raw);
    if (!raw || !Number.isFinite(parsed) || parsed <= 0 || !Number.isInteger(parsed)) {
      confirm.fail('Enter a whole number greater than 0.');
      return;
    }
    confirm.start();
    const { error } = await supabase.rpc('admin_update_template_capacity', { p_class_key: classKey, p_capacity: parsed });
    if (error) {
      confirm.fail(error.message);
    } else {
      // admin_update_template_capacity cascades to every not-yet-happened
      // session of this class_key server-side, but nothing about calling
      // it refetches ClassBookingContext's own session state on its own —
      // without this, the roster headcount badges just below keep showing
      // the OLD capacity until something else happens to refetch.
      await refetch();
      confirm.succeed();
    }
  };

  return (
    <View style={styles.capacityRow}>
      <Text style={styles.capacityLabel}>{label}</Text>
      <View style={styles.capacityControls}>
        <TextInput
          value={value ?? ''}
          onChangeText={(v) => setValue(v.replace(/[^0-9]/g, ''))}
          keyboardType="number-pad"
          style={styles.capacityInput}
          nativeID={`class-capacity-${classKey}`}
          aria-label={`Default capacity for ${label}`}
          testID={`class-capacity-input-${classKey}`}
        />
        <AppPressable style={styles.capacitySaveButton} onPress={save} testID={`class-capacity-save-${classKey}`}>
          <Text style={styles.capacitySaveButtonText}>SAVE</Text>
        </AppPressable>
      </View>
      <View style={styles.saveConfirmWrap}>
        <SaveConfirmation state={confirm.state} errorMessage={confirm.errorMessage} />
      </View>
    </View>
  );
}

function CapacityEditor() {
  return (
    <View>
      {CAPACITY_TEMPLATES.map((t) => (
        <CapacityRow key={t.classKey} classKey={t.classKey} label={t.label} />
      ))}
    </View>
  );
}

// FIX ROUND, item 9: CLASS ROSTER HISTORY — direct client-side REST reads
// against class_sessions ("anyone signed in reads class sessions", RLS
// `using (true)`) and class_bookings ("a member reads their own bookings,
// admin reads all"), no new RPC or migration needed at all. The existing
// admin_class_roster() RPC was built for a single UPCOMING session
// (booked-only, one class at a time) — this is a whole month's worth of
// classes at once, booked AND cancelled together, so a plain batched
// select is both simpler and avoids N round trips for N sessions.
type PastSessionRow = {
  id: string;
  start_at: string;
  class_name: string;
  class_type: string;
  capacity: number | null;
};

type PastBookingRow = {
  id: string;
  session_id: string;
  user_id: string;
  status: 'booked' | 'cancelled';
  payment_method: string;
  booked_at: string;
  cancelled_at: string | null;
  // A plain belongs-to FK embed (class_bookings.user_id -> profiles.id) —
  // PostgREST always serves this direction as a bare object or null, the
  // same "child embeds its one parent" shape this file's own sibling
  // context (ClassBookingContext's class_sessions embed) already handles
  // defensively — kept that same defensive either-shape typing here too.
  profiles: { display_name: string | null } | { display_name: string | null }[] | null;
};

type PastClass = {
  session: PastSessionRow;
  bookings: PastBookingRow[];
};

function monthLabelOf(year: number, month: number): string {
  return new Date(year, month, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }).toUpperCase();
}

function dateOnlyString(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function profileName(row: PastBookingRow): string {
  const p = Array.isArray(row.profiles) ? row.profiles[0] : row.profiles;
  return p?.display_name?.trim() || 'Member';
}

// The last 24 months, including the current one, newest first — far more
// than this app's own real class-booking history could ever need (classes
// only started being booked through the real server in migration_023),
// and harmless to offer past that: an empty month just shows "No classes."
function monthOptions(): { year: number; month: number }[] {
  const now = new Date();
  const options: { year: number; month: number }[] = [];
  for (let i = 0; i < 24; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    options.push({ year: d.getFullYear(), month: d.getMonth() });
  }
  return options;
}

function MonthYearPicker({
  year,
  month,
  onChange,
}: {
  year: number;
  month: number;
  onChange: (year: number, month: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const options = useMemo(monthOptions, []);

  return (
    <View style={styles.monthPickerWrap}>
      <AppPressable
        style={styles.monthPickerButton}
        onPress={() => setOpen((v) => !v)}
        testID="roster-month-picker-toggle"
      >
        <Text style={styles.monthPickerButtonText} testID="roster-month-picker-value">
          {monthLabelOf(year, month)}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.green} />
      </AppPressable>
      {open && (
        <ScrollView style={styles.monthPickerList} testID="roster-month-picker-list" nestedScrollEnabled>
          {options.map((o) => (
            <AppPressable
              key={`${o.year}-${o.month}`}
              style={styles.monthPickerOption}
              onPress={() => {
                onChange(o.year, o.month);
                setOpen(false);
              }}
              testID={`roster-month-option-${o.year}-${o.month}`}
            >
              <Text style={[styles.monthPickerOptionText, o.year === year && o.month === month && styles.monthPickerOptionTextActive]}>
                {monthLabelOf(o.year, o.month)}
              </Text>
            </AppPressable>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

// CHECKPOINT 8 TUNE UP 5, item 4 -- every class date/time this screen shows
// is computed from the session's own real start_at/startAt timestamp, with
// no timeZone set, so it rendered in whatever timezone the signed-in
// admin's own phone happened to be set to rather than always New Jersey
// time. All four calls below (this card, and ClassRosterCard's own label
// further down) now pass `timeZone: 'America/New_York'`, matching the
// exact output shape they already had.
function PastClassCard({ item }: { item: PastClass }) {
  const [expanded, setExpanded] = useState(false);
  const booked = item.bookings.filter((b) => b.status === 'booked');
  const cancelled = item.bookings.filter((b) => b.status === 'cancelled');

  return (
    <AppPressable style={styles.classCard} onPress={() => setExpanded((v) => !v)} testID={`past-class-${item.session.id}`}>
      <View style={styles.classHeader}>
        <View style={{ flex: 1 }}>
          <Text style={styles.classDate}>
            {new Date(item.session.start_at)
              .toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric' })
              .toUpperCase()}
          </Text>
          <Text style={styles.className}>
            {new Date(item.session.start_at).toLocaleTimeString('en-US', {
              timeZone: 'America/New_York',
              hour: 'numeric',
              minute: '2-digit',
              hour12: true,
            })}{' '}
            · {item.session.class_name} · {item.session.class_type}
          </Text>
        </View>
        <View style={styles.headcountBadge}>
          <Ionicons name="people" size={13} color={colors.white} />
          <Text style={styles.headcountText} testID={`past-headcount-${item.session.id}`}>
            {item.session.capacity !== null ? `${booked.length}/${item.session.capacity}` : booked.length}
          </Text>
        </View>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textMuted} style={{ marginLeft: 8 }} />
      </View>

      {expanded && (
        <View style={styles.expandedBody}>
          {item.bookings.length === 0 ? (
            <Text style={styles.noBookers}>No one booked this class.</Text>
          ) : (
            <>
              {booked.map((r) => (
                <View key={r.id} style={styles.bookerRow}>
                  <Text style={styles.bookerName}>{profileName(r)}</Text>
                  <View style={styles.bookerBadges}>
                    <View style={styles.planBadge}>
                      <Text style={styles.planBadgeText}>{paymentMethodLabel(r.payment_method)}</Text>
                    </View>
                  </View>
                </View>
              ))}
              {cancelled.map((r) => (
                <View key={r.id} style={styles.bookerRow}>
                  <Text style={[styles.bookerName, styles.bookerNameCancelled]}>{profileName(r)}</Text>
                  <View style={styles.bookerBadges}>
                    <View style={styles.cancelledBadge}>
                      <Text style={styles.cancelledBadgeText}>CANCELED</Text>
                    </View>
                  </View>
                </View>
              ))}
            </>
          )}
        </View>
      )}
    </AppPressable>
  );
}

function PastClassesView() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [classes, setClasses] = useState<PastClass[]>([]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const monthStart = new Date(year, month, 1);
    const monthEnd = new Date(year, month + 1, 1);
    (async () => {
      const { data: sessionRows, error: sessionsError } = await supabase
        .from('class_sessions')
        .select('id, start_at, class_name, class_type, capacity')
        .gte('session_date', dateOnlyString(monthStart))
        .lt('session_date', dateOnlyString(monthEnd))
        .order('start_at', { ascending: false });
      if (cancelled) return;
      if (sessionsError) {
        setError(isBackendUnavailableError(sessionsError) ? "Can't load past classes right now." : sessionsError.message);
        setLoading(false);
        return;
      }
      // "PAST shows every past class" — a class later in the selected
      // month that hasn't happened yet (relevant only when the current,
      // still-in-progress month is selected) isn't a past class yet.
      const pastSessions = ((sessionRows as PastSessionRow[] | null) ?? []).filter(
        (s) => new Date(s.start_at).getTime() < Date.now()
      );
      if (pastSessions.length === 0) {
        setClasses([]);
        setLoading(false);
        return;
      }
      const ids = pastSessions.map((s) => s.id);
      const { data: bookingRows, error: bookingsError } = await supabase
        .from('class_bookings')
        .select('id, session_id, user_id, status, payment_method, booked_at, cancelled_at, profiles(display_name)')
        .in('session_id', ids);
      if (cancelled) return;
      if (bookingsError) {
        setError(isBackendUnavailableError(bookingsError) ? "Can't load past classes right now." : bookingsError.message);
        setLoading(false);
        return;
      }
      const bySession = new Map<string, PastBookingRow[]>();
      for (const row of (bookingRows as PastBookingRow[] | null) ?? []) {
        const list = bySession.get(row.session_id) ?? [];
        list.push(row);
        bySession.set(row.session_id, list);
      }
      setClasses(pastSessions.map((session) => ({ session, bookings: bySession.get(session.id) ?? [] })));
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [year, month]);

  return (
    <View>
      <MonthYearPicker
        year={year}
        month={month}
        onChange={(y, m) => {
          setYear(y);
          setMonth(m);
        }}
      />
      {loading ? (
        <Text style={styles.noBookers}>Loading...</Text>
      ) : error ? (
        <Text style={styles.noBookers}>{error}</Text>
      ) : classes.length === 0 ? (
        <Text style={styles.noBookers}>No classes in this month.</Text>
      ) : (
        classes.map((item) => <PastClassCard key={item.session.id} item={item} />)
      )}
    </View>
  );
}

function PilatesRevenueCard() {
  const [summary, setSummary] = useState<{ bookings_count: number; gross_revenue_cents: number } | null>(null);
  const now = new Date();

  useEffect(() => {
    supabase
      .rpc('admin_pilates_month_summary', { p_year: now.getFullYear(), p_month: now.getMonth() + 1 })
      .then(({ data }) => {
        const row = (data as { bookings_count: number; gross_revenue_cents: number }[] | null)?.[0];
        setSummary(row ?? { bookings_count: 0, gross_revenue_cents: 0 });
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const monthLabel = now.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }).toUpperCase();

  return (
    <View style={styles.statRow}>
      <View style={styles.statCard}>
        <Text style={styles.statLabel}>BOOKINGS THIS MONTH</Text>
        <Text style={styles.statValue} testID="pilates-bookings-count">
          {summary ? summary.bookings_count : '—'}
        </Text>
      </View>
      <View style={styles.statCard}>
        <Text style={styles.statLabel}>GROSS REVENUE</Text>
        <Text style={styles.statValue} testID="pilates-gross-revenue">
          {summary ? `$${(summary.gross_revenue_cents / 100).toFixed(2)}` : '—'}
        </Text>
      </View>
      <Text style={styles.monthLabel}>{monthLabel}</Text>
    </View>
  );
}

export function AdminRosterScreen({ visible, onClose }: Props) {
  const { sessions, loading } = useClassBookingData();
  // FIX ROUND, item 9 — the class list grows UPCOMING/PAST tabs; the
  // PILATES REVENUE and CLASS CAPACITY sections above it are admin config
  // and stats, not roster history, so they stay visible regardless of
  // which tab is selected.
  const [rosterTab, setRosterTab] = useState<'upcoming' | 'past'>('upcoming');

  if (!visible) return null;

  const now = Date.now();
  const upcoming = sessions
    .filter((s) => s.startAt >= now - 60 * 60 * 1000 && s.startAt <= now + ROSTER_DAYS_AHEAD_MS)
    .sort((a, b) => a.startAt - b.startAt);

  return (
    <View style={styles.container}>
      <ModalHeader title="CLASS ROSTER" onBack={onClose} backTestID="close-admin-roster" />

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <AddClassForm />

        <Text style={styles.sectionHeading}>DOWNBEACH PILATES</Text>
        <PilatesRevenueCard />

        <Text style={[styles.sectionHeading, styles.sectionHeadingSpaced]}>CLASS CAPACITY</Text>
        <CapacityEditor />

        <View style={[styles.tabRow, styles.sectionHeadingSpaced]}>
          <AppPressable
            style={[styles.tab, rosterTab === 'upcoming' && styles.tabActive]}
            onPress={() => setRosterTab('upcoming')}
            testID="roster-tab-upcoming"
          >
            <Text style={[styles.tabText, rosterTab === 'upcoming' && styles.tabTextActive]}>UPCOMING</Text>
          </AppPressable>
          <AppPressable
            style={[styles.tab, rosterTab === 'past' && styles.tabActive]}
            onPress={() => setRosterTab('past')}
            testID="roster-tab-past"
          >
            <Text style={[styles.tabText, rosterTab === 'past' && styles.tabTextActive]}>PAST</Text>
          </AppPressable>
        </View>

        {rosterTab === 'upcoming' ? (
          loading ? (
            <Text style={styles.noBookers}>Loading...</Text>
          ) : upcoming.length === 0 ? (
            <Text style={styles.noBookers}>No classes scheduled in the next 7 days.</Text>
          ) : (
            upcoming.map((session) => (
              <ClassRosterCard
                key={session.id}
                sessionId={session.id}
                label={`${new Date(session.startAt).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: true })} · ${session.className} · ${session.classType}`}
                dateLabel={new Date(session.startAt).toLocaleDateString('en-US', { timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric' })}
                startAt={session.startAt}
                capacity={session.capacity}
                bookedCount={session.bookedCount}
              />
            ))
          )
        ) : (
          <PastClassesView />
        )}
      </ScrollView>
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
    paddingBottom: 40,
  },
  sectionHeading: {
    color: colors.green,
    fontFamily: fonts.headline,
    fontSize: 20,
    letterSpacing: 1,
    marginBottom: 12,
  },
  sectionHeadingSpaced: {
    marginTop: 24,
  },
  statRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    alignItems: 'center',
  },
  statCard: {
    flex: 1,
    minWidth: 120,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 12,
    padding: 14,
  },
  statLabel: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 10,
    letterSpacing: 0.6,
    marginBottom: 4,
  },
  statValue: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 22,
  },
  monthLabel: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 0.5,
  },
  capacityRow: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
  },
  capacityLabel: {
    color: colors.text,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 0.4,
    marginBottom: 8,
  },
  capacityControls: {
    flexDirection: 'row',
    gap: 10,
  },
  capacityInput: {
    flex: 1,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 15,
  },
  capacitySaveButton: {
    backgroundColor: colors.green,
    borderRadius: 8,
    paddingHorizontal: 16,
    justifyContent: 'center',
  },
  capacitySaveButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.8,
  },
  saveConfirmWrap: {
    minHeight: 20,
    marginTop: 6,
  },
  classCard: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
  },
  classHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  classDate: {
    color: colors.text,
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
  className: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 0.8,
    marginTop: 2,
  },
  headcountBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.green,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  headcountText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 13,
  },
  expandedBody: {
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.background,
  },
  noBookers: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
  },
  bookerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: colors.background,
  },
  bookerName: {
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
  },
  bookerBadges: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  firstClassBadge: {
    backgroundColor: colors.gold,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  firstClassBadgeText: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 10,
    letterSpacing: 0.5,
  },
  planBadge: {
    backgroundColor: colors.background,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  planBadgeText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 10,
    letterSpacing: 0.5,
  },
  bookerNameCancelled: {
    color: colors.textMuted,
    textDecorationLine: 'line-through',
  },
  cancelledBadge: {
    backgroundColor: colors.background,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  cancelledBadgeText: {
    color: colors.scoreboardRed,
    fontFamily: fonts.labelSemiBold,
    fontSize: 10,
    letterSpacing: 0.5,
  },
  tabRow: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: colors.hairline,
    borderRadius: 12,
    padding: 4,
    marginBottom: 16,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 10,
    borderRadius: 9,
  },
  tabActive: {
    backgroundColor: colors.green,
  },
  tabText: {
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.5,
  },
  tabTextActive: {
    color: colors.white,
  },
  monthPickerWrap: {
    marginBottom: 14,
  },
  monthPickerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  monthPickerButtonText: {
    color: colors.text,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 0.5,
  },
  monthPickerList: {
    marginTop: 6,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 10,
    maxHeight: 260,
    overflow: 'hidden',
  },
  monthPickerOption: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderTopWidth: 1,
    borderTopColor: colors.background,
  },
  monthPickerOptionText: {
    color: colors.textMuted,
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
  },
  monthPickerOptionTextActive: {
    color: colors.green,
    fontFamily: fonts.bodyBold,
  },
  canceledBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
  },
  canceledBadgeText: {
    color: colors.playingCardRed,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.5,
  },
  adminActions: {
    marginTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.background,
    paddingTop: 12,
  },
  adminButtonRow: {
    flexDirection: 'row',
    gap: 10,
  },
  restoreRow: {
    marginTop: 12,
  },
  adminButtonSecondary: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.green,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  adminButtonSecondaryText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.5,
  },
  adminButtonPrimary: {
    flex: 1,
    backgroundColor: colors.green,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  adminButtonPrimaryText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.5,
  },
  adminButtonDanger: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.playingCardRed,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  adminButtonDangerText: {
    color: colors.playingCardRed,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.5,
  },
  disabled: {
    opacity: 0.6,
  },
  rescheduleForm: {
    gap: 6,
  },
  fieldHint: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 10,
    letterSpacing: 0.5,
    marginTop: 6,
  },
  rescheduleInput: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 13,
  },
  actionError: {
    color: colors.playingCardRed,
    fontFamily: fonts.bodyMedium,
    fontSize: 12,
    marginTop: 8,
  },
});
