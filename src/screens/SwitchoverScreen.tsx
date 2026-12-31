import React, { memo, useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ModalHeader } from '../components/ModalHeader';
import { BackendErrorNotice } from '../components/BackendErrorNotice';
import { MediaLoadingOverlay } from '../components/MediaLoadingOverlay';
import { MemberSearchScreen } from './MemberSearchScreen';
import { showAlert } from '../lib/alert';
import { preventBlurOnPress } from '../lib/preventBlurOnPress';
import { buildSwitchoverPreview, SwitchoverImportPreview } from '../lib/switchoverParser';
import { SwitchoverRow, useSwitchoverList } from '../lib/useSwitchoverList';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
};

function pickCsvFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.csv,text/csv,text/plain';
    input.style.display = 'none';
    input.setAttribute('data-testid', 'switchover-file-input');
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

function statusLabel(status: SwitchoverRow['signupStatus']): string {
  switch (status) {
    case 'done':
      return 'DONE';
    case 'signed_up':
      return 'SIGNED UP';
    default:
      return 'NOT SIGNED UP';
  }
}

function statusColor(status: SwitchoverRow['signupStatus']): string {
  switch (status) {
    case 'done':
      return colors.green;
    case 'signed_up':
      return colors.gold;
    default:
      return colors.textMuted;
  }
}

function formatDate(iso: string | null): string {
  if (!iso) return '';
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function discountLabel(discount: SwitchoverRow['discount']): string | null {
  if (discount === 'family') return 'FAMILY DISCOUNT';
  if (discount === 'hybrid') return 'HYBRID DISCOUNT';
  return null;
}

const SECTIONS: { type: SwitchoverRow['type']; title: string }[] = [
  { type: 'monthly', title: 'MONTHLY UNLIMITED' },
  { type: 'class_pack', title: '10 CLASS PACK' },
];

function doneOf(rows: SwitchoverRow[]): string {
  return `${rows.filter((r) => r.done).length} of ${rows.length}`;
}

function matchesSearch(row: SwitchoverRow, search: string): boolean {
  return row.name.toLowerCase().includes(search) || row.email.toLowerCase().includes(search);
}

// Everyone still to do first, then everyone done, each by name.
function pendingFirst(a: SwitchoverRow, b: SwitchoverRow): number {
  return Number(a.done) - Number(b.done) || a.name.localeCompare(b.name);
}

// Doc's own tick: he has cancelled this person's old Somble plan. It has
// nothing to do with the status badge, which the app sets by itself.
function SombleButton({ row, onSetCancelled }: { row: SwitchoverRow; onSetCancelled: (rowId: string, cancelled: boolean) => void }) {
  const cancelled = !!row.sombleCancelledAt;
  const scale = useRef(new Animated.Value(1)).current;
  const press = () => {
    scale.setValue(0.92);
    Animated.spring(scale, { toValue: 1, friction: 4, tension: 180, useNativeDriver: true }).start();
    onSetCancelled(row.id, !cancelled);
  };
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable
        style={({ pressed }) => [styles.sombleButton, cancelled && styles.sombleButtonDone, pressed && styles.sombleButtonPressed]}
        onPress={press}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: cancelled }}
        aria-checked={cancelled}
        testID={`switchover-somble-${row.id}`}
        {...preventBlurOnPress}
      >
        {cancelled && <Ionicons name="checkmark-circle" size={18} color={colors.white} />}
        <Text style={[styles.sombleButtonText, cancelled && styles.sombleButtonTextDone]}>
          {cancelled ? 'SOMBLE CANCELLED' : 'CANCEL SOMBLE'}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

type RowProps = {
  row: SwitchoverRow;
  onLink: (rowId: string) => void;
  onSetCancelled: (rowId: string, cancelled: boolean) => void;
};

const SwitchoverListRow = memo(function SwitchoverListRow({ row, onLink, onSetCancelled }: RowProps) {
  return (
    <View style={styles.row} testID={`switchover-row-${row.id}`}>
      <View style={styles.rowHeader}>
        <Text style={styles.rowName} numberOfLines={1}>
          {row.name}
        </Text>
        <View style={[styles.statusTag, { borderColor: statusColor(row.signupStatus) }]}>
          <Text style={[styles.statusTagText, { color: statusColor(row.signupStatus) }]} testID={`switchover-status-${row.id}`}>
            {statusLabel(row.signupStatus)}
          </Text>
        </View>
      </View>
      <Text style={styles.rowEmail} numberOfLines={1}>
        {row.email}
      </Text>
      <Text style={styles.rowMeta}>
        {row.type === 'monthly'
          ? `MONTHLY · PAID THROUGH ${formatDate(row.paidThrough)}${discountLabel(row.discount) ? ` · ${discountLabel(row.discount)}` : ''}`
          : `CLASS PACK · ${row.credits ?? 0} CREDITS`}
      </Text>
      {row.linkedDisplayName && <Text style={styles.rowLinked}>Linked to {row.linkedDisplayName}</Text>}
      {!row.done && (
        <Pressable style={styles.linkButton} onPress={() => onLink(row.id)} {...preventBlurOnPress} testID={`switchover-link-${row.id}`}>
          <Text style={styles.linkButtonText}>LINK TO MEMBER</Text>
        </Pressable>
      )}
      <SombleButton row={row} onSetCancelled={onSetCancelled} />
    </View>
  );
});

// Doc's own tool for the SOMBLE SWITCHOVER ROUND -- the admin screen behind
// the hamburger drawer's own SWITCHOVER row. Upload or paste a CSV, review
// the real preview before anything saves, and link a row to a specific
// member by hand for anyone who signed up with a different email than
// Somble has on file. The real matching/granting/charging mechanism itself
// lives entirely server-side (migration_053, create-checkout,
// stripe-webhook) -- this screen only ever shows what already happened
// and lets Doc fix a mismatched email.
export function SwitchoverScreen({ visible, onClose }: Props) {
  const { rows, loading, error, replacePending, linkMember, setSombleCancelled } = useSwitchoverList(visible);
  const [pasteText, setPasteText] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [preview, setPreview] = useState<SwitchoverImportPreview | null>(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [linkingRowId, setLinkingRowId] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');

  // The same function every time, so a tap redraws only the row it was on.
  const setCancelled = useCallback(
    async (rowId: string, cancelled: boolean) => {
      const result = await setSombleCancelled(rowId, cancelled);
      if (result.error) showAlert("Couldn't Save That", result.error);
    },
    [setSombleCancelled]
  );

  if (!visible) return null;

  if (linkingRowId) {
    const row = rows.find((r) => r.id === linkingRowId);
    return (
      <MemberSearchScreen
        visible
        title="LINK TO MEMBER"
        onBack={() => setLinkingRowId(null)}
        onSelect={async (memberId) => {
          setLinkError(null);
          const result = await linkMember(linkingRowId, memberId);
          if (result.error) setLinkError(result.error);
          setLinkingRowId(null);
        }}
      />
    );
  }

  const handleChooseFile = async () => {
    const file = await pickCsvFile();
    if (!file) return;
    setFileName(file.name);
    const text = await file.text();
    setPreview(buildSwitchoverPreview(text));
  };

  const handleLoadPasted = () => {
    if (!pasteText.trim()) return;
    setFileName(null);
    setPreview(buildSwitchoverPreview(pasteText));
  };

  const handleConfirmImport = async () => {
    if (!preview) return;
    setImporting(true);
    setImportError(null);
    const result = await replacePending(preview.rows);
    setImporting(false);
    if (result.error) {
      setImportError(result.error);
      return;
    }
    setPreview(null);
    setFileName(null);
    setPasteText('');
  };

  const pendingRows = preview?.rows ?? [];
  const sections = SECTIONS.map((s) => ({ ...s, rows: rows.filter((r) => r.type === s.type).sort(pendingFirst) }));
  const search = searchText.trim().toLowerCase();
  const noMatches = search !== '' && !rows.some((r) => matchesSearch(r, search));

  return (
    <View style={styles.container}>
      <ModalHeader title="SWITCHOVER" onBack={onClose} backTestID="close-switchover" />
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Text style={styles.intro}>
          Upload or paste a CSV with these columns: email, name, type (monthly or class_pack), paid_through (date,
          monthly only), discount (none, family, or hybrid, monthly only), credits (class_pack only). Re uploading
          replaces any row that isn't done yet.
        </Text>

        <Pressable style={styles.chooseButton} onPress={handleChooseFile} testID="switchover-choose-file">
          <Ionicons name="document-attach-outline" size={16} color={colors.green} />
          <Text style={styles.chooseButtonText}>{fileName ?? 'CHOOSE FILE'}</Text>
        </Pressable>

        <Text style={styles.pasteLabel}>OR PASTE CSV</Text>
        <TextInput
          style={styles.pasteInput}
          value={pasteText}
          onChangeText={setPasteText}
          placeholder="email,name,type,paid_through,discount,credits"
          placeholderTextColor={colors.textMuted}
          multiline
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          testID="switchover-paste-input"
        />
        <Pressable style={styles.loadButton} onPress={handleLoadPasted} testID="switchover-load-pasted">
          <Text style={styles.loadButtonText}>LOAD PASTED CSV</Text>
        </Pressable>

        {preview && (
          <View style={styles.previewBox} testID="switchover-preview">
            {preview.problems.length > 0 && (
              <View style={styles.problemsBox} testID="switchover-preview-problems">
                {preview.problems.map((p, i) => (
                  <Text key={i} style={styles.problemText}>
                    {p}
                  </Text>
                ))}
              </View>
            )}
            <Text style={styles.previewSummary}>
              {pendingRows.length} row{pendingRows.length === 1 ? '' : 's'} ready to import
            </Text>
            {importError && <Text style={styles.importErrorText}>{importError}</Text>}
            <Pressable
              style={styles.confirmButton}
              onPress={handleConfirmImport}
              disabled={importing || pendingRows.length === 0}
              testID="switchover-confirm-import"
            >
              {importing ? <ActivityIndicator color={colors.white} /> : <Text style={styles.confirmButtonText}>CONFIRM IMPORT</Text>}
            </Pressable>
          </View>
        )}

        {linkError && <Text style={styles.importErrorText}>{linkError}</Text>}

        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            value={searchText}
            onChangeText={setSearchText}
            placeholder="Search by name or email"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            testID="switchover-search"
          />
          {searchText !== '' && (
            <Pressable
              style={styles.searchClear}
              onPress={() => setSearchText('')}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              testID="switchover-search-clear"
              {...preventBlurOnPress}
            >
              <Ionicons name="close-circle" size={20} color={colors.textMuted} />
            </Pressable>
          )}
        </View>

        <Text style={styles.listHeading}>THE LIST</Text>
        {loading ? (
          <View style={styles.loadingWrap}>
            <MediaLoadingOverlay />
          </View>
        ) : error ? (
          <BackendErrorNotice message={error} />
        ) : rows.length === 0 ? (
          <Text style={styles.emptyText}>Nobody on the list yet.</Text>
        ) : (
          <>
            <View style={styles.summary} testID="switchover-summary">
              <Text style={styles.summaryTotal}>TOTAL: {doneOf(rows)} switched over</Text>
              {sections.map((s) => (
                <Text key={s.type} style={styles.summaryLine}>
                  {s.title}: {doneOf(s.rows)}
                </Text>
              ))}
              <Text style={styles.summaryLine} testID="switchover-somble-total">
                SOMBLE CANCELLED: {rows.filter((r) => r.sombleCancelledAt).length} of {rows.length}
              </Text>
            </View>
            {noMatches && (
              <Text style={styles.emptyText} testID="switchover-no-matches">
                No matches
              </Text>
            )}
            {sections.map((s) => (
              <View key={s.type} style={styles.section} testID={`switchover-section-${s.type}`}>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>{s.title}</Text>
                  <Text style={styles.sectionCount}>{doneOf(s.rows)}</Text>
                </View>
                {s.rows.filter((r) => matchesSearch(r, search)).map((row) => (
                  <SwitchoverListRow key={row.id} row={row} onLink={setLinkingRowId} onSetCancelled={setCancelled} />
                ))}
              </View>
            ))}
          </>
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
    padding: 20,
    paddingBottom: 48,
    gap: 16,
  },
  intro: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
  },
  chooseButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 10,
    paddingVertical: 12,
  },
  chooseButtonText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  pasteLabel: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 1,
    marginTop: 4,
  },
  pasteInput: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 110,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 13,
    textAlignVertical: 'top',
  },
  loadButton: {
    alignSelf: 'flex-start',
    paddingVertical: 8,
    paddingHorizontal: 4,
  },
  loadButtonText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 1,
    textDecorationLine: 'underline',
  },
  previewBox: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 12,
    padding: 16,
    gap: 10,
  },
  problemsBox: {
    backgroundColor: 'rgba(158,27,50,0.08)',
    borderRadius: 8,
    padding: 10,
    gap: 4,
  },
  problemText: {
    color: colors.scoreboardRed,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 17,
  },
  previewSummary: {
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
  },
  importErrorText: {
    color: colors.scoreboardRed,
    fontFamily: fonts.body,
    fontSize: 13,
  },
  confirmButton: {
    backgroundColor: colors.green,
    borderRadius: 10,
    paddingVertical: 13,
    alignItems: 'center',
  },
  confirmButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 10,
    paddingLeft: 14,
    marginTop: 8,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 13,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 16,
  },
  searchClear: {
    padding: 12,
  },
  listHeading: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 20,
    letterSpacing: 0.5,
    marginTop: 8,
  },
  loadingWrap: {
    height: 120,
  },
  emptyText: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 14,
  },
  summary: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 12,
    padding: 14,
    gap: 4,
  },
  summaryTotal: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 16,
    letterSpacing: 0.5,
  },
  summaryLine: {
    color: colors.text,
    fontFamily: fonts.labelSemiBold,
    fontSize: 14,
    letterSpacing: 0.5,
  },
  section: {
    gap: 12,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    borderBottomWidth: 2,
    borderBottomColor: colors.green,
    marginTop: 16,
    paddingBottom: 6,
  },
  sectionTitle: {
    flexShrink: 1,
    color: colors.green,
    fontFamily: fonts.headline,
    fontSize: 32,
    lineHeight: 36,
    letterSpacing: 0.5,
  },
  sectionCount: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 32,
    lineHeight: 36,
    letterSpacing: 0.5,
  },
  row: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 12,
    padding: 14,
    gap: 4,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rowName: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  statusTag: {
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusTagText: {
    fontFamily: fonts.labelBold,
    fontSize: 10,
    letterSpacing: 1,
  },
  rowEmail: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
  },
  rowMeta: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 0.5,
    marginTop: 2,
  },
  rowLinked: {
    color: colors.green,
    fontFamily: fonts.bodyMedium,
    fontSize: 12,
    marginTop: 2,
  },
  linkButton: {
    alignSelf: 'flex-start',
    marginTop: 8,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.green,
    borderRadius: 8,
  },
  linkButtonText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 11,
    letterSpacing: 1,
  },
  sombleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 46,
    marginTop: 8,
    borderWidth: 2,
    borderColor: colors.green,
    borderRadius: 10,
  },
  sombleButtonDone: {
    backgroundColor: colors.green,
  },
  sombleButtonPressed: {
    opacity: 0.8,
  },
  sombleButtonText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 15,
    letterSpacing: 1,
  },
  sombleButtonTextDone: {
    color: colors.white,
  },
});
