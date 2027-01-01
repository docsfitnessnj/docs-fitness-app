import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { AppPressable } from './AppPressable';
import { Reactor } from '../context/CommunityContext';
import { openReactions } from '../lib/reactionsSheet';
import { colors, fonts } from '../theme';

// Who reacted, under a post's reactions: the newest two people, then how many
// others. Somebody who used two reactions is one person.
export function ReactedLine({ postId, reactors, canInteract }: { postId: string; reactors: Reactor[]; canInteract: boolean }) {
  const names = [...new Map(reactors.map((r) => [r.id, r.name])).values()];
  if (names.length === 0) return null;
  const others = names.length - 2;
  return (
    <AppPressable
      style={styles.line}
      onPress={(e) => {
        e.stopPropagation();
        openReactions({ postId, canInteract });
      }}
      accessibilityRole="button"
      testID={`reacted-line-${postId}`}
    >
      {/* Long names are cut short, never the count after them. */}
      <Text style={[styles.text, styles.names]} numberOfLines={1}>
        {others > 0 ? names.slice(0, 2).join(', ') : names.join(' and ')}
      </Text>
      {others > 0 && <Text style={[styles.text, styles.count]}>{` and ${others} ${others === 1 ? 'other' : 'others'}`}</Text>}
    </AppPressable>
  );
}

const styles = StyleSheet.create({
  line: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    paddingVertical: 6,
  },
  names: {
    flexShrink: 1,
  },
  count: {
    flexShrink: 0,
  },
  text: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12.5,
    lineHeight: 17,
  },
});
