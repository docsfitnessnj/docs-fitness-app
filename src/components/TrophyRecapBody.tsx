import React, { useEffect, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppPressable } from './AppPressable';
import { BadgeIcon } from './icons/BadgeIcon';
import { useBadges } from '../context/BadgeContext';
import { BadgeId } from '../data/badges';
import { DirectoryMember, loadMemberDirectory, useMemberDirectory } from '../lib/memberDirectory';
import { openMemberProfile } from '../lib/memberProfileModal';
import { RecapSection } from '../lib/trophyRecap';
import { colors, fonts } from '../theme';

// The body of the monthly THE TROPHY CASE post: one section per badge, with
// everybody who earned it as a chip. `onOpenProfile` lets a screen that would
// cover the profile get out of the way first.
export function TrophyRecapBody({
  sections,
  onOpenProfile = openMemberProfile,
}: {
  sections: RecapSection[];
  onOpenProfile?: (memberId: string) => void;
}) {
  const directory = useMemberDirectory();
  useEffect(loadMemberDirectory, []);
  const byName = useMemo(() => {
    const map = new Map<string, DirectoryMember[]>();
    for (const m of directory) map.set(m.name, [...(map.get(m.name) ?? []), m]);
    return map;
  }, [directory]);

  return (
    <View style={styles.body} testID="trophy-recap">
      {sections.map((section, i) =>
        'text' in section ? (
          <Text key={i} style={styles.text}>{section.text}</Text>
        ) : (
          <View key={i} style={[styles.section, i > 0 && styles.sectionRule]} testID={`trophy-recap-${section.badgeId}`}>
            <View style={styles.headingRow}>
              <BadgeIcon id={section.badgeId} earned size={34} />
              <Text style={styles.heading}>{section.heading}</Text>
            </View>
            <Chips badgeId={section.badgeId} names={section.names} byName={byName} onOpenProfile={onOpenProfile} />
          </View>
        )
      )}
    </View>
  );
}

function Chips({
  badgeId,
  names,
  byName,
  onOpenProfile,
}: {
  badgeId: BadgeId;
  names: string[];
  byName: Map<string, DirectoryMember[]>;
  onOpenProfile: (memberId: string) => void;
}) {
  const { getMemberGrants } = useBadges();

  const chips: { name: string; id?: string }[] = [];
  for (let i = 0; i < names.length; i++) {
    // A name with a comma in it was split in two when the line was read.
    const withComma = i + 1 < names.length ? `${names[i]}, ${names[i + 1]}` : '';
    const name = byName.has(withComma) ? withComma : names[i];
    if (name === withComma) i++;
    // The post only has names, so of two members with the same one, whoever
    // holds this badge comes first.
    const members = byName.get(name) ?? [];
    const holders = members.length > 1 ? members.filter((m) => getMemberGrants(m.id).some((g) => g.badgeId === badgeId)) : members;
    const pick = holders.length ? holders : members;
    chips.push({ name, id: (pick[chips.filter((c) => c.name === name).length] ?? pick[0])?.id });
  }

  return (
    <View style={styles.chips}>
      {chips.map(({ name, id }, i) =>
        id ? (
          <AppPressable
            key={i}
            style={styles.chip}
            onPress={(e) => {
              e.stopPropagation();
              onOpenProfile(id);
            }}
            accessibilityRole="button"
            testID="trophy-recap-name"
          >
            <Text style={styles.chipText}>{name}</Text>
          </AppPressable>
        ) : (
          // Somebody who changed their name since, or is gone.
          <View key={i} style={styles.chip} testID="trophy-recap-name">
            <Text style={styles.chipText}>{name}</Text>
          </View>
        )
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  body: {
    marginTop: 8,
    marginBottom: 10,
  },
  text: {
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 21,
    marginBottom: 14,
  },
  section: {
    paddingBottom: 16,
  },
  sectionRule: {
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
    paddingTop: 16,
  },
  headingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  heading: {
    flex: 1,
    color: colors.greenDeep,
    fontFamily: fonts.headline,
    fontSize: 21,
    letterSpacing: 0.5,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    maxWidth: '100%',
    backgroundColor: 'rgba(7,102,82,0.08)',
    borderRadius: 17,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  chipText: {
    color: colors.greenDeep,
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
    lineHeight: 20,
  },
});
