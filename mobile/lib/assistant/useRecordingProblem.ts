import { useCallback } from 'react';

import { useToast } from '@/components/ui';
import { errorHaptic } from '@/lib/haptics';

import type { RecordingResult } from './useVoiceRecorder';

/** Says why a recording did not become a question. The two mics share these words. */
export function useRecordingProblem(): (
  result: Exclude<RecordingResult, { kind: 'audio' }>,
) => void {
  const toast = useToast();
  return useCallback(
    (result) => {
      switch (result.kind) {
        case 'too_short':
          toast.show({ tone: 'info', message: 'Hold the mic while you talk, then let go.' });
          return;
        case 'no_permission':
          errorHaptic();
          toast.show({
            tone: 'error',
            message: 'Nexus needs the microphone for voice questions. Allow it in Settings.',
          });
          return;
        case 'failed':
          errorHaptic();
          toast.show({ tone: 'error', message: "Couldn't record. Try again, or type instead." });
          return;
        case 'cancelled':
          return;
      }
    },
    [toast],
  );
}
