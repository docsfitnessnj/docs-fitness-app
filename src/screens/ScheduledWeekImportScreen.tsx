import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppPressable } from '../components/AppPressable';
import { ModalHeader } from '../components/ModalHeader';
import { SCORING_TYPE_LABELS } from '../context/ContentLibraryContext';
import { useScheduledContent } from '../context/ScheduledContentContext';
import { buildImportPreview, ImportPreview, ParsedWeekPreview } from '../lib/scheduledWeekParser';
import { colors, fonts } from '../theme';

type Props = {
  onBack: () => void;
  onImported: () => void;
};

const DAYS = [
  ['mon', 'MONDAY'],
  ['tue', 'TUESDAY'],
  ['wed', 'WEDNESDAY · COW'],
  ['thu', 'THURSDAY'],
  ['fri', 'FRIDAY'],
] as const;

type PreviewRow = { day: string; name: string; format: string; moves: string[] };

// The week as it will be saved, Monday to Friday.
function rowsOf(week: ParsedWeekPreview): PreviewRow[] {
  return DAYS.flatMap(([key, day]): PreviewRow[] => {
    if (key === 'wed') {
      if (!week.cow) return [];
      const moves = (week.cow.theWork ?? '').split('\n').filter((l) => l.trim());
      return [{ day, name: week.cow.name, format: week.cowFormat || SCORING_TYPE_LABELS[week.cow.scoringType], moves }];
    }
    const wod = week.wods.find((w) => w.dayOfWeek === key);
    return wod ? [{ day, name: wod.name, format: wod.format, moves: wod.movements }] : [];
  });
}

// Weeks go out the Sunday before at 6:00pm Eastern, worked out by the server.
// This only warns that a new week's time has already gone by.
function alreadyDue(weekStartDate: number): boolean {
  return Date.now() >= weekStartDate - 6 * 60 * 60 * 1000;
}

function pickSpreadsheetFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv';
    input.style.display = 'none';
    input.setAttribute('data-testid', 'scheduled-import-file-input');
    document.body.appendChild(input);
    const finish = (file: File | null) => {
      input.remove();
      resolve(file);
    };
    input.addEventListener('change', () => finish(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => finish(null), { once: true });
    input.click();
  });
}

function weekLabel(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

export function ScheduledWeekImportScreen({ onBack, onImported }: Props) {
  const { weeks: existingWeeks, importWeeks } = useScheduledContent();
  const [fileName, setFileName] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [importing, setImporting] = useState(false);
  // Round 71: importWeeks() now throws a real, specific message the instant
  // any write fails — never silently succeeds, never leaves the admin
  // guessing which week or which piece. Shown in the same red problems-box
  // styling the preview already uses for a parse problem, so a real import
  // failure reads with the same weight as everything else on this screen
  // that means "something needs your attention."
  const [importError, setImportError] = useState<string | null>(null);

  const existingDates = new Set(existingWeeks.map((w) => w.weekStartDate));

  const handleChooseFile = async () => {
    const file = await pickSpreadsheetFile();
    if (!file) return;
    setFileName(file.name);
    const bytes = await file.arrayBuffer();
    setImportError(null);
    setPreview(buildImportPreview(bytes));
  };

  const handleImport = async () => {
    if (!preview) return;
    setImporting(true);
    setImportError(null);
    try {
      await importWeeks(
        preview.weeks.map((w) => ({
          weekStartDate: w.weekStartDate,
          wods: w.wods,
          cow: w.cow,
          mode: 'replace' as const,
        }))
      );
      onImported();
    } catch (e) {
      setImportError((e as Error)?.message ?? "Couldn't save. Try again.");
    } finally {
      setImporting(false);
    }
  };

  const blocked = importing || !preview || preview.weeks.length === 0 || preview.globalProblems.length > 0;

  return (
    <View style={styles.container}>
      <ModalHeader title="IMPORT WEEKS" onBack={onBack} backTestID="scheduled-import-back" />
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Text style={styles.intro}>
          Pick your programming spreadsheet. Every week in it shows here first, and nothing is saved until you tap SAVE
          ALL WEEKS. Each week goes out the Sunday before at 6:00 PM.
        </Text>

        <AppPressable style={styles.chooseButton} onPress={handleChooseFile} testID="scheduled-import-choose-file">
          <Ionicons name="document-attach-outline" size={16} color={colors.green} />
          <Text style={styles.chooseButtonText}>{fileName ?? 'CHOOSE FILE'}</Text>
        </AppPressable>

        {preview && (
          <View style={styles.results}>
            {preview.globalProblems.length > 0 && (
              <View style={styles.globalProblemsBox} testID="scheduled-import-global-problems">
                {preview.globalProblems.map((p, i) => (
                  <Text key={i} style={styles.problemText}>
                    {p}
                  </Text>
                ))}
              </View>
            )}

            <Text style={styles.summary} testID="scheduled-import-summary">
              {preview.weeks.length} week{preview.weeks.length === 1 ? '' : 's'} found
            </Text>

            {preview.weeks.map((w) => {
              const replaces = existingDates.has(w.weekStartDate);
              return (
                <View key={w.weekStartDate} style={styles.weekCard} testID={`scheduled-import-week-${w.weekStartDate}`}>
                  <View style={styles.weekHeader}>
                    <Text style={styles.weekTitle}>WEEK OF {weekLabel(w.weekStartDate).toUpperCase()}</Text>
                    {replaces && <Text style={styles.replaceTag}>WILL REPLACE</Text>}
                  </View>
                  {replaces && (
                    <Text style={styles.weekNote}>Everything on the schedule for this week is swapped for what is below.</Text>
                  )}
                  {!replaces && alreadyDue(w.weekStartDate) && (
                    <Text style={styles.weekNote}>This week has already started, so members get it as soon as you save.</Text>
                  )}

                  {rowsOf(w).map((row) => (
                    <View key={row.day} style={styles.dayRow}>
                      <Text style={[styles.dayLabel, row.day.endsWith('COW') && styles.dayLabelCow]}>{row.day}</Text>
                      <Text style={styles.dayName}>{row.name}</Text>
                      {!!row.format && <Text style={styles.dayFormat}>{row.format}</Text>}
                      {row.moves.slice(0, 2).map((move, i) => (
                        <Text key={i} style={styles.dayMove}>
                          {move}
                        </Text>
                      ))}
                      {row.moves.length > 2 && <Text style={styles.dayMore}>and {row.moves.length - 2} more</Text>}
                    </View>
                  ))}

                  {w.problems.map((p, i) => (
                    <View key={i} style={styles.problemRow}>
                      <Ionicons name="warning-outline" size={13} color={colors.scoreboardRed} />
                      <Text style={styles.problemText}>{p}</Text>
                    </View>
                  ))}
                </View>
              );
            })}

            {preview.notices?.map((n, i) => (
              <Text key={i} style={styles.weekNote}>
                {n}
              </Text>
            ))}

            {/* A week that could not be read stops the save, so a file is never
                half saved without Doc noticing. */}
            <AppPressable
              style={[styles.importButton, blocked && styles.importButtonDisabled]}
              disabled={blocked}
              onPress={handleImport}
              testID="scheduled-import-confirm"
            >
              <Text style={styles.importButtonText}>{importing ? 'SAVING' : 'SAVE ALL WEEKS'}</Text>
            </AppPressable>
            <AppPressable style={styles.cancelButton} disabled={importing} onPress={onBack} testID="scheduled-import-cancel">
              <Text style={styles.cancelButtonText}>CANCEL</Text>
            </AppPressable>

            {preview.globalProblems.length > 0 && (
              <Text style={styles.blockedNote} testID="scheduled-import-blocked-note">
                Fix the problem{preview.globalProblems.length === 1 ? '' : 's'} above in the file, then choose it again.
              </Text>
            )}

            {importError && (
              <View style={[styles.globalProblemsBox, styles.importErrorBox]} testID="scheduled-import-error">
                <Text style={styles.problemText}>{importError}</Text>
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  body: {
    paddingHorizontal: 20,
    paddingBottom: 48,
  },
  intro: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 16,
  },
  chooseButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1.5,
    borderColor: colors.green,
    borderRadius: 10,
    paddingVertical: 14,
  },
  chooseButtonText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  results: {
    marginTop: 20,
  },
  importErrorBox: {
    marginTop: 12,
    marginBottom: 0,
  },
  globalProblemsBox: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.scoreboardRed,
    borderRadius: 10,
    padding: 12,
    marginBottom: 16,
  },
  summary: {
    color: colors.text,
    fontFamily: fonts.bodyBold,
    fontSize: 14,
    marginBottom: 12,
  },
  weekCard: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 10,
    padding: 14,
    marginBottom: 10,
  },
  weekHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  weekTitle: {
    flex: 1,
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 0.8,
  },
  replaceTag: {
    backgroundColor: colors.goldBright,
    color: colors.greenDeep,
    fontFamily: fonts.labelBold,
    fontSize: 11,
    letterSpacing: 0.8,
    borderRadius: 6,
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  weekNote: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 6,
  },
  dayRow: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
  },
  dayLabel: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 1,
  },
  dayLabelCow: {
    color: colors.goldDeep,
  },
  dayName: {
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
    marginTop: 1,
  },
  dayFormat: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 13,
    marginTop: 2,
  },
  dayMove: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
  },
  dayMore: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12,
    marginTop: 2,
  },
  problemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    marginTop: 6,
  },
  problemText: {
    color: colors.scoreboardRed,
    fontFamily: fonts.body,
    fontSize: 12,
    flex: 1,
  },
  importButton: {
    backgroundColor: colors.green,
    borderRadius: 10,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 8,
  },
  cancelButton: {
    alignItems: 'center',
    paddingVertical: 15,
  },
  cancelButtonText: {
    color: colors.textMuted,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  importButtonDisabled: {
    opacity: 0.4,
  },
  importButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  blockedNote: {
    color: colors.scoreboardRed,
    fontFamily: fonts.body,
    fontSize: 12,
    textAlign: 'center',
    marginTop: 8,
  },
});
