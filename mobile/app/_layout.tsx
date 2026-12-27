import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { DarkTheme, SplashScreen, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';

// Registers the background location task. It must load before anything else runs.
import '@/lib/agent/backgroundTask';

import { ActionFlowProvider } from '@/components/actions/ActionFlowProvider';
import { RingAlarm } from '@/components/agent/RingAlarm';
import { GlassBackground, ToastProvider } from '@/components/ui';
import { fontFiles } from '@/constants/fonts';
import { appearance, colors } from '@/constants/theme';
import { useRoutineReminders } from '@/lib/reminders/useRoutineReminders';
import { usePhoneAgent } from '@/lib/agent/usePhoneAgent';
import { useRealtime } from '@/lib/hooks/useRealtime';
import { queryClient } from '@/lib/queryClient';
import { selectIsReady, useSession } from '@/lib/store/session';

// Keep the splash screen up until the saved session has been read from secure storage.
SplashScreen.preventAutoHideAsync().catch(() => {});

// Black root view, so nothing white flashes behind transitions or the keyboard.
SystemUI.setBackgroundColorAsync(colors.background).catch(() => {});

/** Transparent navigation backgrounds let the glow background show through every screen. */
const navigationTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    primary: colors.accent,
    background: 'transparent',
    card: 'transparent',
    text: colors.text,
    border: colors.glass.border,
  },
};

export default function RootLayout() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider value={navigationTheme}>
        <GlassBackground>
          <ToastProvider>
            <RootNavigator />
          </ToastProvider>
        </GlassBackground>
        <StatusBar style={appearance.statusBar} />
      </ThemeProvider>
    </QueryClientProvider>
  );
}

/**
 * The pairing gate. Until the phone is paired (or in demo mode) and has a PIN,
 * only the pairing screen exists. Afterwards only the app does.
 * `Stack.Protected` takes the other screens out of navigation completely, so a
 * deep link or the back button can't get around it.
 */
function RootNavigator() {
  const hydrated = useSession((state) => state.hydrated);
  const ready = useSession(selectIsReady);
  const [fontsLoaded, fontError] = useFonts(fontFiles);
  // If the font can't be read, the phone's own font still works.
  const drawable = hydrated && (fontsLoaded || fontError !== null);

  useEffect(() => {
    void useSession.getState().hydrate();
  }, []);

  useEffect(() => {
    if (drawable) SplashScreen.hide();
  }, [drawable]);

  // The splash screen still covers everything until we know the session and have the font.
  if (!drawable) return null;

  return (
    // One confirm sheet for every screen that controls a device (tabs and device detail).
    <ActionFlowProvider>
      {ready ? <LiveConnection /> : null}
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: 'transparent' },
          // Screens are see-through, so a cross-fade looks cleaner than a slide.
          animation: 'fade',
        }}>
        <Stack.Protected guard={!ready} redirectTo="(tabs)">
          <Stack.Screen name="pairing" />
        </Stack.Protected>
        <Stack.Protected guard={ready} redirectTo="pairing">
          <Stack.Screen name="index" />
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="device/[id]" />
          <Stack.Screen name="find-phone" />
          <Stack.Screen name="reports" />
          <Stack.Screen name="activity" />
        </Stack.Protected>
      </Stack>
    </ActionFlowProvider>
  );
}

/**
 * The live WebSocket connection to the hub and the phone agent. They only
 * mount once the phone is paired and has a PIN, so they start after setup and
 * stop again on unpair. The ring alarm can appear over any screen.
 */
function LiveConnection() {
  useRealtime();
  usePhoneAgent();
  useRoutineReminders();
  return <RingAlarm />;
}
