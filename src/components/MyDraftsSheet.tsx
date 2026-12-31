import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppModal } from './AppModal';
import { AppPressable } from './AppPressable';
import { showAlert } from '../lib/alert';
import { dateFormatter } from '../lib/dateFormat';
import { deletePostDraft, loadPostDrafts, PostDraft } from '../lib/postDrafts';
import { colors, fonts } from '../theme';

const nameOf = (draft: PostDraft) => draft.title.trim() || draft.body.trim().split('\n')[0];
const savedOn = (at: number) => `Saved ${dateFormatter({ month: 'short', day: 'numeric', year: 'numeric' }).format(at)}`;

// Doc only: the list behind MY DRAFTS in the composer, newest first.
export function MyDraftsSheet({ onPick, onDeleted, onClose }: { onPick: (draft: PostDraft) => void; onDeleted: (id: string) => void; onClose: () => void }) {
  const [drafts, setDrafts] = useState<PostDraft[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    loadPostDrafts().then(
      (all) => live && setDrafts(all),
      () => live && setFailed(true)
    );
    return () => {
      live = false;
    };
  }, []);

  const remove = async (draft: PostDraft) => {
    try {
      await deletePostDraft(draft.id);
      setDrafts((all) => all && all.filter((d) => d.id !== draft.id));
      onDeleted(draft.id);
    } catch {
      showAlert("Couldn't Delete Draft", 'Check your connection and try again.');
    }
  };
  const askToRemove = (draft: PostDraft) =>
    showAlert('Delete This Draft?', `"${nameOf(draft)}" will be gone for good.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void remove(draft) },
    ]);

  const note = failed ? "Couldn't load your drafts. Close this and try again." : drafts?.length === 0 ? 'No drafts yet. Write a post and tap SAVE DRAFT.' : null;

  return (
    <AppModal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.layer}>
        <Pressable style={styles.backdrop} onPress={onClose} testID="my-drafts-backdrop" />
        <View style={styles.sheet} testID="my-drafts-sheet">
          <View style={styles.header}>
            <Text style={styles.title}>MY DRAFTS</Text>
            <AppPressable onPress={onClose} style={styles.icon} testID="my-drafts-close" aria-label="Close">
              <Ionicons name="close" size={22} color={colors.textMuted} />
            </AppPressable>
          </View>
          {note ? (
            <Text style={styles.note} testID="my-drafts-note">{note}</Text>
          ) : !drafts ? (
            <ActivityIndicator color={colors.green} style={styles.loading} />
          ) : (
            <ScrollView style={styles.list}>
              {drafts.map((draft) => (
                <View key={draft.id} style={styles.row}>
                  <AppPressable onPress={() => onPick(draft)} style={styles.open} testID={`draft-${draft.id}`}>
                    <Text style={styles.name} numberOfLines={2}>{nameOf(draft)}</Text>
                    <Text style={styles.date}>{savedOn(draft.savedAt)}</Text>
                  </AppPressable>
                  <AppPressable
                    onPress={() => askToRemove(draft)}
                    style={styles.icon}
                    testID={`draft-delete-${draft.id}`}
                    aria-label={`Delete draft ${nameOf(draft)}`}
                  >
                    <Ionicons name="trash-outline" size={20} color={colors.textMuted} />
                  </AppPressable>
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      </View>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  layer: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(18,33,28,0.55)' },
  sheet: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '80%',
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.hairline,
    padding: 18,
    paddingBottom: 8,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: colors.text, fontFamily: fonts.headline, fontSize: 22, letterSpacing: 0.5 },
  icon: { width: 44, height: 44, marginRight: -12, alignItems: 'center', justifyContent: 'center' },
  list: { flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.hairline },
  open: { flex: 1, minHeight: 60, justifyContent: 'center', paddingVertical: 10, paddingRight: 8 },
  name: { color: colors.text, fontFamily: fonts.bodySemiBold, fontSize: 16 },
  date: { color: colors.textMuted, fontFamily: fonts.body, fontSize: 13, marginTop: 3 },
  note: { color: colors.textMuted, fontFamily: fonts.body, fontSize: 15, lineHeight: 21, paddingVertical: 14 },
  loading: { paddingVertical: 24 },
});
