import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ModalHeader } from '../components/ModalHeader';
import { showAlert } from '../lib/alert';
import { AnnouncementAudience, useAnnouncements } from '../lib/useAnnouncements';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
};

const AUDIENCE_OPTIONS: { key: AnnouncementAudience; label: string }[] = [
  { key: 'everyone', label: 'EVERYONE' },
  { key: 'in_person', label: 'IN PERSON MEMBERS' },
  { key: 'online', label: 'ONLINE MEMBERS' },
];

function audienceLabel(audience: AnnouncementAudience): string {
  const found = AUDIENCE_OPTIONS.find((a) => a.key === audience);
  return found ? found.label : audience;
}

function Toggle({ on }: { on: boolean }) {
  return (
    <View style={[styles.track, on && styles.trackOn]}>
      <View style={[styles.thumb, on && styles.thumbOn]} />
    </View>
  );
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

type SendState = 'idle' | 'checking' | 'sending' | 'sent' | 'error';

// Doc's own ANNOUNCEMENTS tool, item 5 -- write a title and a message,
// pick who gets it, and optionally mark it URGENT (the one thing that
// still reaches a member during quiet hours -- see compute_push_
// scheduled_for, migration_054). The real send is admin_create_
// announcement (migration_054), which both inserts the real row the
// Community banner reads AND enqueues one push per real recipient in the
// chosen audience -- a member with push notifications off still sees the
// banner, which is the whole reason this is never push-only.
export function AnnouncementsScreen({ visible, onClose }: Props) {
  const { rows, loading, error, countAudience, sendAnnouncement } = useAnnouncements(visible);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [audience, setAudience] = useState<AnnouncementAudience>('everyone');
  const [urgent, setUrgent] = useState(false);
  const [sendState, setSendState] = useState<SendState>('idle');
  const [sendError, setSendError] = useState<string | null>(null);

  if (!visible) return null;

  const canSend = title.trim().length > 0 && message.trim().length > 0 && sendState !== 'checking' && sendState !== 'sending';

  const resetForm = () => {
    setTitle('');
    setMessage('');
    setAudience('everyone');
    setUrgent(false);
  };

  const doSend = async () => {
    setSendState('sending');
    setSendError(null);
    const result = await sendAnnouncement(title.trim(), message.trim(), audience, urgent);
    if (result.error) {
      setSendState('error');
      setSendError(result.error);
      showAlert("Couldn't Send That", result.error);
      return;
    }
    setSendState('sent');
    resetForm();
    setTimeout(() => setSendState('idle'), 2500);
  };

  const startSend = async () => {
    if (!canSend) return;
    setSendState('checking');
    setSendError(null);
    const result = await countAudience(audience);
    if (result.error || result.count === null) {
      setSendState('error');
      setSendError(result.error ?? "Couldn't check who this would reach.");
      return;
    }
    setSendState('idle');
    const count = result.count;
    showAlert(
      `Send To ${count} ${count === 1 ? 'Person' : 'People'}?`,
      `${audienceLabel(audience)} will get this${urgent ? ', right away, even during quiet hours' : ''}. This can not be undone.`,
      [
        { text: 'CANCEL', style: 'cancel' },
        { text: urgent ? 'SEND NOW' : 'SEND', style: 'destructive', onPress: doSend },
      ]
    );
  };

  return (
    <View style={styles.container}>
      <ModalHeader title="ANNOUNCEMENTS" onBack={onClose} backTestID="close-announcements" />

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Text style={styles.sectionHeading}>NEW ANNOUNCEMENT</Text>

        <Text style={styles.fieldLabel}>TITLE</Text>
        <TextInput
          style={styles.input}
          value={title}
          onChangeText={setTitle}
          placeholder="Gym closed tomorrow"
          placeholderTextColor={colors.textMuted}
          testID="announcement-title-input"
        />

        <Text style={[styles.fieldLabel, styles.fieldLabelSpaced]}>MESSAGE</Text>
        <TextInput
          style={[styles.input, styles.inputMultiline]}
          value={message}
          onChangeText={setMessage}
          placeholder="We are closed for the holiday. See you Monday."
          placeholderTextColor={colors.textMuted}
          multiline
          testID="announcement-message-input"
        />

        <Text style={[styles.fieldLabel, styles.fieldLabelSpaced]}>WHO GETS THIS</Text>
        <View style={styles.audienceRow}>
          {AUDIENCE_OPTIONS.map((option) => (
            <Pressable
              key={option.key}
              style={[styles.audiencePill, audience === option.key && styles.audiencePillActive]}
              onPress={() => setAudience(option.key)}
              testID={`announcement-audience-${option.key}`}
            >
              <Text style={[styles.audiencePillText, audience === option.key && styles.audiencePillTextActive]}>
                {option.label}
              </Text>
            </Pressable>
          ))}
        </View>

        <Pressable
          style={styles.urgentRow}
          onPress={() => setUrgent((u) => !u)}
          testID="announcement-urgent-toggle"
        >
          <Toggle on={urgent} />
          <View style={{ flex: 1 }}>
            <Text style={styles.urgentTitle}>URGENT</Text>
            <Text style={styles.urgentSubtext}>
              Reaches members right away, even between 9 PM and 6 AM. Save this for a real emergency.
            </Text>
          </View>
        </Pressable>

        <Text style={[styles.sectionHeading, styles.sectionHeadingSpaced]}>PREVIEW</Text>
        <Text style={styles.sectionSubtext}>How this looks as a notification on a phone.</Text>
        <View style={styles.previewPhone} testID="announcement-preview">
          <View style={styles.previewNotification}>
            <View style={styles.previewIcon}>
              <Ionicons name="notifications" size={14} color={colors.white} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.previewTitle} numberOfLines={1} testID="announcement-preview-title">
                {title.trim() || 'Announcement title'}
              </Text>
              <Text style={styles.previewBody} numberOfLines={3} testID="announcement-preview-body">
                {message.trim() || 'Announcement message'}
              </Text>
            </View>
          </View>
        </View>

        <Pressable
          style={[styles.sendButton, !canSend && styles.disabled]}
          disabled={!canSend}
          onPress={startSend}
          testID="announcement-send-button"
        >
          {sendState === 'checking' || sendState === 'sending' ? (
            <ActivityIndicator color={colors.white} />
          ) : (
            <Text style={styles.sendButtonText}>SEND ANNOUNCEMENT</Text>
          )}
        </Pressable>

        {sendState === 'sent' ? (
          <Text style={styles.sendResultSuccess} testID="announcement-send-success">
            Sent.
          </Text>
        ) : null}
        {sendState === 'error' && sendError ? (
          <Text style={styles.sendResultError} testID="announcement-send-error">
            {sendError}
          </Text>
        ) : null}

        <Text style={[styles.sectionHeading, styles.sectionHeadingSpaced]}>HISTORY</Text>
        {loading ? (
          <Text style={styles.sectionSubtext}>Loading…</Text>
        ) : error ? (
          <Text style={styles.sendResultError}>{error}</Text>
        ) : rows.length === 0 ? (
          <Text style={styles.sectionSubtext}>Nothing sent yet.</Text>
        ) : (
          <View style={styles.historyList} testID="announcement-history-list">
            {rows.map((row) => (
              <View key={row.id} style={styles.historyRow} testID={`announcement-history-${row.id}`}>
                <View style={styles.historyRowTop}>
                  <Text style={styles.historyTitle} numberOfLines={1}>
                    {row.title}
                  </Text>
                  {row.urgent ? <Text style={styles.historyUrgent}>URGENT</Text> : null}
                </View>
                <Text style={styles.historyMessage} numberOfLines={2}>
                  {row.message}
                </Text>
                <Text style={styles.historyMeta}>
                  {formatDate(row.createdAt)} · {audienceLabel(row.audience)} · reached {row.deviceReach} device
                  {row.deviceReach === 1 ? '' : 's'}
                </Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  body: {
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  sectionHeading: {
    color: colors.green,
    fontFamily: fonts.headline,
    fontSize: 20,
    letterSpacing: 1,
    marginBottom: 8,
  },
  sectionHeadingSpaced: {
    marginTop: 28,
  },
  sectionSubtext: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 12,
  },
  fieldLabel: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  fieldLabelSpaced: {
    marginTop: 16,
  },
  input: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 14,
  },
  inputMultiline: {
    minHeight: 90,
    textAlignVertical: 'top',
  },
  audienceRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  audiencePill: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  audiencePillActive: {
    backgroundColor: colors.green,
    borderColor: colors.green,
  },
  audiencePillText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 0.3,
  },
  audiencePillTextActive: {
    color: colors.white,
  },
  urgentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 20,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    padding: 14,
  },
  urgentTitle: {
    color: colors.text,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  urgentSubtext: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 16,
  },
  track: {
    width: 44,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.hairline,
    padding: 3,
    justifyContent: 'center',
  },
  trackOn: {
    backgroundColor: colors.playingCardRed,
  },
  thumb: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.white,
  },
  thumbOn: {
    alignSelf: 'flex-end',
  },
  previewPhone: {
    backgroundColor: colors.greenDeep,
    borderRadius: 18,
    padding: 14,
  },
  previewNotification: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: colors.card,
    borderRadius: 12,
    padding: 12,
    alignItems: 'flex-start',
  },
  previewIcon: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  previewTitle: {
    color: colors.text,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    marginBottom: 2,
  },
  previewBody: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 16,
  },
  sendButton: {
    backgroundColor: colors.green,
    borderRadius: 10,
    paddingVertical: 15,
    alignItems: 'center',
    marginTop: 20,
  },
  disabled: {
    opacity: 0.6,
  },
  sendButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 14,
    letterSpacing: 1,
  },
  sendResultSuccess: {
    color: colors.green,
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    marginTop: 12,
  },
  sendResultError: {
    color: colors.playingCardRed,
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
    marginTop: 12,
  },
  historyList: {
    gap: 10,
  },
  historyRow: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 12,
    padding: 12,
  },
  historyRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  historyTitle: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.labelBold,
    fontSize: 13,
  },
  historyUrgent: {
    color: colors.playingCardRed,
    fontFamily: fonts.labelBold,
    fontSize: 10,
    letterSpacing: 0.5,
  },
  historyMessage: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 16,
    marginTop: 4,
  },
  historyMeta: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 11,
    marginTop: 6,
  },
});
