import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppModal } from './AppModal';
import { ExternalLinkPressable } from './ExternalLinkPressable';
import { DECK_BUTTON_LABEL, DECK_PHONE_BREAK_LINE, DECK_REGULAR_PRICE, DECK_STORE_URL } from '../data/deckPricing';
import { colors, fonts } from '../theme';

type Props = {
  visible: boolean;
  onDismiss: () => void;
};

export function DeckUpsellModal({ visible, onDismiss }: Props) {
  return (
    <AppModal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <Pressable style={styles.backdrop} onPress={onDismiss}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          <Pressable onPress={onDismiss} hitSlop={8} style={styles.closeButton} testID="deck-upsell-close">
            <Ionicons name="close" size={20} color={colors.textMuted} />
          </Pressable>
          <View style={styles.iconWrap}>
            <Ionicons name="albums" size={30} color={colors.gold} />
          </View>
          <Text style={styles.headline}>WANT THE{'\n'}REAL THING?</Text>
          <Text style={styles.subtext}>The physical Deck of WODs — 54 cards.</Text>

          {/* FIX ROUND, owner decision: no standing member discount
              anymore -- one flat price, no note. PERFORMANCE ROUND: a
              short supporting line above the price, and a new button
              label -- see deckPricing.ts. */}
          <Text style={styles.phoneBreakLine} testID="deck-phone-break-line">
            {DECK_PHONE_BREAK_LINE}
          </Text>
          <View style={styles.priceRow} testID="deck-price-row">
            <Text style={styles.price} testID="deck-price-value">
              {DECK_REGULAR_PRICE}
            </Text>
          </View>

          <ExternalLinkPressable
            href={DECK_STORE_URL}
            style={styles.getButton}
            onPress={onDismiss}
            testID="deck-upsell-get"
          >
            <Text style={styles.getButtonText}>{DECK_BUTTON_LABEL}</Text>
          </ExternalLinkPressable>

          <Pressable onPress={onDismiss} hitSlop={8} style={styles.dismissLink} testID="deck-upsell-dismiss">
            <Text style={styles.dismissLinkText}>NOT YET</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(18,33,28,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  sheet: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.hairline,
    padding: 24,
    paddingTop: 44,
    alignItems: 'center',
  },
  closeButton: {
    position: 'absolute',
    top: 14,
    right: 14,
    zIndex: 1,
  },
  iconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.greenDeep,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  headline: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 28,
    lineHeight: 30,
    letterSpacing: 1,
    textAlign: 'center',
  },
  subtext: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 15,
    textAlign: 'center',
    marginTop: 10,
  },
  phoneBreakLine: {
    color: colors.textMuted,
    fontFamily: fonts.body,
    fontSize: 13,
    textAlign: 'center',
    marginTop: 14,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    marginTop: 4,
    marginBottom: 22,
  },
  price: {
    color: colors.text,
    fontFamily: fonts.headline,
    fontSize: 26,
    letterSpacing: 0.5,
  },
  getButton: {
    backgroundColor: colors.green,
    borderRadius: 10,
    paddingVertical: 14,
    paddingHorizontal: 32,
    alignSelf: 'stretch',
    alignItems: 'center',
  },
  getButtonText: {
    color: colors.white,
    fontFamily: fonts.labelBold,
    fontSize: 14,
    letterSpacing: 1,
  },
  dismissLink: {
    marginTop: 16,
  },
  dismissLinkText: {
    color: colors.textMuted,
    fontFamily: fonts.labelSemiBold,
    fontSize: 13,
    letterSpacing: 0.5,
  },
});
