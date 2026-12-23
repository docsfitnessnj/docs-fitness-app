import React from 'react';
import { StyleSheet, View } from 'react-native';
import { ModalHeader } from '../components/ModalHeader';
import { DocThreadView } from '../components/DocThreadView';
import { useAuth } from '../context/AuthContext';
import { useDocThread } from '../lib/useDocThread';
import { colors } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  // Prefills the draft and surfaces a photo attachment prompt above the
  // input — used by THE JOKER's VERIFY OWNERSHIP flow, which needs Doc to
  // see a photo of the physical deck.
  initialDraft?: string;
};

// A member's one real conversation with Doc — see supabase/setup.sql /
// migration_006.sql for the doc_threads / doc_messages schema this reads
// and writes. useDocThread (called directly here, the same shape
// DocsGroupChatScreen calls useGroupChat) owns the actual fetch/cache/
// pagination/send — opening this screen marks the thread read as a direct
// side effect of that hook becoming active, clearing the gold unread dot
// on the MESSAGE DOC DIRECTLY hamburger row.
export function MessagesScreen({ visible, onClose, initialDraft }: Props) {
  const { user } = useAuth();
  const thread = useDocThread(user?.id ?? null, visible);

  if (!visible) return null;

  return (
    <View style={styles.container}>
      <ModalHeader title="MESSAGE DOC DIRECTLY" onBack={onClose} backTestID="close-messages" />
      <DocThreadView
        messages={thread.messages}
        onSend={thread.sendMessage}
        onUnsend={thread.unsendMessage}
        onEdit={thread.editMessage}
        toggleReaction={thread.toggleReaction}
        initialDraft={initialDraft}
        emptyStateText="Drop your questions here and Doc will get back to you personally."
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

const styles = StyleSheet.create({
  // No paddingTop here -- ScreenOverlay's own fill (topBasePadding={60})
  // provides it as a single additive source with the real top inset. See
  // AGENTS.md's "Web safe-area insets always report zero" writeup.
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
});
