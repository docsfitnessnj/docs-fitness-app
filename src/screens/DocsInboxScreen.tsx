import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ModalHeader } from '../components/ModalHeader';
import { BackendErrorNotice } from '../components/BackendErrorNotice';
import { Avatar } from '../components/Avatar';
import { MediaLoadingOverlay } from '../components/MediaLoadingOverlay';
import { UnreadDot } from '../components/UnreadDot';
import { DocThreadView } from '../components/DocThreadView';
import { useDocsInbox } from '../context/DocsInboxContext';
import { useDocThread } from '../lib/useDocThread';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
};

function relativeTimeLabel(ms: number): string {
  const diffMs = Date.now() - ms;
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

// Doc's real inbox — every member's thread, newest activity first, with a
// gold dot for any thread that has a member message she hasn't opened yet.
// Reads/writes the same doc_threads / doc_messages tables MessagesScreen
// does. MESSAGE DOC ROUND, JOB 1 — the LIST (inbox.threads, below) and a
// SELECTED THREAD's own conversation (useDocThread, below) are two
// independent data sources now: opening a thread never waits on the
// list's own fetch, and the list itself is a small, cached summary
// (DocsInboxContext + migration_047's doc_thread_summaries()) rather than
// a scan of every message ever sent.
export function DocsInboxScreen({ visible, onClose }: Props) {
  const inbox = useDocsInbox();
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const thread = useDocThread(selectedMemberId, visible && !!selectedMemberId);

  if (!visible) return null;

  if (selectedMemberId) {
    const summary = inbox.threads.find((t) => t.memberId === selectedMemberId);
    return (
      <View style={styles.container}>
        <ModalHeader
          title={summary?.memberName ?? 'MEMBER'}
          onBack={() => setSelectedMemberId(null)}
          backTestID="docs-inbox-thread-back"
        />
        <DocThreadView
          messages={thread.messages}
          onSend={thread.sendMessage}
          onUnsend={thread.unsendMessage}
          emptyStateText="No messages in this thread yet."
          loading={thread.loading}
          loadingOlder={thread.loadingOlder}
          hasMoreOlder={thread.hasMoreOlder}
          onLoadOlder={thread.loadOlder}
          error={thread.error}
          sending={thread.sending}
        />
      </View>
    );
  }

  if (inbox.loading) {
    return (
      <View style={styles.container}>
        <ModalHeader title="DOC'S INBOX" onBack={onClose} backTestID="close-docs-inbox" />
        <View style={styles.listLoading} testID="docs-inbox-list-loading">
          <MediaLoadingOverlay />
        </View>
      </View>
    );
  }

  if (inbox.error) {
    return (
      <View style={styles.container}>
        <ModalHeader title="DOC'S INBOX" onBack={onClose} backTestID="close-docs-inbox" />
        <BackendErrorNotice message={inbox.error} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ModalHeader title="DOC'S INBOX" onBack={onClose} backTestID="close-docs-inbox" />
      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {inbox.threads.length === 0 ? (
          <Text style={styles.emptyText}>No conversations yet.</Text>
        ) : (
          inbox.threads.map((item) => (
            <Pressable
              key={item.memberId}
              style={styles.threadRow}
              onPress={() => setSelectedMemberId(item.memberId)}
              testID={`docs-inbox-thread-${item.memberId}`}
            >
              <Avatar name={item.memberName} uri={item.memberAvatarUrl} size={44} />
              <View style={styles.threadTextWrap}>
                <View style={styles.threadTopRow}>
                  <Text style={styles.threadName} numberOfLines={1}>
                    {item.memberName}
                  </Text>
                  <Text style={styles.threadTime}>{relativeTimeLabel(item.lastActivityAt)}</Text>
                </View>
                <View style={styles.threadPreviewRow}>
                  {item.unread && <UnreadDot style={styles.threadUnreadDot} />}
                  <Text style={[styles.threadPreview, item.unread && styles.threadPreviewUnread]} numberOfLines={1}>
                    {item.lastPreviewText}
                  </Text>
                </View>
              </View>
            </Pressable>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  // No paddingTop here -- ScreenOverlay's own fill (topBasePadding={60})
  // provides it as a single additive source with the real top inset. See
  // AGENTS.md's "Web safe-area insets always report zero" writeup.
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  listLoading: {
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
  threadRow: {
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
  threadTextWrap: {
    flex: 1,
  },
  threadTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  threadName: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.bodyBold,
    fontSize: 15,
    marginRight: 8,
  },
  threadTime: {
    color: colors.textMuted,
    fontFamily: fonts.label,
    fontSize: 11,
    letterSpacing: 0.3,
  },
  threadPreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 3,
  },
  threadUnreadDot: {
    marginRight: 6,
  },
  threadPreview: {
    flex: 1,
    color: colors.textMuted,
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
  },
  threadPreviewUnread: {
    color: colors.text,
    fontFamily: fonts.bodyBold,
  },
});
