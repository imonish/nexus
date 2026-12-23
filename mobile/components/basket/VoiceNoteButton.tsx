import { Mic, Square } from 'lucide-react-native';
import { useEffect } from 'react';

import { GlassButton, useToast } from '@/components/ui';
import type { UploadFile } from '@/lib/api/types';
import { useVoiceRecorder, type RecordingResult } from '@/lib/assistant/useVoiceRecorder';
import { formatDuration } from '@/lib/format';
import { errorHaptic, selectionHaptic } from '@/lib/haptics';

/** About 300 spoken words: they fit in one note. */
export const MAX_VOICE_NOTE_MS = 120_000;

/**
 * Speak a diary entry: tap to start, tap again to save. Not hold-to-talk like the assistant,
 * because nobody wants to hold a button for a minute. Closing the sheet throws it away.
 */
export function VoiceNoteButton({
  saving,
  disabled,
  onRecorded,
  onRecording,
}: {
  saving: boolean;
  disabled: boolean;
  onRecorded: (audio: UploadFile) => void;
  /** Recording started or stopped. */
  onRecording: (recording: boolean) => void;
}) {
  const toast = useToast();
  const onResult = (result: RecordingResult) => {
    switch (result.kind) {
      case 'audio':
        onRecorded(result.file);
        return;
      case 'too_short':
        toast.show({ tone: 'info', message: 'Tap once, talk, then tap again to save.' });
        return;
      case 'no_permission':
        errorHaptic();
        toast.show({
          tone: 'error',
          message: 'Nexus needs the microphone for voice notes. Allow it in Settings.',
        });
        return;
      case 'failed':
        errorHaptic();
        toast.show({ tone: 'error', message: "Couldn't record. Try again, or type instead." });
        return;
      case 'cancelled':
        return;
    }
  };
  const voice = useVoiceRecorder(onResult, MAX_VOICE_NOTE_MS);

  useEffect(() => onRecording(voice.recording), [onRecording, voice.recording]);

  const toggle = () => {
    selectionHaptic();
    void (voice.recording ? voice.finish() : voice.start());
  };

  return (
    <GlassButton
      label={
        saving
          ? 'Writing it down…'
          : voice.recording
            ? `Stop and save · ${formatDuration(voice.durationMs)}`
            : 'Speak it instead'
      }
      icon={voice.recording ? Square : Mic}
      variant={voice.recording ? 'danger' : 'glass'}
      fullWidth
      loading={saving}
      disabled={disabled}
      onPress={toggle}
    />
  );
}
