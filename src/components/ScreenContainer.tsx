import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { colors } from '../theme';

type Props = {
  scroll?: boolean;
  scrollRef?: React.Ref<ScrollView>;
  children: React.ReactNode;
};

// The screen's title lives in the native header (see App.tsx), so this just
// provides the shared background and content padding for every tab.
export function ScreenContainer({ scroll = true, scrollRef, children }: Props) {

  return (
    <View style={styles.container}>
      {scroll ? (
        <ScrollView ref={scrollRef} style={styles.body} contentContainerStyle={styles.scrollContent}>
          {children}
        </ScrollView>
      ) : (
        <View style={styles.body}>{children}</View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  body: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 32,
  },
});
