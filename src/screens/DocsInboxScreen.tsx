import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ModalHeader } from '../components/ModalHeader';
import { BackendErrorNotice } from '../components/BackendErrorNotice';
import { Avatar } from '../components/Avatar';
import { AppPressable } from '../components/AppPressable';
import { MediaLoadingOverlay } from '../components/MediaLoadingOverlay';
import { UnreadDot } from '../components/UnreadDot';
import { DocThreadView } from '../components/DocThreadView';
import { MemberSearchScreen } from './MemberSearchScreen';
import { useDocsInbox } from '../context/DocsInboxContext';
import { useDocThread } from '../lib/useDocThread';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  // CHECKPOINT 8 TUNE UP 14, item 4 -- set only when this screen was
  // opened from a "a member messaged you" push notification/inbox row,
  // so the deep link lands directly on that exact member's thread
  // rather than the bare list. Absent (null/undefined) for every other
  // way this screen opens, which all still land on the list first.
  initialThread?: { memberId: string } | null;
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
export function DocsInboxScreen({ visible, onClose, initialThread }: Props) {
  const inbox = useDocsInbox();
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  // CHECKPOINT 8 TUNE UP 14, item 4 -- the deep link itself. Only fires
  // when there's a real id to jump to; backing out to the list afterward
  // (selectedMemberId back to null) never re-fires this, since neither
  // dependency changes when that happens.
  useEffect(() => {
    if (visible && initialThread) {
      setSearchOpen(false);
      setNewThreadMemberName(null);
      setSelectedMemberId(initialThread.memberId);
    }
  }, [visible, initialThread]);
  // Only ever a fallback for a thread MemberSearchScreen just started --
  // inbox.threads (the list's own cached summary) hasn't refetched yet, so
  // this is what keeps the header reading the real name instead of a bare
  // "MEMBER" on a brand new conversation's very first open. A thread
  // reached from the list below always has a real summary already, so this
  // stays null for that path.
  const [newThreadMemberName, setNewThreadMemberName] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const thread = useDocThread(selectedMemberId, visible && !!selectedMemberId);

  if (!visible) return null;

  // FIX ROUND, item 8: tapping a search result opens the exact same
  // useDocThread(memberId) path a reply from the list already uses -- a
  // brand new conversation and an existing one are indistinguishable here,
  // since the thread row is created lazily the instant that hook's own
  // markRead() upserts, never by this screen itself.
  if (searchOpen) {
    return (
      <MemberSearchScreen
        visible
        onBack={() => setSearchOpen(false)}
        onSelect={(memberId, memberName) => {
          setSearchOpen(false);
          setNewThreadMemberName(memberName);
          setSelectedMemberId(memberId);
        }}
      />
    );
  }

  if (selectedMemberId) {
    const summary = inbox.threads.find((t) => t.memberId === selectedMemberId);
    return (
      <View style={styles.container}>
        <ModalHeader
          title={summary?.memberName ?? newThreadMemberName ?? 'MEMBER'}
          onBack={() => {
            setSelectedMemberId(null);
            setNewThreadMemberName(null);
          }}
          backTestID="docs-inbox-thread-back"
        />
        <DocThreadView
          messages={thread.messages}
          onSend={thread.sendMessage}
          onUnsend={thread.unsendMessage}
          onEdit={thread.editMessage}
          toggleReaction={thread.toggleReaction}
          emptyStateText="No messages in this thread yet."
          loading={thread.loading}
          loadingOlder={thread.loadingOlder}
          hasMoreOlder={thread.hasMoreOlder}
          onLoadOlder={thread.loadOlder}
          error={thread.error}
          sending={thread.sending}
          // EDIT EVERYTHING ROUND, item 3 -- this screen is always Doc's own
          // admin view of the thread, so she can unsend any message in it,
          // not just her own (the database already allowed this; see
          // DocThreadView's own isAdmin prop comment).
          isAdmin
        />
      </View>
    );
  }

  // FIX ROUND, item 8: a NEW MESSAGE button at the top of Doc's inbox --
  // Doc must be able to message any member first, not just reply to one
  // who already wrote in. Shown in every list-level state (loading,
  // errored, or populated) since there's no reason to withhold it just
  // because the existing-threads fetch happens to still be in flight.
  const newMessageButton = (
    <AppPressable onPress={() => setSearchOpen(true)} hitSlop={8} style={styles.newMessageButton} testID="docs-inbox-new-message">
      <Ionicons name="create-outline" size={20} color={colors.green} />
    </AppPressable>
  );

  if (inbox.loading) {
    return (
      <View style={styles.container}>
        <ModalHeader title="DOC'S INBOX" onBack={onClose} backTestID="close-docs-inbox" rightElement={newMessageButton} />
        <View style={styles.listLoading} testID="docs-inbox-list-loading">
          <MediaLoadingOverlay />
        </View>
      </View>
    );
  }

  if (inbox.error) {
    return (
      <View style={styles.container}>
        <ModalHeader title="DOC'S INBOX" onBack={onClose} backTestID="close-docs-inbox" rightElement={newMessageButton} />
        <BackendErrorNotice message={inbox.error} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ModalHeader title="DOC'S INBOX" onBack={onClose} backTestID="close-docs-inbox" rightElement={newMessageButton} />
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
  newMessageButton: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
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
