import React, { useEffect } from 'react';
import { Linking, Platform, Text } from 'react-native';
import { loadMemberDirectory, useMemberDirectory } from '../lib/memberDirectory';
import { splitMentions } from '../lib/mentions';
import { splitLinks } from '../lib/postLinks';
import { colors, fonts } from '../theme';

// CHECKPOINT 8 TUNE UP 14, item 6 -- goes inside an existing <Text>, so the
// parent keeps its own style and numberOfLines. Only mentions are restyled.
// `links` is for posts written by an admin only: it makes their links tappable.
export function MentionText({ text, links }: { text: string; links?: boolean }) {
  if (!links) return <Mentions text={text} />;
  return (
    <>
      {splitLinks(text).map((part, i) =>
        part.href ? <PostLink key={i} href={part.href} words={part.text} /> : <Mentions key={i} text={part.text} />
      )}
    </>
  );
}

// A real <a> on web, for the same reason as ExternalLinkPressable, but as Text
// so it can sit inside a sentence. Having an onPress is what stops the tap
// there, so it never opens the post as well.
function PostLink({ href, words }: { href: string; words: string }) {
  const anchor =
    Platform.OS === 'web' ? ({ href, hrefAttrs: { target: '_blank', rel: 'noopener noreferrer' } } as object) : {};
  return (
    <Text
      style={linkStyle}
      testID="post-link"
      onPress={() => {
        if (Platform.OS !== 'web') Linking.openURL(href).catch(() => {});
      }}
      {...anchor}
    >
      {words}
    </Text>
  );
}

function Mentions({ text }: { text: string }) {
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

const linkStyle = { color: colors.green, fontFamily: fonts.bodySemiBold, textDecorationLine: 'underline' } as const;
const mentionStyle = { color: colors.green, fontFamily: fonts.bodyBold } as const;
