import { APP_URL } from './emailLayout.ts';

// CHECKPOINT 3, item 1a: turns the short, internal "where this points"
// code every enqueue_push() call in migration_054.sql already carries
// (see that file's own section 8 comment) into the real, absolute URL a
// tapped notification actually opens. This is the one place that
// translation happens -- send-push builds the real URL once, here, and
// hands the finished string straight to the browser inside the encrypted
// payload, so public/sw.js's own notificationclick handler never has to
// know this internal shorthand exists at all, only how to open a URL.
//
// src/lib/notificationDeepLink.ts is this file's own client-side mirror --
// it reads the SAME query-param shape (?notif=<kind>&id=<id>) back out
// once the app actually loads, the identical module-load-time-read
// pattern src/lib/pilatesDeepLink.ts already established for a different
// deep link. Kept in sync by hand across this Deno/React-Native boundary,
// the same documented reason APP_URL itself is a hand-kept literal rather
// than a shared import.
export function buildPushDeepLinkUrl(code: string | null | undefined): string {
  if (!code) return APP_URL;
  const [kind, id] = code.split(':');
  switch (kind) {
    case 'community':
      return `${APP_URL}/?notif=community`;
    case 'cow':
      return `${APP_URL}/?notif=cow`;
    case 'class':
      return `${APP_URL}/?notif=class`;
    case 'memberships':
      return `${APP_URL}/?notif=memberships`;
    case 'post': {
      // CHECKPOINT 8 TUNE UP 8, item 8 -- a comment/reply/mention
      // notification's own code is now "post:<postId>:<commentId>", so a
      // tap lands on that exact comment, not just the post. Every other
      // caller still sends the plain two-part "post:<postId>" shape.
      if (!id) return `${APP_URL}/?notif=community`;
      const [postId, commentId] = id.split(':');
      const base = `${APP_URL}/?notif=post&id=${encodeURIComponent(postId)}`;
      return commentId ? `${base}&commentId=${encodeURIComponent(commentId)}` : base;
    }
    case 'announcement':
      return id ? `${APP_URL}/?notif=announcement&id=${encodeURIComponent(id)}` : `${APP_URL}/?notif=community`;
    case 'message': {
      // CHECKPOINT 8 TUNE UP 14, item 4 -- a Message Doc notification's
      // own code is "message" (the member recipient, always her own one
      // real thread) or "message:<memberId>" (Doc's own recipient,
      // scoped to that exact member's thread in her inbox). This one URL
      // can't tell "I'm a member" from "I'm Doc" apart on its own -- the
      // client decides which real screen (Message Doc vs. Doc's Inbox)
      // the same ?notif=message&id=... actually opens, based on who's
      // signed in when it's read (see notificationDeepLink.ts).
      return id ? `${APP_URL}/?notif=message&id=${encodeURIComponent(id)}` : `${APP_URL}/?notif=message`;
    }
    case 'groupchat':
      // CHECKPOINT 8 TUNE UP 14, item 6 -- a group chat @mention's own
      // code is plain "groupchat", no id needed: there's only one group
      // chat, and it has no per-message deep link the way a post does.
      return `${APP_URL}/?notif=groupchat`;
    default:
      return APP_URL;
  }
}
