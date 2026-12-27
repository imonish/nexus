import { Asset } from 'expo-asset';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';

import { useTalk } from '@/lib/assistant/talk';
import { parseStageMessage, stateScript } from '@/lib/lion/messages';

import type { LionStageProps } from './types';

/**
 * The live 3D lion: one offline page (assets/lion/stage.html) in a WebView,
 * because WebGL draws its 127,000 soft points fast and needs no new native
 * library. (LionStage.web.tsx is the browser version.)
 */
export function LionStage({ state, onMessage }: LionStageProps) {
  const [uri, setUri] = useState<string | null>(null);
  const web = useRef<WebView<object>>(null);
  const greeted = useRef(false);

  useEffect(() => {
    let open = true;
    // Android keeps bundled files inside the APK; this copies the page to a real file once.
    Asset.fromModule(require('../../assets/lion/stage.html'))
      .downloadAsync()
      .then(({ localUri }) => {
        if (!open) return;
        if (localUri) setUri(localUri);
        else onMessage({ type: 'failed', reason: 'The lion file is missing' });
      })
      .catch(
        () => open && onMessage({ type: 'failed', reason: 'The lion file could not be read' }),
      );
    return () => {
      open = false;
    };
  }, [onMessage]);

  const script = stateScript(state);
  useEffect(() => {
    if (greeted.current) web.current?.injectJavaScript(script);
  }, [script]);

  // The voice level changes many times a second, so it skips React.
  useEffect(
    () =>
      useTalk.subscribe(({ level }, before) => {
        if (level === before.level) return;
        web.current?.injectJavaScript(`window.NexusLion&&window.NexusLion.level(${level});true;`);
      }),
    [],
  );

  if (!uri) return null;
  return (
    <WebView
      ref={web}
      source={{ uri }}
      // Only this one file may ever open here.
      originWhitelist={['file://*']}
      onShouldStartLoadWithRequest={(request) => request.url === uri}
      allowFileAccess
      setSupportMultipleWindows={false}
      onMessage={(event) => {
        const message = parseStageMessage(event.nativeEvent.data);
        if (!message) return;
        if (message.type === 'hello') {
          greeted.current = true;
          web.current?.injectJavaScript(script);
        }
        onMessage(message);
      }}
      onError={() => onMessage({ type: 'failed', reason: 'The lion page did not open' })}
      onRenderProcessGone={() => onMessage({ type: 'failed', reason: 'Android closed the lion' })}
      scrollEnabled={false}
      overScrollMode="never"
      showsVerticalScrollIndicator={false}
      showsHorizontalScrollIndicator={false}
      textZoom={100}
      androidLayerType="hardware"
      importantForAccessibility="no-hide-descendants"
      style={styles.web}
    />
  );
}

const styles = StyleSheet.create({
  web: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#000000',
  },
});
