import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** True unless the app is in the background. */
export function useAppInForeground(): boolean {
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) =>
      setForeground(state !== 'background'),
    );
    return () => subscription.remove();
  }, []);
  return foreground;
}
