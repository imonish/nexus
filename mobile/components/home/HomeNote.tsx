import { StyleSheet, View } from 'react-native';

import { AppText, PressableScale } from '@/components/ui';

import { useInk } from './InkContext';

type HomeNoteProps = {
  title: string;
  message: string;
  /** Shows a "Try again" button. */
  onRetry?: () => void;
};

/** Takes the place of the devices when there are none, or the hub can't be reached. */
export function HomeNote({ title, message, onRetry }: HomeNoteProps) {
  const ink = useInk();
  return (
    <View style={[styles.note, { backgroundColor: ink.fill }]}>
      <AppText variant="callout" weight="600" style={{ color: ink.text }}>
        {title}
      </AppText>
      <AppText variant="subhead" weight="400" style={{ color: ink.dim }}>
        {message}
      </AppText>
      {onRetry ? (
        <PressableScale
          onPress={onRetry}
          accessibilityLabel="Try again"
          style={[styles.button, { backgroundColor: ink.text }]}>
          <AppText variant="subhead" weight="600" style={{ color: ink.inverse }}>
            Try again
          </AppText>
        </PressableScale>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  note: {
    borderRadius: 18,
    padding: 16,
    gap: 4,
  },
  button: {
    alignSelf: 'flex-start',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 18,
    borderRadius: 22,
    marginTop: 8,
  },
});
