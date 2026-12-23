import { Platform, ViewStyle } from 'react-native';

// Safari only lets a finger drag a list, and bounce it back, when there is
// something to scroll. A conversation with a few messages has nothing, so it
// feels locked. One pixel more than the space it sits in is enough for the
// phone's own drag and bounce to work, and is too little to see.
export const alwaysScrolls: ViewStyle =
  Platform.OS === 'web' ? ({ minHeight: 'calc(100% + 1px)' } as unknown as ViewStyle) : {};
