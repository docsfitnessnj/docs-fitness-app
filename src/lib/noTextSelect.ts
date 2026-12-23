// CHECKPOINT 8 TUNE UP 14, item 1 -- disables the iOS text-selection
// highlight and the Copy / Look Up / Translate callout that would
// otherwise pop up on a long press anywhere inside a chat message bubble
// or one of its own menus/popups. userSelect/WebkitUserSelect/
// WebkitTouchCallout are web-only CSS properties with no equivalent in
// React Native's own TextStyle/ViewStyle types, the same `as object` cast
// convention this app already uses for NO_OUTLINE (CreatePostModal.tsx),
// NO_TOUCH_ACTION (ProfilePhotoCropModal.tsx), and webOverscrollFix
// (about/TestimonialCarousel.tsx).
export const noTextSelect = {
  userSelect: 'none',
  WebkitUserSelect: 'none',
  WebkitTouchCallout: 'none',
} as object;
