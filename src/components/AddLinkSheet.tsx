import React, { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppModal } from './AppModal';
import { AppPressable } from './AppPressable';
import { linkMarkup } from '../lib/postLinks';
import { preventBlurOnPress } from '../lib/preventBlurOnPress';
import { colors, fonts } from '../theme';

// Doc only: the two boxes behind ADD LINK in the composer. The X and the
// backdrop close it with nothing changed.
export function AddLinkSheet({ onAdd, onClose }: { onAdd: (markup: string) => void; onClose: () => void }) {
  const [words, setWords] = useState('');
  const [link, setLink] = useState('');
  const linkBox = useRef<TextInput>(null);
  const ready = !!words.trim() && !!link.trim().replace(/^https?:\/*/i, '');
  const add = () => ready && onAdd(linkMarkup(words, link));

  return (
    <AppModal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.layer}>
        {/* Beside the sheet, not around it, so Enter in a box never presses it. */}
        <Pressable style={styles.backdrop} onPress={onClose} testID="add-link-backdrop" />
        <View style={styles.sheet} testID="add-link-sheet">
          <View style={styles.header}>
            <Text style={styles.title}>ADD LINK</Text>
            <AppPressable onPress={onClose} style={styles.close} testID="add-link-close" aria-label="Close" {...preventBlurOnPress}>
              <Ionicons name="close" size={22} color={colors.textMuted} />
            </AppPressable>
          </View>
          <Text style={styles.label}>WORDS TO SHOW</Text>
          <TextInput
            style={styles.input}
            value={words}
            onChangeText={setWords}
            autoFocus
            autoCapitalize="sentences"
            autoComplete="off"
            returnKeyType="next"
            blurOnSubmit={false}
            onSubmitEditing={() => linkBox.current?.focus()}
            testID="add-link-words"
            aria-label="Words to show"
          />
          <Text style={styles.label}>LINK</Text>
          <TextInput
            ref={linkBox}
            style={styles.input}
            value={link}
            onChangeText={setLink}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            autoComplete="off"
            inputMode="url"
            returnKeyType="done"
            onSubmitEditing={add}
            testID="add-link-url"
            aria-label="Link"
          />
          <AppPressable
            onPress={add}
            disabled={!ready}
            style={[styles.add, !ready && styles.addOff]}
            testID="add-link-add"
            {...preventBlurOnPress}
          >
            <Text style={[styles.addText, !ready && styles.addTextOff]}>ADD</Text>
          </AppPressable>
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
    maxWidth: 360,
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.hairline,
    padding: 18,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: colors.text, fontFamily: fonts.headline, fontSize: 22, letterSpacing: 0.5 },
  close: { width: 44, height: 44, marginTop: -10, marginRight: -12, alignItems: 'center', justifyContent: 'center' },
  label: { color: colors.textMuted, fontFamily: fonts.labelBold, fontSize: 13, letterSpacing: 0.8, marginBottom: 5 },
  input: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 16,
    marginBottom: 12,
    ...({ outlineStyle: 'none', caretColor: colors.green } as object),
  },
  add: { backgroundColor: colors.green, borderRadius: 8, minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
  addOff: { backgroundColor: colors.hairline },
  addText: { color: colors.white, fontFamily: fonts.labelBold, fontSize: 15, letterSpacing: 0.8 },
  addTextOff: { color: colors.textMuted },
});
