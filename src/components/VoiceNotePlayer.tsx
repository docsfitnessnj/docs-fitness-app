import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { AppPressable } from './AppPressable';
import {
  VoicePlaybackRate,
  clearVoiceNotePlaying,
  formatPlaybackRateLabel,
  formatVoiceClock,
  getSessionPlaybackRate,
  nextPlaybackRate,
  registerVoiceNotePlaying,
  setSessionPlaybackRate,
} from '../lib/voiceNotePlayback';
import { colors, fonts } from '../theme';

// How often the underlying player reports its own current time — the
// default (500ms) read as visibly jumpy for a scrub bar the member is
// actively watching fill; this is the one option useAudioPlayer exposes
// for it (see expo-audio's own ExpoAudio.ts).
const STATUS_UPDATE_INTERVAL_MS = 100;

// A natural end genuinely stops a few hundred ms short of the reported
// duration on some browsers/devices — this is the backstop that still
// resets to the start even if `didJustFinish` itself doesn't fire (see the
// effect below for the primary signal).
const NEAR_END_TOLERANCE_SECONDS = 0.3;

type Variant = 'bubbleMine' | 'bubbleDoc' | 'review';

type Props = {
  uri: string;
  durationMs: number;
  variant: Variant;
  testIDPrefix: string;
};

// MESSAGE DOC ROUND, JOB 2 — the one voice note player, shared by every
// place this app plays or reviews one: a received bubble, a sent bubble,
// and the "review before sending" row. Play/pause, a tap-or-drag scrub bar
// with a real filled progress fill, an elapsed/total time label, and a
// speed button cycling 1x/1.5x/2x (remembered for the rest of the session,
// see voiceNotePlayback.ts). Built on expo-audio's own hooks rather than a
// raw <audio> element — its web backend (AudioPlayer.web.ts) is already a
// real HTMLAudioElement wrapper with genuine seekTo()/playbackRate support,
// confirmed directly by reading its source before trusting it, so there
// was no actual reliability problem here to work around with a second,
// parallel implementation.
export function VoiceNotePlayer({ uri, durationMs, variant, testIDPrefix }: Props) {
  const player = useAudioPlayer(uri, { updateInterval: STATUS_UPDATE_INTERVAL_MS });
  const status = useAudioPlayerStatus(player);
  const [rate, setRate] = useState<VoicePlaybackRate>(getSessionPlaybackRate());

  // Each distinct audio file gets a stable id for the "only one plays"
  // registry — the uri itself, since two different notes always have two
  // different URLs.
  const playbackId = uri;

  useEffect(() => {
    player.setPlaybackRate(rate);
  }, [player, rate]);

  const totalSeconds = status.duration > 0 ? status.duration : durationMs / 1000;
  const elapsed = Math.min(Math.max(status.currentTime, 0), totalSeconds || status.currentTime);
  const progress = totalSeconds > 0 ? Math.min(elapsed / totalSeconds, 1) : 0;

  const totalSecondsRef = useRef(totalSeconds);
  totalSecondsRef.current = totalSeconds;

  // MESSAGE DOC ROUND, JOB 2, test-only -- expo-audio's own web backend
  // (AudioPlayer.web.ts) plays back via a bare `new Audio(uri)` that is
  // never appended to the DOM at all (confirmed directly by reading its
  // source), so there is no real <audio> element a check could ever query
  // for -- the player genuinely works, there's just nothing in
  // document.querySelectorAll('audio') to find. This exposes the real,
  // already-rendered status this component itself reads, keyed by uri, so
  // a check can observe the real playing/currentTime/duration state
  // directly instead of reverse-engineering an Ionicons glyph or a DOM
  // element that was never there -- the same "observe what the real
  // mechanism produced" convention this app's own suite already uses for
  // window.__lastKeyboardSnapshot/__lastEditorSession. Real app code never
  // reads this global.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const w = window as unknown as {
      __voiceNoteTestStatus?: Record<string, { playing: boolean; currentTime: number; duration: number }>;
      __voiceNoteTestPlayers?: Record<string, { seekTo: (seconds: number) => unknown; play: () => unknown; pause: () => unknown }>;
    };
    w.__voiceNoteTestStatus = w.__voiceNoteTestStatus || {};
    w.__voiceNoteTestStatus[uri] = { playing: status.playing, currentTime: status.currentTime, duration: status.duration };
    w.__voiceNoteTestPlayers = w.__voiceNoteTestPlayers || {};
    w.__voiceNoteTestPlayers[uri] = player;
  }, [uri, status.playing, status.currentTime, status.duration, player]);

  // Requirement 5 — only one voice note plays at a time, app-wide.
  useEffect(() => {
    if (status.playing) {
      registerVoiceNotePlaying(playbackId, () => player.pause());
    } else {
      clearVoiceNotePlaying(playbackId);
    }
  }, [status.playing, playbackId, player]);
  useEffect(() => () => clearVoiceNotePlaying(playbackId), [playbackId]);

  // Requirement 6 — on finish, reset to the start and show the play icon.
  // didJustFinish (AudioStatus) reads the real HTMLMediaElement.ended flag
  // on web; the near-end fallback below catches the rare case where a
  // platform stops just short of reporting that.
  useEffect(() => {
    const nearEnd = totalSeconds > 0 && status.currentTime > 0 && status.currentTime >= totalSeconds - NEAR_END_TOLERANCE_SECONDS;
    if (!status.playing && (status.didJustFinish || nearEnd)) {
      player.seekTo(0);
    }
  }, [status.playing, status.didJustFinish, status.currentTime, totalSeconds, player]);

  const toggle = () => {
    if (status.playing) player.pause();
    else player.play();
  };

  const cycleSpeed = () => {
    const next = nextPlaybackRate(rate);
    setRate(next);
    setSessionPlaybackRate(next);
  };

  // Requirement 2 — tap or drag anywhere on the track to seek.
  const trackRef = useRef<View>(null);
  const trackRectRef = useRef<{ x: number; width: number }>({ x: 0, width: 1 });
  const measureTrack = () => {
    trackRef.current?.measureInWindow((x, _y, width) => {
      trackRectRef.current = { x, width: Math.max(width, 1) };
    });
  };
  const seekFromPageX = (pageX: number) => {
    const { x, width } = trackRectRef.current;
    const fraction = Math.min(Math.max((pageX - x) / width, 0), 1);
    player.seekTo(fraction * totalSecondsRef.current);
  };
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (evt) => {
          measureTrack();
          seekFromPageX(evt.nativeEvent.pageX);
        },
        onPanResponderMove: (evt) => seekFromPageX(evt.nativeEvent.pageX),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [player]
  );

  // Requirement 3 — before any playback has started, show just the total
  // length; once elapsed is nonzero, show "elapsed / total". A finished
  // note resets elapsed back to 0 (above), which naturally returns this to
  // the "just the total" state too.
  const timeLabel = elapsed > 0 ? `${formatVoiceClock(elapsed)} / ${formatVoiceClock(totalSeconds)}` : formatVoiceClock(totalSeconds);

  // 'bubbleMine' (a message the signed-in side sent) sits on a filled
  // green bubble, so its own controls invert to read against that; both
  // 'bubbleDoc' (a received message) and 'review' (the composer's own
  // light card, before sending) sit on a light background and share the
  // identical non-inverted treatment.
  const isMine = variant === 'bubbleMine';

  return (
    <View style={styles.container} testID={`${testIDPrefix}-player`}>
      <View style={styles.row}>
        <AppPressable style={[styles.playButton, isMine && styles.playButtonMine]} onPress={toggle} testID={`${testIDPrefix}-toggle`}>
          <Ionicons name={status.playing ? 'pause' : 'play'} size={14} color={isMine ? colors.green : colors.white} />
        </AppPressable>

        <View
          ref={trackRef}
          style={styles.trackHitArea}
          onLayout={measureTrack}
          {...panResponder.panHandlers}
          testID={`${testIDPrefix}-scrub`}
        >
          <View style={[styles.track, isMine && styles.trackMine]}>
            <View style={[styles.trackFill, isMine && styles.trackFillMine, { width: `${progress * 100}%` }]} testID={`${testIDPrefix}-progress`} />
          </View>
        </View>

        <AppPressable
          style={[styles.speedButton, isMine && styles.speedButtonMine]}
          onPress={cycleSpeed}
          testID={`${testIDPrefix}-speed`}
        >
          <Text style={[styles.speedButtonText, isMine && styles.speedButtonTextMine]}>{formatPlaybackRateLabel(rate)}</Text>
        </AppPressable>
      </View>
      <Text style={[styles.timeLabel, isMine && styles.timeLabelMine]} testID={`${testIDPrefix}-time`}>
        {timeLabel}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    minWidth: 220,
    paddingVertical: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  playButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playButtonMine: {
    backgroundColor: colors.white,
  },
  trackHitArea: {
    flex: 1,
    paddingVertical: 10,
    justifyContent: 'center',
  },
  track: {
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(18,33,28,0.15)',
    overflow: 'hidden',
  },
  trackMine: {
    backgroundColor: 'rgba(255,255,255,0.35)',
  },
  trackFill: {
    height: '100%',
    backgroundColor: colors.green,
  },
  trackFillMine: {
    backgroundColor: colors.white,
  },
  speedButton: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 9,
    backgroundColor: 'rgba(18,33,28,0.08)',
  },
  speedButtonMine: {
    backgroundColor: 'rgba(255,255,255,0.25)',
  },
  speedButtonText: {
    color: colors.text,
    fontFamily: fonts.labelSemiBold,
    fontSize: 11,
    letterSpacing: 0.3,
  },
  speedButtonTextMine: {
    color: colors.white,
  },
  timeLabel: {
    color: colors.textMuted,
    fontFamily: fonts.label,
    fontSize: 11,
    marginTop: 4,
    marginLeft: 36,
    fontVariant: ['tabular-nums'],
  },
  timeLabelMine: {
    color: 'rgba(255,255,255,0.75)',
  },
});
