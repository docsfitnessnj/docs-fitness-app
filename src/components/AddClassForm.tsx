import React, { useState } from 'react';
import { Keyboard, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from './AppPressable';
import { useClassBookingData } from '../context/ClassBookingContext';
import { showAlert } from '../lib/alert';
import { preventBlurOnPress } from '../lib/preventBlurOnPress';
import { isBackendUnavailableError, supabase } from '../lib/supabaseClient';
import { colors, fonts } from '../theme';

// The four types the database allows.
const CLASS_TYPES = ['Kettlebell Strength', 'Kettlebell Cardio', 'Hybrid', 'Group Mat Pilates'];
const PILATES = 'Group Mat Pilates';
const DEFAULT_CAPACITY = '50';

const pad2 = (n: number) => String(n).padStart(2, '0');

// 1/15/2027, or null for a day that does not exist.
function parseDate(text: string): Date | null {
  const m = text.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const [month, day, year] = m.slice(1).map(Number);
  const date = new Date(year, month - 1, day);
  return date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

// 7:30 AM, 7:30am or 7 AM.
function parseTime(text: string): { hour: number; minute: number } | null {
  const m = text.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*([ap])m$/i);
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2] ?? 0);
  if (hour < 1 || hour > 12 || minute > 59) return null;
  return { hour: (hour % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0), minute };
}

// Doc adds a class that happens only once. The server checks he is an admin,
// and checks everything typed here again.
export function AddClassForm() {
  const { refetch } = useClassBookingData();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState(CLASS_TYPES[0]);
  const [dateText, setDateText] = useState('');
  const [timeText, setTimeText] = useState('');
  const [capacity, setCapacity] = useState(DEFAULT_CAPACITY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);

  // What was wrong goes away as soon as Doc starts fixing it.
  const typing = (set: (text: string) => void) => (text: string) => {
    setError(null);
    set(text);
  };

  const close = () => {
    setOpen(false);
    setName('');
    setType(CLASS_TYPES[0]);
    setDateText('');
    setTimeText('');
    setCapacity(DEFAULT_CAPACITY);
    setError(null);
  };

  const submit = () => {
    Keyboard.dismiss();
    const className = name.trim();
    const date = parseDate(dateText);
    const time = parseTime(timeText);
    const spots = /^\d+$/.test(capacity.trim()) ? Number(capacity) : 0;
    const problem = !className
      ? 'Enter a class name.'
      : !date
        ? 'Enter the date like 1/15/2027.'
        : !time
          ? 'Enter the start time like 7:30 AM.'
          : type !== PILATES && (spots < 1 || spots > 500)
            ? 'Capacity must be a number from 1 to 500.'
            : null;
    setError(problem);
    if (problem || !date || !time) return;

    const day = date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    const clock = `${time.hour % 12 || 12}:${pad2(time.minute)} ${time.hour < 12 ? 'AM' : 'PM'}`;
    const spotsLine = type === PILATES ? 'No limit on spots' : `${spots} ${spots === 1 ? 'spot' : 'spots'}`;

    const add = async () => {
      setBusy(true);
      const { error: rpcError } = await supabase.rpc('admin_add_one_time_class', {
        p_class_name: className,
        p_class_type: type,
        p_date: `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`,
        p_start_time: `${pad2(time.hour)}:${pad2(time.minute)}:00`,
        p_capacity: type === PILATES ? null : spots,
      });
      if (rpcError) {
        setBusy(false);
        setError(
          isBackendUnavailableError(rpcError)
            ? "Couldn't reach the server. Check your connection and try again."
            : rpcError.message.replace(/^[A-Z_]+: /, '')
        );
        return;
      }
      await refetch();
      setBusy(false);
      close();
      setAdded(`${className} is on the schedule for ${day} at ${clock}.`);
    };

    showAlert('Add This Class?', `${className}\n${type}\n${day} at ${clock}\n${spotsLine}`, [
      { text: 'NOT YET', style: 'cancel' },
      { text: 'ADD CLASS', onPress: add },
    ]);
  };

  if (!open) {
    return (
      <View style={styles.closed}>
        <AppPressable
          style={styles.button}
          onPress={() => {
            setAdded(null);
            setOpen(true);
          }}
          testID="add-class-open"
        >
          <Ionicons name="add" size={20} color={colors.white} />
          <Text style={styles.buttonText}>ADD A CLASS</Text>
        </AppPressable>
        {!!added && (
          <Text style={styles.added} testID="add-class-done">
            {added}
          </Text>
        )}
      </View>
    );
  }

  return (
    <View style={styles.form} testID="add-class-form">
      <Text style={styles.heading}>ADD A CLASS</Text>
      <Text style={styles.note}>It happens once and never repeats.</Text>

      <Text style={styles.label}>CLASS NAME</Text>
      <TextInput
        value={name}
        onChangeText={typing(setName)}
        maxLength={60}
        style={styles.input}
        placeholder="New Year's Day Kickoff"
        placeholderTextColor={colors.textMuted}
        testID="add-class-name"
      />

      <Text style={styles.label}>CLASS TYPE</Text>
      <View style={styles.types}>
        {CLASS_TYPES.map((t) => (
          <AppPressable
            key={t}
            style={[styles.type, t === type && styles.typeOn]}
            onPress={() => setType(t)}
            accessibilityRole="button"
            accessibilityState={{ selected: t === type }}
            testID={`add-class-type-${t.replace(/ /g, '')}`}
          >
            <Text style={[styles.typeText, t === type && styles.typeTextOn]}>{t}</Text>
          </AppPressable>
        ))}
      </View>

      <View style={styles.row}>
        <View style={styles.half}>
          <Text style={styles.label}>DATE</Text>
          <TextInput
            value={dateText}
            onChangeText={typing(setDateText)}
            style={styles.input}
            placeholder="1/15/2027"
            placeholderTextColor={colors.textMuted}
            testID="add-class-date"
          />
        </View>
        <View style={styles.half}>
          <Text style={styles.label}>START TIME</Text>
          <TextInput
            value={timeText}
            onChangeText={typing(setTimeText)}
            style={styles.input}
            placeholder="7:30 AM"
            placeholderTextColor={colors.textMuted}
            testID="add-class-time"
          />
        </View>
      </View>

      {type === PILATES ? (
        <Text style={styles.note} testID="add-class-pilates-note">
          Pilates is $20 for everyone, with no limit on spots.
        </Text>
      ) : (
        <>
          <Text style={styles.label}>CAPACITY</Text>
          <TextInput
            value={capacity}
            onChangeText={typing(setCapacity)}
            keyboardType="number-pad"
            style={styles.input}
            testID="add-class-capacity"
          />
        </>
      )}

      {!!error && (
        <Text style={styles.error} testID="add-class-error">
          {error}
        </Text>
      )}

      <View style={[styles.row, styles.actions]}>
        <AppPressable
          {...preventBlurOnPress}
          style={[styles.button, styles.cancel, styles.half]}
          onPress={() => {
            Keyboard.dismiss();
            close();
          }}
          disabled={busy}
          testID="add-class-cancel"
        >
          <Text style={[styles.buttonText, styles.cancelText]}>CANCEL</Text>
        </AppPressable>
        <AppPressable
          {...preventBlurOnPress}
          style={[styles.button, styles.half, busy && styles.busy]}
          onPress={submit}
          disabled={busy}
          testID="add-class-submit"
        >
          <Text style={styles.buttonText}>{busy ? 'ADDING...' : 'ADD CLASS'}</Text>
        </AppPressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  closed: {
    marginBottom: 24,
  },
  button: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: colors.green,
    backgroundColor: colors.green,
  },
  buttonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 15,
    letterSpacing: 1,
  },
  cancel: {
    backgroundColor: colors.card,
  },
  cancelText: {
    color: colors.green,
  },
  busy: {
    opacity: 0.6,
  },
  added: {
    color: colors.green,
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 10,
  },
  form: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    padding: 16,
    marginBottom: 24,
  },
  heading: {
    color: colors.green,
    fontFamily: fonts.headline,
    fontSize: 24,
    letterSpacing: 0.5,
  },
  note: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 14,
    marginTop: 2,
  },
  label: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 0.8,
    marginTop: 14,
    marginBottom: 5,
  },
  input: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 16,
  },
  types: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  type: {
    flexGrow: 1,
    flexBasis: '45%',
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.background,
    paddingHorizontal: 6,
  },
  typeOn: {
    backgroundColor: colors.green,
    borderColor: colors.green,
  },
  typeText: {
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
    textAlign: 'center',
  },
  typeTextOn: {
    color: colors.white,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  actions: {
    marginTop: 18,
  },
  half: {
    flex: 1,
    minWidth: 0,
  },
  error: {
    color: colors.playingCardRed,
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
    marginTop: 12,
  },
});
