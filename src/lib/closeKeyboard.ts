import { Keyboard, Platform } from 'react-native';

// Closes the keyboard once a message has been sent, and makes the emptied box
// draw its whole placeholder. Call it inside the send button's own onPress.
//
// Keyboard.dismiss() alone relies on react-native-web still remembering which
// box was focused. Asking the page itself, and checking again a moment later,
// covers the case where that memory was lost or the phone put focus back.
//
// The placeholder: iPhone can leave it cut off ("Write a (") when a box is
// emptied by the app instead of by typing, because only the strip the old
// text covered is drawn again. Taking the placeholder away and putting it
// back once the box is empty makes the phone draw all of it.
export function closeKeyboard(): void {
  const box = Platform.OS === 'web' && typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
  Keyboard.dismiss();
  if (!(box instanceof HTMLTextAreaElement || box instanceof HTMLInputElement)) return;
  box.blur();
  setTimeout(() => {
    if (document.activeElement === box) box.blur();
    if (box.value) return;
    const placeholder = box.placeholder;
    box.placeholder = '';
    void box.offsetHeight;
    box.placeholder = placeholder;
  }, 60);
}
