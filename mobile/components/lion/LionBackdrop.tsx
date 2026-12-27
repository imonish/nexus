import { useCallback, useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { useToast } from '@/components/ui';
import type { StageMessage, StageState } from '@/lib/lion/messages';
import { beginLionStart, endLionStart, useLion } from '@/lib/lion/store';

import { LionStage } from './LionStage';

type LionBackdropProps = {
  state: StageState;
  /** The sun was dragged across the sky (Daylight). */
  onHour: (hour: number) => void;
  /** Where the lion's middle is, in px from the top. The voice text goes there. */
  onMiddle: (y: number) => void;
  /** Whether the live lion is drawing. False means the still picture is showing. */
  onLive: (live: boolean) => void;
};

/** Longer than any phone needs to start the lion. After that, something is wrong. */
const START_LIMIT_MS = 20_000;

const STILL = require('../../assets/lion/still.jpg');

/**
 * Everything behind Home: the live lion, or a still picture of it when live 3D
 * is switched off, can't start, or is too slow on this phone. Home itself works
 * the same either way.
 */
export function LionBackdrop({ state, onHour, onMiddle, onLive }: LionBackdropProps) {
  const toast = useToast();
  const wanted = useLion((lion) => lion.motion) === 'live';
  const setMotion = useLion((lion) => lion.setMotion);
  const setDay = useLion((lion) => lion.setDay);
  const [allowed, setAllowed] = useState(false);
  const [broken, setBroken] = useState(false);
  const [ready, setReady] = useState(false);
  const { running } = state;

  // Count the start before anything heavy loads (see beginLionStart).
  const begun = useRef(false);
  useEffect(() => {
    if (!wanted || !running || begun.current) return;
    const timer = setTimeout(() => {
      begun.current = true;
      if (beginLionStart()) return setAllowed(true);
      toast.show({
        message: 'The live lion did not start twice, so Nexus shows a picture. Change it in More.',
        durationMs: 5_000,
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [wanted, running, toast]);
  // Leaving Home, or the app, before the lion is ready is not a failed start.
  useEffect(() => {
    if (!running && begun.current) endLionStart();
  }, [running]);

  const live = wanted && allowed && !broken;
  useEffect(() => onLive(live && ready), [live, ready, onLive]);

  // A page that never answers at all can't say that it failed.
  const waiting = live && running && !ready;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => {
      endLionStart();
      setBroken(true);
    }, START_LIMIT_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  const onMessage = useCallback(
    (message: StageMessage) => {
      switch (message.type) {
        case 'ready':
          endLionStart();
          setReady(true);
          return;
        case 'failed':
          if (__DEV__) console.warn('Live lion stopped:', message.reason);
          endLionStart();
          setReady(false);
          setBroken(true);
          setDay(false);
          return;
        case 'slow':
          setMotion('still');
          setReady(false);
          toast.show({
            message: 'Live 3D is slow on this phone, so Nexus shows a picture. Change it in More.',
            durationMs: 5_000,
          });
          return;
        case 'hour':
          onHour(message.hour);
          return;
        case 'day':
          setDay(message.day);
          return;
        case 'mid':
          onMiddle(message.y);
          return;
        case 'hello':
          return;
      }
    },
    [onHour, onMiddle, setDay, setMotion, toast],
  );

  return (
    <View style={styles.root}>
      {live ? (
        <LionStage state={state} onMessage={onMessage} />
      ) : (
        <Animated.View entering={FadeIn.duration(600)} style={StyleSheet.absoluteFill}>
          <Image
            source={STILL}
            resizeMode="cover"
            accessibilityIgnoresInvertColors
            style={[styles.still, state.live ? null : styles.lost]}
          />
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#000000',
  },
  still: {
    width: '100%',
    height: '100%',
  },
  lost: {
    opacity: 0.25,
  },
});
