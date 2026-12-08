import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { ModalHeader } from '../components/ModalHeader';
import { Avatar } from '../components/Avatar';
import { MediaLoadingOverlay } from '../components/MediaLoadingOverlay';
import { BackendErrorNotice } from '../components/BackendErrorNotice';
import { useAdminMembers } from '../lib/useAdminMembers';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  onBack: () => void;
  onSelect: (memberId: string, memberName: string) => void;
  // SOMBLE SWITCHOVER ROUND: this screen is now also reused for "link this
  // switchover row to an existing member" (SwitchoverScreen.tsx) -- a
  // genuinely different reason to be searching than NEW MESSAGE, so the
  // header needs its own title. Defaults to the original, so DocsInboxScreen's
  // own existing call site is untouched.
  title?: string;
};

// FIX ROUND, item 8: Doc must be able to message any member first, not
// just reply to one who already wrote in. This reuses the exact roster
// useAdminMembers() already fetches for Member Manager -- no new query,
// no new RPC -- filtered by the same name/email substring match that
// screen already established, and with her own admin row excluded (she
// can't message herself). Tapping a result just hands the real memberId
// back to DocsInboxScreen, which opens the identical useDocThread(memberId)
// path a reply already uses -- a thread row is lazily created the instant
// that hook's own markRead() upserts, so there's no "create a new thread"
// step to build here at all; a brand new conversation and an existing one
// look identical from this screen's own point of view.
export function MemberSearchScreen({ visible, onBack, onSelect, title = 'NEW MESSAGE' }: Props) {
  const [query, setQuery] = useState('');
  const { members, loading, error } = useAdminMembers(visible);

  const trimmedQuery = query.trim().toLowerCase();
  const results = useMemo(() => {
    const real = members.filter((m) => !m.isAdmin);
    if (!trimmedQuery) return real;
    return real.filter(
      (m) => m.displayName.toLowerCase().includes(trimmedQuery) || (m.email ?? '').toLowerCase().includes(trimmedQuery)
    );
  }, [members, trimmedQuery]);

  if (!visible) return null;

  return (
    <View style={styles.container}>
      <ModalHeader title={title} onBack={onBack} backTestID="member-search-back" />
      <View style={styles.searchWrap}>
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder="Search by name or email"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          autoFocus
          aria-label="Search members"
          testID="member-search-input"
        />
      </View>
      {loading ? (
        <View style={styles.loadingWrap} testID="member-search-loading">
          <MediaLoadingOverlay />
        </View>
      ) : error ? (
        <BackendErrorNotice message={error} />
      ) : (
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {results.length === 0 ? (
            <Text style={styles.emptyText}>
              {trimmedQuery ? 'No members match that search.' : 'No members yet.'}
            </Text>
          ) : (
            results.map((m) => (
              <Pressable
                key={m.id}
                style={styles.row}
                onPress={() => onSelect(m.id, m.displayName)}
                testID={`member-search-result-${m.id}`}
              >
                <Avatar name={m.displayName} size={40} />
                <View style={styles.rowTextWrap}>
                  <Text style={styles.rowName} numberOfLines={1}>
                    {m.displayName}
                  </Text>
                  {!!m.email && (
                    <Text style={styles.rowEmail} numberOfLines={1}>
                      {m.email}
                    </Text>
                  )}
                </View>
              </Pressable>
            ))
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  searchWrap: {
    paddingHorizontal: 20,
    paddingTop: 4,
    paddingBottom: 12,
  },
  searchInput: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 15,
  },
  loadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  emptyText: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 14,
    textAlign: 'center',
    marginTop: 24,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 8,
    gap: 12,
  },
  rowTextWrap: {
    flex: 1,
  },
  rowName: {
    color: colors.text,
    fontFamily: fonts.bodyBold,
    fontSize: 15,
  },
  rowEmail: {
    color: colors.textMuted,
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    marginTop: 2,
  },
});
