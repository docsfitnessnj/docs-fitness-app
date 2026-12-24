import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppPressable } from './AppPressable';
import { AttemptThumbnail } from './AttemptThumbnail';
import { MentionText } from './MentionText';
import { Attempt, formatLogSummary } from '../context/WorkoutLogContext';
import { formatHistoryDate } from '../lib/historyDateFormat';
import { formatWeek } from '../lib/workoutWeek';
import { colors, fonts } from '../theme';

const LINES = 3;
// About what three lines hold beside the thumbnail on the smallest phone.
const isLong = (notes: string, besideMedia: boolean) =>
  notes.length > (besideMedia ? 84 : 120) || notes.split('\n').length > LINES;

// What the member did the last time they logged this same workout or card, so
// they know what they are trying to beat.
export function LastTimeBox({ attempt, onEdit }: { attempt: Attempt; onEdit?: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [attempt.id]);
  const notes = attempt.log.notes.trim();
  const results = formatLogSummary(attempt.log);

  return (
    <View style={styles.box} testID="log-results-last-time">
      <View style={styles.header}>
        <Text style={styles.label}>LAST TIME</Text>
        <Text style={styles.date} testID="last-time-date">{formatHistoryDate(attempt.completedAt)}</Text>
      </View>
      <Text style={styles.week} testID="last-time-week">{formatWeek(attempt.week)}</Text>
      <View style={styles.row}>
        <View style={styles.text}>
          {!!results && <Text style={styles.results}>{results}</Text>}
          <Text style={[styles.notes, !notes && styles.quiet]} numberOfLines={open ? undefined : LINES} testID="last-time-notes">
            {notes ? <MentionText text={notes} /> : 'No notes'}
          </Text>
        </View>
        {attempt.log.media && <AttemptThumbnail media={attempt.log.media} size={64} testID="last-time-media" />}
      </View>
      {isLong(notes, !!attempt.log.media) && (
        <AppPressable onPress={() => setOpen((o) => !o)} style={styles.link} hitSlop={8} testID="last-time-toggle">
          <Text style={styles.linkText}>{open ? 'SHOW LESS' : 'SHOW MORE'}</Text>
        </AppPressable>
      )}
      {onEdit && (
        <AppPressable onPress={onEdit} style={styles.link} hitSlop={8} testID="last-time-edit">
          <Text style={styles.linkText}>EDIT THIS ONE INSTEAD</Text>
        </AppPressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: '#FDF8E7',
    borderLeftWidth: 3,
    borderLeftColor: colors.gold,
    borderRadius: 8,
    padding: 12,
    marginBottom: 20,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  label: {
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  date: {
    color: colors.green,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 0.8,
  },
  week: {
    alignSelf: 'flex-end',
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 0.8,
    marginTop: 2,
    marginBottom: 6,
  },
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  text: {
    flex: 1,
  },
  results: {
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
    lineHeight: 21,
  },
  notes: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
  },
  quiet: {
    color: colors.textMuted,
  },
  link: {
    alignSelf: 'flex-start',
    marginTop: 8,
  },
  linkText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.8,
  },
});
