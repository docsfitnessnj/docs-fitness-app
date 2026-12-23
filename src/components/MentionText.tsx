import React, { useEffect } from 'react';
import { Text } from 'react-native';
import { loadMemberDirectory, useMemberDirectory } from '../lib/memberDirectory';
import { splitMentions } from '../lib/mentions';
import { colors, fonts } from '../theme';

// CHECKPOINT 8 TUNE UP 14, item 6 -- goes inside an existing <Text>, so the
// parent keeps its own style and numberOfLines. Only mentions are restyled.
export function MentionText({ text }: { text: string }) {
  const members = useMemberDirectory();
  const hasAt = text.includes('@');
  useEffect(() => {
    if (hasAt) loadMemberDirectory();
  }, [hasAt]);
  if (!hasAt) return <>{text}</>;
  return (
    <>
      {splitMentions(text, members).map((part, i) =>
        part.mention ? (
          <Text key={i} style={mentionStyle} testID="mention">
            {part.text}
          </Text>
        ) : (
          part.text
        )
      )}
    </>
  );
}

const mentionStyle = { color: colors.green, fontFamily: fonts.bodyBold } as const;
