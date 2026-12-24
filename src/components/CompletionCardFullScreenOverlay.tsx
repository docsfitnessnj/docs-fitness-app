import React from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BackButton } from './BackButton';
import { AppModal } from './AppModal';
import { AppPressable } from './AppPressable';
import { showAlert } from '../lib/alert';
import { saveCardImage } from '../lib/shareCardSave';
import { useActionCompletion } from '../lib/useActionCompletion';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  imageUrl: string | null;
  blob: Blob | null;
  title: string;
  aspectRatio: number;
  onClose: () => void;
};

// TUNE UP 1, item 2. Tapping the completion card preview inside MY
// COMPLETED WORKOUTS opens it full screen here, with the exact SAVE action
// this app already uses on the real completion share card right after
// logging a workout -- CompletionShareCardOverlay's own
// useActionCompletion/canvasToBlob/saveCardImage pipeline, reused
// verbatim via the already-drawn blob the preview hands in, never
// rebuilt. A second, independent AppModal (not just an absolute View,
// which the sheet's own overflow:hidden would clip) -- confirmed directly
// that AppModal.web.tsx portals every instance to the one shared root
// node, and a later-mounted one stacks correctly on top of an already-open
// one by DOM order, the same mechanism the Trophy Case/Messages stacking
// fix already relies on.
//
// The card itself renders as a plain RN <Image>, never a live <canvas> --
// confirmed by reading react-native-web's own Image source directly, it
// already mounts a real, hidden <img> element underneath its painted
// background purely so the browser's native image context menu, including
// iOS Safari's own long-press "Save Image," can be triggered. A plain
// Image is therefore already enough to get native long-press-save for
// free, with no extra touch handling of any kind.
export function CompletionCardFullScreenOverlay({ visible, imageUrl, blob, title, aspectRatio, onClose }: Props) {
  const { status: saveStatus, run: runSave } = useActionCompletion();

  if (!visible || !imageUrl) return null;

  const handleSave = () => {
    runSave(async () => {
      if (!blob) {
        showAlert('Save Failed', "Couldn't prepare the image. Try again.");
        return false;
      }
      const result = await saveCardImage(blob, title);
      if (result === 'canceled') return false;
      return true;
    });
  };

  return (
    <AppModal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.root} nativeID="share-card-safe-area" testID="completion-card-fullscreen">
        <BackButton onPress={onClose} testID="completion-card-fullscreen-close" color={colors.white} style={styles.back} />
        <View style={styles.body}>
        <Image source={{ uri: imageUrl }} style={[styles.image, { aspectRatio }]} resizeMode="contain" />
        <AppPressable style={styles.saveButton} onPress={handleSave} testID="completion-card-fullscreen-save">
          {saveStatus === 'completed' ? (
            <View style={styles.completedRow}>
              <Ionicons name="checkmark" size={16} color={colors.white} />
              <Text style={styles.saveButtonText}>SAVED</Text>
            </View>
          ) : (
            <Text style={styles.saveButtonText}>SAVE</Text>
          )}
        </AppPressable>
        </View>
      </View>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  root: {
    ...(StyleSheet.absoluteFill as object),
    backgroundColor: colors.greenDeep,
    // Top and bottom room come from #share-card-safe-area in index.html.
    paddingHorizontal: 12,
  },
  back: {
    alignSelf: 'flex-start',
  },
  // BACK has a row of its own above this, so nothing here can cover it.
  body: {
    flex: 1,
    minHeight: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  image: {
    width: '100%',
    maxWidth: 420,
    flexShrink: 1,
    minHeight: 0,
  },
  saveButton: {
    marginTop: 24,
    borderWidth: 1.5,
    borderColor: colors.white,
    borderRadius: 10,
    paddingVertical: 15,
    paddingHorizontal: 40,
  },
  saveButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 13,
    letterSpacing: 1,
  },
  completedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
});
