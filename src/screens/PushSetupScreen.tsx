import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ModalHeader } from '../components/ModalHeader';
import { isBackendUnavailableError, supabase } from '../lib/supabaseClient';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
};

type GeneratedKeys = { publicKey: string; privateKey: string };

type StatusState = {
  loading: boolean;
  error: string | null;
  publicKeySet: boolean;
  privateKeySet: boolean;
  subjectSet: boolean;
  ready: boolean;
  mode: 'test' | 'live';
  myDeviceCount: number;
};

const DEFAULT_STATUS: StatusState = {
  loading: true,
  error: null,
  publicKeySet: false,
  privateKeySet: false,
  subjectSet: false,
  ready: false,
  mode: 'test',
  myDeviceCount: 0,
};

type SendState = 'idle' | 'sending' | 'sent' | 'error';

// The same raw base64url shape every other part of this round already
// uses (webPush.ts's own bytesToBase64Url, kept in sync by hand since the
// browser and the Deno Edge Function are two separate runtimes) -- no
// padding, URL-safe alphabet.
function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Generates a real VAPID keypair ENTIRELY in this browser, never sent
// anywhere -- a P-256 ECDSA keypair (the one VAPID actually needs, since
// the whole point is signing a JWT, not an ECDH exchange like the per
// message payload encryption uses). The public key exports directly in
// "raw" format to the exact 65 byte uncompressed point webPush.ts
// expects; the private key has no "raw" export of its own (only a public
// EC key supports that), so this reads it out of the "jwk" export's own
// `d` field instead -- already a plain, unpadded base64url string of the
// 32 byte scalar, the identical shape importVapidPrivateKey decodes.
async function generateVapidKeys(): Promise<GeneratedKeys> {
  const keyPair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publicRaw = await crypto.subtle.exportKey('raw', keyPair.publicKey);
  const publicKey = bytesToBase64Url(new Uint8Array(publicRaw));
  const privateJwk = (await crypto.subtle.exportKey('jwk', keyPair.privateKey)) as { d?: string };
  if (!privateJwk.d) {
    throw new Error('Key generation did not produce a private key.');
  }
  return { publicKey, privateKey: privateJwk.d };
}

async function copyToClipboard(value: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

function CopyRow({ label, value, testID }: { label: string; value: string; testID: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };
  return (
    <View style={styles.keyRow}>
      <Text style={styles.keyLabel}>{label}</Text>
      <Text style={styles.keyValue} selectable testID={`${testID}-value`}>
        {value}
      </Text>
      <Pressable style={styles.copyButton} onPress={copy} testID={testID}>
        <Ionicons name={copied ? 'checkmark' : 'copy-outline'} size={16} color={colors.green} />
        <Text style={styles.copyButtonText}>{copied ? 'COPIED' : 'COPY'}</Text>
      </Pressable>
    </View>
  );
}

function StatusLine({ ok, label }: { ok: boolean; label: string }) {
  return (
    <View style={styles.statusLine}>
      <Ionicons
        name={ok ? 'checkmark-circle' : 'close-circle'}
        size={16}
        color={ok ? colors.green : colors.playingCardRed}
      />
      <Text style={styles.statusLineText}>{label}</Text>
    </View>
  );
}

// Doc's own PUSH SETUP control room, item 2. GENERATE KEYS runs entirely
// client side (crypto.subtle, this browser, right now) -- the private key
// is shown exactly once, with its own copy button, then gone from this
// screen's own memory the moment it closes or is generated again. It
// never touches this app's own servers or database at any point; Doc
// pastes it by hand into a Supabase secret, the one and only place it
// ever lives from then on.
export function PushSetupScreen({ visible, onClose }: Props) {
  const [status, setStatus] = useState<StatusState>(DEFAULT_STATUS);
  const [keys, setKeys] = useState<GeneratedKeys | null>(null);
  const [generating, setGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [sendState, setSendState] = useState<SendState>('idle');
  const [sendError, setSendError] = useState<string | null>(null);
  const [sendDeviceCount, setSendDeviceCount] = useState<number | null>(null);

  const loadStatus = async () => {
    setStatus((prev) => ({ ...prev, loading: true, error: null }));
    const { data, error } = await supabase.functions.invoke('push-admin-status', { body: {} });
    if (error) {
      setStatus((prev) => ({
        ...prev,
        loading: false,
        error: isBackendUnavailableError(error) ? "Can't reach the backend right now." : error.message,
      }));
      return;
    }
    const payload = data as Partial<StatusState> | null;
    setStatus({
      loading: false,
      error: null,
      publicKeySet: !!payload?.publicKeySet,
      privateKeySet: !!payload?.privateKeySet,
      subjectSet: !!payload?.subjectSet,
      ready: !!payload?.ready,
      mode: payload?.mode === 'live' ? 'live' : 'test',
      myDeviceCount: typeof payload?.myDeviceCount === 'number' ? payload.myDeviceCount : 0,
    });
  };

  useEffect(() => {
    if (!visible) return;
    loadStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  if (!visible) return null;

  const doGenerate = async () => {
    setGenerating(true);
    setGenerateError(null);
    try {
      const result = await generateVapidKeys();
      setKeys(result);
    } catch {
      setGenerateError("Couldn't generate keys in this browser. Try a different browser or device.");
    }
    setGenerating(false);
  };

  const sendTest = async () => {
    setSendState('sending');
    setSendError(null);
    setSendDeviceCount(null);
    const { data, error } = await supabase.functions.invoke('admin-send-test-push', { body: {} });
    if (error) {
      setSendState('error');
      setSendError(isBackendUnavailableError(error) ? "Can't reach the backend right now." : error.message);
      return;
    }
    const payload = data as { sent?: number; devices?: number; error?: string } | null;
    if (!payload?.sent) {
      setSendState('error');
      setSendError(payload?.error ?? 'Send failed.');
      return;
    }
    setSendState('sent');
    setSendDeviceCount(payload.devices ?? payload.sent);
  };

  return (
    <View style={styles.container}>
      <ModalHeader title="PUSH SETUP" onBack={onClose} backTestID="close-push-setup" />

      <ScrollView contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        <Text style={styles.sectionHeading}>STATUS</Text>
        {status.loading ? (
          <Text style={styles.sectionSubtext}>Checking…</Text>
        ) : status.error ? (
          <Text style={styles.sendResultError} testID="push-status-error">
            {status.error}
          </Text>
        ) : (
          <View style={styles.statusCard} testID="push-status-card">
            <StatusLine ok={status.publicKeySet} label="VAPID_PUBLIC_KEY is saved" />
            <StatusLine ok={status.privateKeySet} label="VAPID_PRIVATE_KEY is saved" />
            <StatusLine ok={status.subjectSet} label="VAPID_SUBJECT is saved" />
            <View style={styles.statusDivider} />
            <Text
              style={[styles.statusOverall, status.ready ? styles.statusOverallReady : styles.statusOverallNotReady]}
              testID="push-status-ready"
            >
              {status.ready ? 'READY TO SEND' : 'KEYS NOT SAVED YET'}
            </Text>
            <Text style={styles.statusDetail}>
              {status.mode === 'live' ? 'PUSH TEST MODE is LIVE.' : 'PUSH TEST MODE is TEST.'} Change this from the
              EMAIL admin screen.
            </Text>
            <Text style={styles.statusDetail}>
              {status.myDeviceCount} of your own devices are turned on for notifications.
            </Text>
          </View>
        )}

        <Text style={[styles.sectionHeading, styles.sectionHeadingSpaced]}>GENERATE KEYS</Text>
        <Text style={styles.sectionSubtext}>
          Makes a brand new key pair right here in this browser. Nothing is sent anywhere. Each key is shown exactly
          once below. Copy both before leaving this screen, you will not be able to see this private key again.
        </Text>

        <Pressable
          style={[styles.sendButton, generating && styles.disabled]}
          disabled={generating}
          onPress={doGenerate}
          testID="generate-vapid-keys-button"
        >
          <Text style={styles.sendButtonText}>{generating ? 'GENERATING…' : 'GENERATE KEYS'}</Text>
        </Pressable>

        {generateError ? (
          <Text style={styles.sendResultError} testID="generate-vapid-keys-error">
            {generateError}
          </Text>
        ) : null}

        {keys ? (
          <View style={styles.keysWrap} testID="generated-vapid-keys">
            <CopyRow label="VAPID_PUBLIC_KEY" value={keys.publicKey} testID="copy-vapid-public-key" />
            <CopyRow label="VAPID_PRIVATE_KEY" value={keys.privateKey} testID="copy-vapid-private-key" />

            <Text style={[styles.sectionHeading, styles.sectionHeadingSpaced]}>SAVE THESE AS SUPABASE SECRETS</Text>
            <View style={styles.stepList}>
              <Text style={styles.stepText}>1. Open the Supabase dashboard for this project.</Text>
              <Text style={styles.stepText}>2. Go to Edge Functions, then Secrets.</Text>
              <Text style={styles.stepText}>
                3. Add a secret named VAPID_PUBLIC_KEY. Paste the public key above as its value.
              </Text>
              <Text style={styles.stepText}>
                4. Add a secret named VAPID_PRIVATE_KEY. Paste the private key above as its value.
              </Text>
              <Text style={styles.stepText}>
                5. Add a secret named VAPID_SUBJECT. Its value is mailto:docsfitnessnj@gmail.com.
              </Text>
              <Text style={styles.stepText}>6. Save. Come back here and check STATUS above says READY TO SEND.</Text>
            </View>
          </View>
        ) : null}

        <Text style={[styles.sectionHeading, styles.sectionHeadingSpaced]}>SEND TEST TO MY DEVICES</Text>
        <Text style={styles.sectionSubtext}>
          Sends one real test notification to every device where you turned notifications on, no matter what PUSH
          TEST MODE is set to.
        </Text>

        <Pressable
          style={[styles.sendButton, (sendState === 'sending' || !status.ready) && styles.disabled]}
          disabled={sendState === 'sending' || !status.ready}
          onPress={sendTest}
          testID="send-test-push-button"
        >
          <Text style={styles.sendButtonText}>{sendState === 'sending' ? 'SENDING…' : 'SEND TEST TO MY DEVICES'}</Text>
        </Pressable>

        {sendState === 'sent' ? (
          <Text style={styles.sendResultSuccess} testID="send-test-push-success">
            Sent to {sendDeviceCount} device{sendDeviceCount === 1 ? '' : 's'}. Check for the notification.
          </Text>
        ) : null}
        {sendState === 'error' ? (
          <Text style={styles.sendResultError} testID="send-test-push-error">
            {sendError}
          </Text>
        ) : null}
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
    marginBottom: 16,
  },
  statusCard: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    padding: 16,
    gap: 8,
  },
  statusLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusLineText: {
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 13,
  },
  statusDivider: {
    height: 1,
    backgroundColor: colors.hairline,
    marginVertical: 6,
  },
  statusOverall: {
    fontFamily: fonts.labelBold,
    fontSize: 14,
    letterSpacing: 0.5,
  },
  statusOverallReady: {
    color: colors.green,
  },
  statusOverallNotReady: {
    color: colors.playingCardRed,
  },
  statusDetail: {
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
    marginTop: 4,
  },
  sendButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 14,
    letterSpacing: 1,
  },
  disabled: {
    opacity: 0.6,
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
  keysWrap: {
    marginTop: 16,
    gap: 12,
  },
  keyRow: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  keyLabel: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.5,
  },
  keyValue: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 12,
    lineHeight: 16,
  },
  copyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: colors.green,
    borderRadius: 8,
    paddingVertical: 8,
    marginTop: 4,
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
  },
  copyButtonText: {
    color: colors.green,
    fontFamily: fonts.labelBold,
    fontSize: 12,
    letterSpacing: 0.5,
  },
  stepList: {
    gap: 10,
  },
  stepText: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
  },
});
