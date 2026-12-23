import React, { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { AppPressable } from './AppPressable';
import { Avatar } from './Avatar';
import type { DirectoryMember } from '../lib/memberDirectory';
import { preventBlurOnPress } from '../lib/preventBlurOnPress';
import { colors, fonts } from '../theme';

const ROW_HEIGHT = 46;
const HEADER_HEIGHT = 60;
const FULL_HEIGHT = ROW_HEIGHT * 6 + 2;

// CHECKPOINT 8 TUNE UP 14, item 6 -- the list of matching members.
//
// `floating` sits on top of the content directly above a message box, out of
// the layout, so opening it never moves anything. Without it, the list is an
// ordinary last row of the screen. Either way it is inside #root, which ends
// at the top of the keyboard, so the keyboard can never cover it; the height
// cap keeps it from running up under the header on a small phone.
export function MentionPicker({
  matches,
  onSelect,
  floating,
}: {
  matches: DirectoryMember[];
  onSelect: (member: DirectoryMember) => void;
  floating?: boolean;
}) {
  const ref = useRef<View>(null);
  const [maxHeight, setMaxHeight] = useState(ROW_HEIGHT * 3);
  const open = matches.length > 0;

  useEffect(() => {
    const node = ref.current as unknown as HTMLElement | null;
    const root = typeof document === 'undefined' ? null : document.getElementById('root');
    if (!open || !node || !root) return;
    const rootBox = root.getBoundingClientRect();
    const room = floating ? node.getBoundingClientRect().bottom - rootBox.top - HEADER_HEIGHT : rootBox.height * 0.42;
    setMaxHeight(Math.min(FULL_HEIGHT, Math.max(ROW_HEIGHT * 2, room)));
  }, [open, matches, floating]);

  if (!open) return null;
  return (
    <View ref={ref} style={[styles.list, floating ? styles.floating : styles.inline, { maxHeight }]} testID="mention-picker">
      <ScrollView keyboardShouldPersistTaps="handled">
        {matches.map((m) => (
          <AppPressable
            {...preventBlurOnPress}
            key={m.id}
            style={styles.row}
            onPress={() => onSelect(m)}
            testID={`mention-option-${m.id}`}
          >
            <Avatar name={m.name} uri={m.avatarUrl ?? undefined} size={30} />
            <Text style={styles.name} numberOfLines={1}>
              {m.name}
            </Text>
          </AppPressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    backgroundColor: colors.card,
    borderColor: colors.hairline,
    borderWidth: 1,
    overflow: 'hidden',
  },
  floating: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: '100%',
    borderRadius: 12,
    zIndex: 10,
    shadowColor: '#000000',
    shadowOpacity: 0.12,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 2 },
  },
  inline: {
    borderLeftWidth: 0,
    borderRightWidth: 0,
    borderBottomWidth: 0,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: ROW_HEIGHT,
    paddingHorizontal: 12,
  },
  name: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
});
