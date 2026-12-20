import { router } from 'expo-router';
import { Compass } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { EmptyState } from '@/components/ui';

export default function NotFoundScreen() {
  return (
    <View style={styles.root}>
      <EmptyState
        icon={Compass}
        title="This screen doesn't exist"
        message="The link may be out of date."
        actionLabel="Go to Home"
        onAction={() => router.replace('/home')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'center',
  },
});
