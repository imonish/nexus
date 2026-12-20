import { CircleAlert, CircleCheck, Info, type LucideIcon } from 'lucide-react-native';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, motion, radii, spacing } from '@/constants/theme';
import { errorHaptic, successHaptic } from '@/lib/haptics';

import { AppText } from './AppText';
import { GlassSurface } from './GlassSurface';

export type ToastTone = 'success' | 'error' | 'info';

export type ToastOptions = {
  message: string;
  tone?: ToastTone;
  durationMs?: number;
};

type ActiveToast = Required<ToastOptions> & { id: number };

export type ToastApi = {
  show: (options: ToastOptions | string) => void;
  hide: () => void;
};

const ToastContext = createContext<ToastApi | null>(null);

const TONE: Record<ToastTone, { icon: LucideIcon; color: string }> = {
  success: { icon: CircleCheck, color: colors.success },
  error: { icon: CircleAlert, color: colors.danger },
  info: { icon: Info, color: colors.accent },
};

/** Holds the one visible toast. Wrap the app once, then call `useToast().show(...)`. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ActiveToast | null>(null);
  const nextId = useRef(0);

  const hide = useCallback(() => setToast(null), []);

  const show = useCallback((options: ToastOptions | string) => {
    const input = typeof options === 'string' ? { message: options } : options;
    nextId.current += 1;
    const next: ActiveToast = {
      tone: input.tone ?? 'info',
      durationMs: input.durationMs ?? 2600,
      message: input.message,
      id: nextId.current,
    };
    setToast(next);
    if (next.tone === 'success') successHaptic();
    if (next.tone === 'error') errorHaptic();
    AccessibilityInfo.announceForAccessibility(next.message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(
      () => setToast((current) => (current?.id === toast.id ? null : current)),
      toast.durationMs,
    );
    return () => clearTimeout(timer);
  }, [toast]);

  const api = useMemo(() => ({ show, hide }), [show, hide]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <ToastViewport toast={toast} onDismiss={hide} />
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast must be used inside <ToastProvider>.');
  return api;
}

function ToastViewport({ toast, onDismiss }: { toast: ActiveToast | null; onDismiss: () => void }) {
  const insets = useSafeAreaInsets();
  if (!toast) return null;
  const { icon: Icon, color } = TONE[toast.tone];

  return (
    <View style={[styles.viewport, { top: insets.top + spacing.sm }]}>
      <Animated.View
        key={toast.id}
        entering={FadeInUp.duration(motion.base)}
        // A quick exit keeps a replaced toast from overlapping the new one for long.
        exiting={FadeOutUp.duration(motion.press)}
        style={styles.toastWrap}>
        <Pressable onPress={onDismiss} accessibilityRole="alert" accessibilityHint="Tap to dismiss">
          <GlassSurface radius={radii.pill} strong style={styles.toast}>
            <Icon size={20} color={color} strokeWidth={2.2} />
            <AppText variant="subhead" style={styles.message} numberOfLines={2}>
              {toast.message}
            </AppText>
          </GlassSurface>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  viewport: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    alignItems: 'center',
    pointerEvents: 'box-none',
  },
  toastWrap: {
    maxWidth: 440,
    width: '100%',
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xl,
  },
  message: {
    flex: 1,
  },
});
