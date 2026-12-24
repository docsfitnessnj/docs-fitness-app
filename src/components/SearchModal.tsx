import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { BackButton } from './BackButton';
import { AppPressable } from './AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { useCommunity } from '../context/CommunityContext';
import { useDeckProgress } from '../context/DeckProgressContext';
import { useMembership } from '../context/MembershipContext';
import { useScheduledContent } from '../context/ScheduledContentContext';
import { WEEKDAY_WODS } from '../data/content';
import { DECK_CARDS, deckCardLabel } from '../data/deckCards';
import { MOVEMENTS } from '../data/movements';
import { openDeckCard } from '../lib/deckCardModal';
import { openMemberProfile } from '../lib/memberProfileModal';
import { openMovementVault } from '../lib/movementVaultModal';
import { navigateToTab } from '../lib/navigationRef';
import { openPostDetail } from '../lib/postDetailModal';
import { useFocusRing } from '../lib/useFocusRing';
import { isCowDayFor, useReleasedWeek } from '../lib/weekendContent';
import { matchesWordStart } from '../lib/wordStartMatch';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  onClose: () => void;
  // Lifted to App.tsx (alongside `visible`) rather than local state here --
  // this component fully unmounts whenever a WORKOUTS result closes search
  // to switch tabs (see handleSelect below), and local state wouldn't
  // survive that. Lifting it is what makes "back retraces your path"
  // actually hold for every result type, not just the ones that keep this
  // overlay mounted underneath their destination.
  query: string;
  onQueryChange: (query: string) => void;
};

type Result =
  | { id: string; section: 'WORKOUTS'; title: string; subtitle?: string; wodKey: string }
  | { id: string; section: 'DECK CARDS'; title: string; subtitle?: string; cardId: string }
  | { id: string; section: 'COMMUNITY'; title: string; subtitle?: string; postId: string }
  | { id: string; section: 'MEMBERS'; title: string; memberId: string }
  | { id: string; section: 'MOVEMENTS'; title: string; movementId: string };

const SECTION_ORDER: Result['section'][] = ['WORKOUTS', 'DECK CARDS', 'COMMUNITY', 'MEMBERS', 'MOVEMENTS'];

export function SearchModal({ visible, onClose, query, onQueryChange }: Props) {
  const focusRing = useFocusRing();
  const { posts } = useCommunity();
  const { isComplete } = useDeckProgress();
  const { fullContentAccess } = useMembership();
  const { currentWeek: scheduledCurrentWeek } = useScheduledContent();

  // Round 46: Wednesday no longer has a real WOD at all once a scheduled
  // week covers the current calendar week -- it's COW day now (see
  // DocsWodsScreen/DayPanel) -- so its old static WEEKDAY_WODS entry
  // ("THE GRINDER") must not show up as a confusing WORKOUTS result during
  // a covered week. An unreleased week's own real content was never wired
  // into this search index at all (it's drawn purely from the fixed
  // WEEKDAY_WODS constant and the current week's own day keys, never from
  // scheduled_wods/scheduled_weeks), so there's nothing further to hide --
  // the one new piece needed is just this exclusion.
  //
  // FIX ROUND: built from the released scheduled week's own Monday
  // (useReleasedWeek), not the literal calendar week -- otherwise, right
  // after a real Sunday 6pm ET release, a WORKOUTS result would still
  // resolve its `wodKey` against the week that just ended (whose Mon/Tue/
  // Thu/Fri dates are all in the past now), landing the deep link on a day
  // before today instead of the real, newly-current week.
  const coveredWeek = useReleasedWeek();
  const wednesdayIsCowDay = isCowDayFor(coveredWeek[2], scheduledCurrentWeek);

  const results = useMemo<Result[]>(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];

    // Matching rule app-wide for this picker: the typed text must be a
    // PREFIX of the result's own name or one of its words, never a
    // mid-word substring -- see wordStartMatch.ts. A plain `.includes()`
    // (what this used before) made a single common letter return almost
    // everything with that letter anywhere in it.
    // ACCESS ROUND: the workout NAME stays visible for a search result
    // regardless of tier (per this round's own "workout names stay
    // visible, content never shows" rule) -- but the subtitle is a real
    // piece of the workout's own content (its first movement), so it's
    // blanked for Dockside, same as every other surface this round locks.
    const wodResults: Result[] = WEEKDAY_WODS.filter(
      (w) => (w.key !== 'wed' || !wednesdayIsCowDay) && (matchesWordStart(w.title, q) || w.moves.some((m) => matchesWordStart(m, q)))
    ).map((w) => ({
      id: `wod-${w.key}`,
      section: 'WORKOUTS',
      title: w.title,
      subtitle: fullContentAccess ? w.moves[0] : undefined,
      wodKey: w.key,
    }));

    // Round 31, owner decision: deck cards do not appear in search results
    // for a limited-access tier at all -- consistent with APPEARS IN being
    // hidden for them (Round 30, MovementVaultScreen.tsx). A real device
    // showed no deck result ever rendering for a limited account, which the
    // suite's own prior check missed because it mocked a deck_completions
    // row directly over the network -- a shape that can't occur on a real
    // device, since reaching DeckCardDetailModal's own MARK COMPLETE button
    // (the only way a completion is ever written) has been gated to
    // fullContentAccess since Round 30 too. Rather than rely on that as the
    // only enforcement (a member who completes cards on a full-access tier
    // and later downgrades would keep their old completions), this checks
    // access directly. Uncompleted cards are ALSO excluded, for a full
    // access account, same as before -- face-down by design everywhere in
    // the app (the shuffle/mystery mechanic); a search result naming one
    // would leak its identity and spoil the shuffle.
    const deckResults: Result[] = fullContentAccess
      ? DECK_CARDS.filter((c) => isComplete(c.id) && (matchesWordStart(deckCardLabel(c), q) || matchesWordStart(c.title, q)))
          .slice(0, 8)
          .map((c) => ({ id: `deck-${c.id}`, section: 'DECK CARDS', title: `${deckCardLabel(c)} · ${c.title}`, subtitle: c.format, cardId: c.id }))
      : [];

    const communityResults: Result[] = posts
      .filter(
        (p) =>
          matchesWordStart(p.author, q) ||
          matchesWordStart(p.title, q) ||
          matchesWordStart(p.text, q) ||
          (p.meta?.workoutTitle ? matchesWordStart(p.meta.workoutTitle, q) : false)
      )
      .map((p) => ({
        id: `post-${p.id}`,
        section: 'COMMUNITY',
        title: p.author,
        subtitle: p.kind === 'wod' ? p.meta?.workoutTitle : p.title,
        postId: p.id,
      }));

    // Members aren't a separate directory -- every post already carries its
    // real author's id (Post.authorId, joined against `profiles` the member
    // feed already relies on), so the distinct set of post authors matching
    // the query IS the member index, with no extra lookup/table needed.
    const seenMemberIds = new Set<string>();
    const memberResults: Result[] = [];
    for (const p of posts) {
      if (seenMemberIds.has(p.authorId) || !matchesWordStart(p.author, q)) continue;
      seenMemberIds.add(p.authorId);
      memberResults.push({ id: `member-${p.authorId}`, section: 'MEMBERS', title: p.author, memberId: p.authorId });
    }

    const movementResults: Result[] = MOVEMENTS.filter((m) => matchesWordStart(m.name, q))
      .slice(0, 8)
      .map((m) => ({ id: `movement-${m.id}`, section: 'MOVEMENTS', title: m.name, movementId: m.id }));

    return [...wodResults, ...deckResults, ...communityResults, ...memberResults, ...movementResults];
  }, [query, posts, isComplete, fullContentAccess, wednesdayIsCowDay]);

  // Every result opens its exact destination, never just the tab it lives
  // in. Deck card / post / member / movement destinations are their own
  // overlay or true Modal, rendered as App.tsx-level singletons (see
  // deckCardModal.ts / postDetailModal.ts / memberProfileModal.ts /
  // movementVaultModal.ts) -- opening one leaves THIS overlay mounted,
  // unclosed, directly underneath it (both share ScreenOverlay's zIndex;
  // AppModal's own portal renders above that regardless), so closing the
  // destination lands back on these exact results with the query intact,
  // no extra state needed. A WORKOUTS result is the one exception: the
  // WODs tab has no overlay of its own to stack on top of, so reaching it
  // means closing this overlay to reveal the real tab underneath -- the
  // lifted `query` prop (see Props above) is what still makes reopening
  // search land back on the same results afterward.
  const handleSelect = (result: Result) => {
    if (result.section === 'WORKOUTS') {
      // Reuse `coveredWeek` (above) rather than recomputing it -- the same
      // released week the result list itself was built against, so the
      // day this lands on is guaranteed consistent with what was shown.
      const day = coveredWeek.find((d) => d.wod?.key === result.wodKey);
      onClose();
      if (day) navigateToTab('DocsWods', { jumpToDate: day.date.getTime() });
      return;
    }
    if (result.section === 'DECK CARDS') {
      openDeckCard(result.cardId);
    } else if (result.section === 'COMMUNITY') {
      openPostDetail(result.postId);
    } else if (result.section === 'MEMBERS') {
      openMemberProfile(result.memberId);
    } else {
      openMovementVault(result.movementId, 'SEARCH');
    }
  };

  if (!visible) return null;

  return (
    <View style={styles.container} nativeID="search-screen-container">
      <BackButton onPress={onClose} testID="search-back" style={styles.back} />
      <View style={[styles.searchRow, { borderColor: focusRing.borderColor }]}>
        <Ionicons name="search" size={18} color={colors.green} />
        <TextInput
          style={styles.input}
          value={query}
          onChangeText={onQueryChange}
          onFocus={focusRing.onFocus}
          onBlur={focusRing.onBlur}
          placeholder="Search the app"
          placeholderTextColor={colors.textMuted}
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          nativeID="app-search-input"
          aria-label="Search the app"
        />
        <AppPressable onPress={onClose} hitSlop={8}>
          <Text style={styles.cancelText}>CANCEL</Text>
        </AppPressable>
      </View>

      {results.length === 0 || query.trim().length === 0 ? (
        <ScrollView style={styles.resultsScroll} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <Text style={styles.hint}>
            {query.trim().length === 0 ? 'Start typing to search the whole app.' : `No results for "${query}".`}
          </Text>
        </ScrollView>
      ) : (
        <ScrollView
          style={styles.resultsScroll}
          contentContainerStyle={styles.resultsScrollContent}
          keyboardShouldPersistTaps="handled"
          // Standard iOS pattern: dragging the results list dismisses the
          // keyboard instead of fighting it for the gesture, so a longer
          // result set under a shrunk (keyboard-open) shell stays reachable.
          keyboardDismissMode="on-drag"
          testID="search-results-scroll"
        >
          {SECTION_ORDER.map((section) => {
            const sectionResults = results.filter((r) => r.section === section);
            if (sectionResults.length === 0) return null;
            return (
              <View key={section} style={styles.section}>
                <Text style={styles.sectionLabel}>{section}</Text>
                {sectionResults.map((r) => (
                  <AppPressable key={r.id} style={styles.resultRow} onPress={() => handleSelect(r)}>
                    <Text style={styles.resultTitle}>{r.title}</Text>
                    {'subtitle' in r && r.subtitle && <Text style={styles.resultSubtitle}>{r.subtitle}</Text>}
                  </AppPressable>
                ))}
              </View>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // No paddingTop here -- ScreenOverlay's own fill (topBasePadding={60})
  // provides it as a single additive source with the real top inset. See
  // AGENTS.md's "Web safe-area insets always report zero" writeup.
  container: {
    flex: 1,
    backgroundColor: colors.background,
    paddingHorizontal: 20,
  },
  back: {
    alignSelf: 'flex-start',
    marginLeft: -8,
    marginBottom: 8,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 20,
  },
  input: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.bodyMedium,
    fontSize: 16,
    marginLeft: 8,
    marginRight: 8,
  },
  cancelText: {
    color: colors.green,
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
    letterSpacing: 0.5,
  },
  hint: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 15,
    textAlign: 'center',
    marginTop: 40,
  },
  resultsScroll: {
    flex: 1,
  },
  resultsScrollContent: {
    paddingBottom: 40,
  },
  section: {
    marginBottom: 20,
  },
  sectionLabel: {
    color: colors.green,
    fontFamily: fonts.labelSemiBold,
    fontSize: 12,
    letterSpacing: 1.5,
    marginBottom: 8,
  },
  resultRow: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginBottom: 8,
  },
  resultTitle: {
    color: colors.text,
    fontFamily: fonts.bodySemiBold,
    fontSize: 15,
  },
  resultSubtitle: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    marginTop: 2,
  },
});
