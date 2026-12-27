import { Asset } from 'expo-asset';
import { useEffect, useRef } from 'react';

import { useTalk } from '@/lib/assistant/talk';
import { parseStageMessage, type StageState } from '@/lib/lion/messages';

import type { LionStageProps } from './types';

type LionWindow = Window & {
  NexusLion?: { set: (state: StageState) => void; level: (value: number) => void };
};

/** The browser version of LionStage: the same page, in an iframe. */
export function LionStage({ state, onMessage }: LionStageProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const latest = useRef(state);
  const page = () => (frame.current?.contentWindow as LionWindow | null)?.NexusLion;

  useEffect(() => {
    latest.current = state;
    page()?.set(state);
  }, [state]);

  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return;
      const message = parseStageMessage(event.data);
      if (!message) return;
      if (message.type === 'hello') page()?.set(latest.current);
      onMessage(message);
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [onMessage]);

  useEffect(
    () =>
      useTalk.subscribe(({ level }, before) => {
        if (level !== before.level) page()?.level(level);
      }),
    [],
  );

  return (
    <iframe
      ref={frame}
      title="A lion, live in 3D, watching over your devices"
      src={Asset.fromModule(require('../../assets/lion/stage.html')).uri}
      tabIndex={-1}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }}
    />
  );
}
