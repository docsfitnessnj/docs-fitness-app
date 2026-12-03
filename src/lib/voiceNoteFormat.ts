import { Platform } from 'react-native';

// MESSAGE DOC ROUND, JOB 3 — what a voice note is actually recorded as, by
// device/browser, read directly off expo-audio's own source rather than
// guessed at: RecordingPresets.HIGH_QUALITY.web.mimeType requests
// 'audio/webm' (RecordingConstants.ts), and AudioRecorder.web.ts only
// applies that request when `MediaRecorder.isTypeSupported(mimeType)` is
// true — otherwise it falls through to `new MediaRecorder(stream, {})`
// with no mimeType at all, letting the browser pick its own default.
//
// Chrome (desktop AND Android) supports recording to webm — so both get a
// real webm/opus file. Safari (iOS AND macOS) has never supported a webm
// MediaRecorder output at all; its own default there is audio/mp4 (AAC).
// Any browser on iPhone is forced onto WebKit by Apple's own platform
// policy, so "Chrome on iPhone" records exactly like Safari does here too.
//
// The actual cross-device failure: Safari has no WebM demuxer whatsoever —
// a webm note recorded on Android or desktop Chrome cannot play AT ALL on
// an iPhone, regardless of file extension or declared content type, since
// that's a real codec/container gap, not a labeling mistake. Chrome, going
// the other way, generally CAN decode AAC/MP4 audio fine, so an iPhone-
// recorded note mostly already played on Chrome before this fix — the
// failure direction is specifically Chrome's own recordings failing on
// Safari, exactly as reported.
//
// MediaRecorder cannot be forced to output mp4/aac on Chrome at all (no
// muxer exists in Chromium for it — specifying mimeType: 'audio/mp4' there
// either throws or is silently ignored, confirmed by reading the
// `isTypeSupported` gate above: it only ever activates a mimeType the
// browser itself already supports, so "the two different and incompatible
// recorders are actually the SAME shared code path" was a dead end from
// the start) — so a universally-playable format can't be guaranteed at
// RECORD time across these browsers. The fix instead converts the
// RECORDING to a universally-playable format right before it uploads:
// decode it (every browser can always decode its OWN recording — that's
// the one thing never in doubt here) via the Web Audio API, then encode
// the decoded PCM samples into a plain WAV file by hand. WAV needs no
// decoder at all on the playback side (it's raw, uncompressed samples
// behind a 44-byte header) — every browser this app targets, Safari
// included, has supported WAV playback for as long as the <audio> element
// has existed, so this sidesteps the whole cross-browser codec question
// rather than trying to win it.
//
// Downmixed to mono and resampled to a fixed, speech-appropriate sample
// rate (not left at the recorder's own 44.1kHz stereo) specifically
// because uncompressed PCM is the one real cost of this approach — a
// voice note is spoken coaching feedback, not music, so 16kHz mono loses
// nothing a member or Doc would ever notice while keeping the uploaded
// file close in size to the original compressed recording.
const TARGET_SAMPLE_RATE = 16000;

function mixToMono(buffer: AudioBuffer): Float32Array {
  if (buffer.numberOfChannels === 1) return buffer.getChannelData(0);
  const length = buffer.length;
  const mono = new Float32Array(length);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i++) mono[i] += data[i] / buffer.numberOfChannels;
  }
  return mono;
}

// Plain linear-interpolation resample — more than accurate enough for
// speech, and dependency-free (no third-party resampling library).
function resampleMono(input: Float32Array, inputRate: number, outputRate: number): Float32Array {
  if (inputRate === outputRate) return input;
  const ratio = inputRate / outputRate;
  const outputLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const sourceIndex = i * ratio;
    const floorIndex = Math.floor(sourceIndex);
    const ceilIndex = Math.min(floorIndex + 1, input.length - 1);
    const frac = sourceIndex - floorIndex;
    output[i] = input[floorIndex] * (1 - frac) + input[ceilIndex] * frac;
  }
  return output;
}

function encodeMonoWav(samples: Float32Array, sampleRate: number): Blob {
  const bytesPerSample = 2; // 16-bit PCM
  const dataSize = samples.length * bytesPerSample;
  const headerSize = 44;
  const arrayBuffer = new ArrayBuffer(headerSize + dataSize);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };

  writeString(0, 'RIFF');
  view.setUint32(4, headerSize + dataSize - 8, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true); // byte rate
  view.setUint16(32, bytesPerSample, true); // block align
  view.setUint16(34, bytesPerSample * 8, true); // bits per sample
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = headerSize;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += bytesPerSample;
  }

  return new Blob([arrayBuffer], { type: 'audio/wav' });
}

export type ConvertedVoiceNote = { blob: Blob; extension: string; contentType: string };

// Converts a just-recorded voice note into a format every browser can play
// back, regardless of which one recorded it. Web only — on native,
// expo-audio's own .m4a (AAC) output is already a well-supported format on
// both iOS and Android's real media stacks, so there's nothing to convert.
//
// A decode failure (a corrupt recording, a browser that somehow can't
// decode its own just-recorded file, or no AudioContext available at all)
// falls back to uploading the original recording as-is, under its own
// real mimeType — the same device/browser that just recorded it can
// always play that back; the only thing a fallback here risks is THIS one
// note's playback on a DIFFERENT browser later, never a failed send.
export async function convertVoiceNoteForUpload(sourceBlob: Blob): Promise<ConvertedVoiceNote> {
  if (Platform.OS !== 'web') {
    return { blob: sourceBlob, extension: 'm4a', contentType: sourceBlob.type || 'audio/m4a' };
  }
  const fallback = (): ConvertedVoiceNote => ({
    blob: sourceBlob,
    extension: sourceBlob.type.includes('mp4') ? 'm4a' : 'webm',
    contentType: sourceBlob.type || 'application/octet-stream',
  });
  try {
    const AudioContextCtor =
      (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) return fallback();
    const audioContext = new AudioContextCtor();
    try {
      const arrayBuffer = await sourceBlob.arrayBuffer();
      const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
      const mono = mixToMono(audioBuffer);
      const resampled = resampleMono(mono, audioBuffer.sampleRate, TARGET_SAMPLE_RATE);
      const wavBlob = encodeMonoWav(resampled, TARGET_SAMPLE_RATE);
      return { blob: wavBlob, extension: 'wav', contentType: 'audio/wav' };
    } finally {
      audioContext.close().catch(() => {});
    }
  } catch {
    return fallback();
  }
}

// MESSAGE DOC ROUND, JOB 3, test-only -- this sandbox has no real WebKit
// browser at all (confirmed directly: only Chromium is installed here), so
// there is no way to drive a genuine Safari MediaRecorder to produce a real
// mp4/aac recording the way the Chrome row of the format table is driven
// end to end (a real getUserMedia + MediaRecorder flow through the actual
// recording UI, see DocThreadView.tsx). This exposes the real, unmodified
// conversion function so a check can feed it a real ffmpeg-generated
// mp4/aac fixture -- built to match exactly what Safari's own MediaRecorder
// default is documented to produce -- and confirm THIS function genuinely
// decodes and converts it, the one thing a real device test can't be
// substituted for here. Real app code never reads this global; it exists
// purely so a test can call the real function directly, the same "force
// what the real mechanism would produce" convention this app's own test
// suite already uses throughout for browser behavior it can't otherwise
// drive (e.g. StoryViewer's HEVC codec checks, the completion share card's
// forced colorway).
if (typeof window !== 'undefined') {
  (window as unknown as { __testConvertVoiceNoteForUpload?: typeof convertVoiceNoteForUpload }).__testConvertVoiceNoteForUpload =
    convertVoiceNoteForUpload;
}
