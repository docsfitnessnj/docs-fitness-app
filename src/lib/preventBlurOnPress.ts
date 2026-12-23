// Spread onto any AppPressable that sits beside a focused text input (a
// composer's send/photo/GIF/voice buttons, a comment box's attach button,
// and so on) so tapping it never blurs that input first.
//
// On iOS Safari, tapping a button while a text input is focused normally
// costs two taps: the first tap is consumed entirely by the browser's own
// default behavior of blurring the input and dismissing the keyboard, and
// only a second tap actually reaches the button's own click handler.
// react-native-web's Pressable fires onPress off the browser's native
// `click` event, never mousedown/touchstart (confirmed by reading its
// PressResponder.js directly) -- so canceling the input's own
// default blur-on-mousedown here costs nothing: the click, and therefore
// onPress, still fires exactly as before, on the very first tap, and the
// keyboard never closes first. A send button then closes the keyboard itself,
// with Keyboard.dismiss() inside onPress, once the tap has landed. See AGENTS.md's CHECKPOINT 8 TUNE UP 12
// entry for the full writeup.
export const preventBlurOnPress = {
  onMouseDown: (e: { preventDefault: () => void }) => e.preventDefault(),
} as any;
