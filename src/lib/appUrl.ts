// The app's own full address, base path included, for links that leave the
// app and come back (the password reset email). The app does not live at
// the root of its host, so window.location.origin alone is a GitHub Pages
// 404. EXPO_BASE_URL is app.json's experiments.baseUrl, written in by Expo
// when the site is built; it is empty on the local dev server, which serves
// the app from the root.
export function appUrl(): string | undefined {
  if (typeof window === 'undefined' || !window.location) return undefined;
  const base = (process.env.EXPO_BASE_URL ?? '').replace(/^\/+|\/+$/g, '');
  return `${window.location.origin}/${base ? `${base}/` : ''}`;
}
