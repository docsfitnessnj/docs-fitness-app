import React, { useEffect, useMemo } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { BackButton } from './BackButton';
import { AppPressable } from './AppPressable';
import { Ionicons } from '@expo/vector-icons';
import { useCommunity } from '../context/CommunityContext';
import { useDeckProgress } from '../context/DeckProgressContext';
import { useMembership } from '../context/MembershipContext';
import { useCurrentChallenge } from '../context/ChallengeContext';
import { dateForScheduledDay, useScheduledContent } from '../context/ScheduledContentContext';
import { DECK_CARDS, DeckCardData, deckCardWords } from '../data/deckCards';
import { MOVEMENTS } from '../data/movements';
import { openDeckCard } from '../lib/deckCardModal';
import { openMemberProfile } from '../lib/memberProfileModal';
import { openMovementVault } from '../lib/movementVaultModal';
import { isCowShown, isMemberWeek } from '../lib/launchWeek';
import { navigateToTab } from '../lib/navigationRef';
import { openPostDetail } from '../lib/postDetailModal';
import { useFocusRing } from '../lib/useFocusRing';
import { dateFormatter } from '../lib/dateFormat';
import { CornerSuit } from './DeckCardFace';
import { loadMemberDirectory, useMemberDirectory } from '../lib/memberDirectory';
import { alphabetically, wordStartsWithQuery } from '../lib/searchMatch';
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
  | { id: string; section: 'WORKOUTS'; title: string; subtitle?: string; date: Date }
  | { id: string; section: 'COWS'; title: string; date: Date; current: boolean }
  | { id: string; section: 'DECK CARDS'; title: string; subtitle?: string; card: DeckCardData }
  | { id: string; section: 'COMMUNITY'; title: string; subtitle?: string; postId: string }
  | { id: string; section: 'MEMBERS'; title: string; memberId: string }
  | { id: string; section: 'MOVEMENTS'; title: string; movementId: string };

const SECTION_ORDER: Result['section'][] = ['WORKOUTS', 'COWS', 'DECK CARDS', 'COMMUNITY', 'MEMBERS', 'MOVEMENTS'];

// "FRI JAN 1"
const shortDay = (d: Date) =>
  dateFormatter({ weekday: 'short', month: 'short', day: 'numeric' }).format(d).replace(/,/g, '').toUpperCase();

export function SearchModal({ visible, onClose, query, onQueryChange }: Props) {
  const focusRing = useFocusRing();
  const { posts } = useCommunity();
  const { isComplete } = useDeckProgress();
  const { fullContentAccess } = useMembership();
  const { weeks } = useScheduledContent();
  const { sourceId: currentCowId } = useCurrentChallenge();
  const members = useMemberDirectory();
  useEffect(loadMemberDirectory, []);

  const results = useMemo<Result[]>(() => {
    const q = query.trim();
    if (!q) return [];

    // Everything matches from the start of any word (see searchMatch.ts), and
    // every group is in alphabetical order.
    // Workouts and COWs are the release schedule itself, this week and every
    // week before it. Doc's account can also read weeks that are not out yet,
    // so those are left out here. The name shows for everyone; the format is
    // the workout's own content, so only with access.
    const released = weeks.filter((w) => isMemberWeek(w.weekStartDate) && w.releaseAt <= Date.now());
    const byNameThenNewest = (a: { title: string; date: Date }, b: { title: string; date: Date }) =>
      alphabetically(a.title, b.title) || b.date.getTime() - a.date.getTime();
    const dated = <T extends { title: string; date: Date }>(r: T): T => ({ ...r, title: `${r.title} · ${shortDay(r.date)}` });
    const wodResults: Result[] = released
      .flatMap((week) =>
        week.wods
          .filter((w) => wordStartsWithQuery(w.name, q))
          .map((w) => ({
            id: `wod-${w.id}`,
            section: 'WORKOUTS' as const,
            title: w.name.trim(),
            subtitle: fullContentAccess ? w.format : undefined,
            date: dateForScheduledDay(week.weekStartDate, w.dayOfWeek),
          }))
      )
      .sort(byNameThenNewest)
      .map(dated);
    const cowResults: Result[] = released
      .flatMap(({ cow, weekStartDate }) => {
        if (!cow || !isCowShown(weekStartDate) || !wordStartsWithQuery(cow.name, q)) return [];
        const date = new Date(weekStartDate);
        date.setDate(date.getDate() + 2);
        return [{ id: `cow-${cow.id}`, section: 'COWS' as const, title: cow.name.trim(), date, current: cow.id === currentCowId }];
      })
      .sort(byNameThenNewest)
      .map(dated);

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
      ? DECK_CARDS.filter((c) => isComplete(c.id) && wordStartsWithQuery(c.title, q))
          .sort((a, b) => alphabetically(a.title, b.title))
          .map((c) => ({ id: `deck-${c.id}`, section: 'DECK CARDS', title: c.title, subtitle: c.format, card: c }))
      : [];

    // A post is known by its title, or its first words when it has none. That
    // is the line shown big, with whoever wrote it underneath.
    const communityResults: Result[] = posts
      .flatMap((p): Result[] => {
        const firstWords = p.text.trim().split('\n')[0].slice(0, 60);
        const match = [p.title, p.meta?.workoutTitle, firstWords].find((t) => wordStartsWithQuery(t, q));
        return match ? [{ id: `post-${p.id}`, section: 'COMMUNITY', title: match.trim(), subtitle: p.author, postId: p.id }] : [];
      })
      .sort((a, b) => alphabetically(a.title, b.title));

    // Everyone in the member list, plus anyone who has posted in case that
    // list has not loaded.
    const names = new Map([...posts.map((p): [string, string] => [p.authorId, p.author]), ...members.map((m): [string, string] => [m.id, m.name])]);
    const memberResults: Result[] = [...names]
      .filter(([, name]) => wordStartsWithQuery(name, q))
      .map(([id, name]): Result => ({ id: `member-${id}`, section: 'MEMBERS', title: name, memberId: id }))
      .sort((a, b) => alphabetically(a.title, b.title));

    const movementResults: Result[] = MOVEMENTS.filter((m) => wordStartsWithQuery(m.name, q))
      .map((m): Result => ({ id: `movement-${m.id}`, section: 'MOVEMENTS', title: m.name, movementId: m.id }))
      .sort((a, b) => alphabetically(a.title, b.title));

    return [...wodResults, ...cowResults, ...deckResults, ...communityResults, ...memberResults, ...movementResults];
  }, [query, posts, members, isComplete, fullContentAccess, weeks, currentCowId]);

  // Every result opens its exact destination, never just the tab it lives
  // in. Deck card / post / member / movement destinations are their own
  // overlay or true Modal, rendered as App.tsx-level singletons (see
  // deckCardModal.ts / postDetailModal.ts / memberProfileModal.ts /
  // movementVaultModal.ts) -- opening one leaves THIS overlay mounted,
  // unclosed, directly underneath it (both share ScreenOverlay's zIndex;
  // AppModal's own portal renders above that regardless), so closing the
  // destination lands back on these exact results with the query intact,
  // no extra state needed. WORKOUTS and COWS results are the exception: those
  // tabs have no overlay of its own to stack on top of, so reaching it
  // means closing this overlay to reveal the real tab underneath -- the
  // lifted `query` prop (see Props above) is what still makes reopening
  // search land back on the same results afterward.
  const handleSelect = (result: Result) => {
    if (result.section === 'WORKOUTS' || result.section === 'COWS') {
      onClose();
      // DOC'S COWS only ever has the one that is on now. An earlier one is
      // under its own week on YOUR WORKOUTS.
      if (result.section === 'COWS' && result.current) navigateToTab('DocsCows');
      else navigateToTab('DocsWods', { jumpToDate: result.date.getTime() });
      return;
    }
    if (result.section === 'DECK CARDS') {
      openDeckCard(result.card.id);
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
                  <AppPressable key={r.id} style={styles.resultRow} onPress={() => handleSelect(r)} testID={`search-result-${r.id}`}>
                    <Text style={styles.resultTitle} numberOfLines={2}>
                      {r.section === 'DECK CARDS' && (
                        <Text aria-label={deckCardWords(r.card)}>
                          {r.card.joker || !r.card.suit ? 'JOKER' : r.card.rank}
                          {!r.card.joker && r.card.suit && <CornerSuit suit={r.card.suit} style={styles.suit} />}
                          {' · '}
                        </Text>
                      )}
                      {r.title}
                    </Text>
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
  // Drawn, never typed: an iPhone turns a typed suit into an emoji.
  suit: {
    width: 14,
    height: 14,
    marginLeft: 2,
    marginBottom: -2,
  },
  resultSubtitle: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    marginTop: 2,
  },
});
