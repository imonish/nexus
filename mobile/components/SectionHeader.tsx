import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/ui';
import { spacing } from '@/constants/theme';

type SectionHeaderProps = {
  title: string;
  right?: ReactNode;
  first?: boolean;
};

/** Small heading above a group of cards. */
export function SectionHeader({ title, right, first = false }: SectionHeaderProps) {
  return (
    <View style={[styles.row, first ? null : styles.spaced]}>
      <AppText variant="subhead" tone="secondary" weight="600" accessibilityRole="header">
        {title}
      </AppText>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  spaced: {
    marginTop: spacing.xxl,
  },
});
