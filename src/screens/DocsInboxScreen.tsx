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
import { afterPaint, useRowsToDraw, useStable } from '../lib/afterPaint';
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
  // A push or the bell can open straight onto one member's conversation.
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(() => initialThread?.memberId ?? null);
  // Only a fallback name for a conversation MemberSearchScreen just started,
  // which the list's own summary has not caught up with yet.
  const [newThreadMemberName, setNewThreadMemberName] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  // Only fires when there is a real id to jump to; backing out to the list
  // never re-fires it, since neither dependency changes then.
  useEffect(() => {
    if (visible && initialThread) {
      setSearchOpen(false);
      setNewThreadMemberName(null);
      setSelectedMemberId(initialThread.memberId);
    }
  }, [visible, initialThread]);

  // SPEED ROUND: the list stays where it is, scroll and all, under an open
  // conversation, so BACK only has to show it again. Opened straight onto a
  // conversation, the list is drawn once that conversation is showing.
  const [listReady, setListReady] = useState(!initialThread);
  useEffect(() => {
    if (!listReady) return afterPaint(() => setListReady(true));
  }, [listReady]);
  // Every opening reads the list again, once the screen is showing.
  const { refreshThreads } = useDocsInbox();
  useEffect(() => {
    if (visible) return afterPaint(() => void refreshThreads());
  }, [visible, refreshThreads]);
  const covered = searchOpen || !!selectedMemberId;
  const close = useStable(onClose);

  if (!visible) return null;

  return (
    <View style={styles.container}>
      {(listReady || !covered) && (
        <View style={[styles.container, covered && styles.covered]}>
          <InboxList onClose={close} onOpenThread={setSelectedMemberId} onOpenSearch={setSearchOpen} />
        </View>
      )}
      {searchOpen ? (
        <MemberSearchScreen
          visible
          onBack={() => setSearchOpen(false)}
          // FIX ROUND, item 8: a search result opens the exact same
          // conversation a tap on the list does. A brand new one is created
          // lazily, the first time it is marked read.
          onSelect={(memberId, memberName) => {
            setSearchOpen(false);
            setNewThreadMemberName(memberName);
            setSelectedMemberId(memberId);
          }}
        />
      ) : selectedMemberId ? (
        <InboxThread
          key={selectedMemberId}
          memberId={selectedMemberId}
          fallbackName={newThreadMemberName}
          onBack={() => {
            setSelectedMemberId(null);
            setNewThreadMemberName(null);
          }}
        />
      ) : null}
    </View>
  );
}

function InboxThread({
  memberId,
  fallbackName,
  onBack,
}: {
  memberId: string;
  fallbackName: string | null;
  onBack: () => void;
}) {
  const inbox = useDocsInbox();
  const thread = useDocThread(memberId, true);
  const summary = inbox.threads.find((t) => t.memberId === memberId);
  return (
    <View style={styles.container}>
      <ModalHeader
        title={summary?.memberName ?? fallbackName ?? 'MEMBER'}
        onBack={onBack}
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
        // Doc's own admin view, so any message here can be unsent, not just
        // Doc's own (see DocThreadView's isAdmin prop).
        isAdmin
      />
    </View>
  );
}

const InboxList = React.memo(function InboxList({
  onClose,
  onOpenThread,
  onOpenSearch,
}: {
  onClose: () => void;
  onOpenThread: (memberId: string) => void;
  onOpenSearch: (open: boolean) => void;
}) {
  const inbox = useDocsInbox();
  const rowsToDraw = useRowsToDraw(inbox.threads.length, 12);

  // FIX ROUND, item 8: Doc can message any member first, not just reply, so
  // this button shows while the list is loading or could not load too.
  const newMessageButton = (
    <AppPressable onPress={() => onOpenSearch(true)} hitSlop={8} style={styles.newMessageButton} testID="docs-inbox-new-message">
      <Ionicons name="create-outline" size={20} color={colors.green} />
    </AppPressable>
  );

  return (
    <>
      <ModalHeader title="DOC'S INBOX" onBack={onClose} backTestID="close-docs-inbox" rightElement={newMessageButton} />
      {inbox.loading ? (
        <View style={styles.listLoading} testID="docs-inbox-list-loading">
          <MediaLoadingOverlay />
        </View>
      ) : inbox.error ? (
        <BackendErrorNotice message={inbox.error} />
      ) : (
        <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
          {inbox.threads.length === 0 ? (
            <Text style={styles.emptyText}>No conversations yet.</Text>
          ) : (
            inbox.threads.slice(0, rowsToDraw).map((item) => <ThreadRow key={item.memberId} item={item} onOpen={onOpenThread} />)
          )}
        </ScrollView>
      )}
    </>
  );
});

type ThreadSummary = ReturnType<typeof useDocsInbox>['threads'][number];

const ThreadRow = React.memo(function ThreadRow({
  item,
  onOpen,
}: {
  item: ThreadSummary;
  onOpen: (memberId: string) => void;
}) {
  return (
    <Pressable
      style={styles.threadRow}
      onPress={() => onOpen(item.memberId)}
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
  );
});

const styles = StyleSheet.create({
  covered: {
    display: 'none',
  },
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
