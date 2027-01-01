import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppModal } from './AppModal';
import { AppPressable } from './AppPressable';
import { Avatar } from './Avatar';
import { SafeAreaBottomFill } from './SafeAreaBottomFill';
import { REACTION_EMOJIS, useCommunity } from '../context/CommunityContext';
import { showAlert } from '../lib/alert';
import { loadMemberDirectory, useMemberDirectory } from '../lib/memberDirectory';
import { useClosePostDetail } from '../lib/postDetailModal';
import { ReactionsTarget, useReactionsSheetState } from '../lib/reactionsSheet';
import { colors, fonts } from '../theme';

// One for the whole app, so a post card carries none of this.
export function ReactionsSheet() {
  const [target, setTarget] = useReactionsSheetState();
  // A tapped notification's screen must not open behind it.
  useClosePostDetail(() => setTarget(null));
  return target ? <OpenSheet target={target} onClose={() => setTarget(null)} /> : null;
}

function OpenSheet({ target, onClose }: { target: ReactionsTarget; onClose: () => void }) {
  const { postId, commentId, canInteract } = target;
  const { posts, addReaction, addCommentReaction } = useCommunity();
  const directory = useMemberDirectory();
  const [tab, setTab] = useState(target.emoji ?? null);
  const [saving, setSaving] = useState(false);
  useEffect(loadMemberDirectory, []);

  const post = posts.find((p) => p.id === postId);
  const on = commentId ? post?.comments.find((c) => c.id === commentId) : post;
  const gone = !on;
  useEffect(() => {
    if (gone) onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone]);
  if (!on) return null;

  // One row a person, newest first. On ALL it carries every reaction they used.
  const people = new Map<string, { name: string; emojis: string[] }>();
  for (const r of on.reactors) {
    if (tab && r.emoji !== tab) continue;
    const person = people.get(r.id);
    if (person) person.emojis.push(r.emoji);
    else people.set(r.id, { name: r.name, emojis: [r.emoji] });
  }
  const everyone = new Set(on.reactors.map((r) => r.id)).size;
  const mine = !!tab && on.myReactions.includes(tab);

  const toggle = async () => {
    if (!canInteract) return showAlert('Join to Participate', 'Sign up to like, comment, and post in the community.');
    if (!tab || saving) return;
    setSaving(true);
    try {
      await (commentId ? addCommentReaction(postId, commentId, tab) : addReaction(postId, tab));
    } finally {
      setSaving(false);
    }
  };

  const tabButton = (key: string | null, label: string, count: number) => (
    <AppPressable
      key={label}
      style={[styles.tab, tab === key && styles.tabActive]}
      onPress={() => setTab(key)}
      accessibilityRole="button"
      testID={`reactions-tab-${key ?? 'all'}`}
    >
      <Text style={[styles.tabText, tab === key && styles.tabTextActive]}>
        {label} {count}
      </Text>
    </AppPressable>
  );

  return (
    <AppModal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} testID="reactions-sheet-backdrop">
        <Pressable style={styles.sheet} onPress={() => {}} testID="reactions-sheet">
          <View style={styles.header}>
            <Text style={styles.heading}>REACTIONS</Text>
            <AppPressable
              style={styles.closeButton}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close"
              testID="reactions-sheet-close"
            >
              <Ionicons name="close" size={24} color={colors.green} />
            </AppPressable>
          </View>

          <View style={styles.tabs}>
            {tabButton(null, 'ALL', everyone)}
            {REACTION_EMOJIS.filter((e) => on.reactions[e] > 0 || e === tab).map((e) => tabButton(e, e, on.reactions[e]))}
          </View>

          <ScrollView style={styles.list} testID="reactions-sheet-list">
            {[...people].map(([id, { name, emojis }]) => (
              <View key={id} style={styles.person} testID={`reactions-person-${id}`}>
                <Avatar name={name} uri={directory.find((m) => m.id === id)?.avatarUrl} size={36} />
                <Text style={styles.personName} numberOfLines={1}>
                  {name}
                </Text>
                <Text style={styles.personEmojis}>{emojis.join(' ')}</Text>
              </View>
            ))}
            {people.size === 0 && <Text style={styles.empty}>Nobody yet.</Text>}
          </ScrollView>

          {!!tab && (
            <AppPressable
              style={[styles.button, mine && styles.buttonMine, saving && styles.buttonSaving]}
              onPress={toggle}
              disabled={saving}
              testID="reactions-toggle-mine"
            >
              <Text style={[styles.buttonText, mine && styles.buttonTextMine]}>{mine ? 'REMOVE YOURS' : 'ADD YOURS'}</Text>
            </AppPressable>
          )}
          <SafeAreaBottomFill nativeID="reactions-sheet-safe-area-fill" backgroundColor={colors.card} />
        </Pressable>
      </Pressable>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(18,33,28,0.55)',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  // Always the same height, so changing tabs never moves the tabs.
  sheet: {
    width: '100%',
    maxWidth: 560,
    height: '62%',
    backgroundColor: colors.card,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 12,
    gap: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  heading: {
    flex: 1,
    color: colors.green,
    fontFamily: fonts.headline,
    fontSize: 28,
    lineHeight: 30,
    letterSpacing: 0.5,
  },
  closeButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabs: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tab: {
    backgroundColor: colors.background,
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  tabActive: {
    backgroundColor: colors.greenDeep,
  },
  tabText: {
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
  },
  tabTextActive: {
    color: colors.gold,
  },
  list: {
    flex: 1,
  },
  person: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  personName: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  personEmojis: {
    fontSize: 16,
  },
  empty: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 15,
    paddingVertical: 8,
  },
  button: {
    backgroundColor: colors.green,
    borderWidth: 1.5,
    borderColor: colors.green,
    borderRadius: 8,
    paddingVertical: 13,
    alignItems: 'center',
  },
  buttonMine: {
    backgroundColor: colors.card,
  },
  buttonSaving: {
    opacity: 0.6,
  },
  buttonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 15,
    letterSpacing: 1,
  },
  buttonTextMine: {
    color: colors.green,
  },
});
