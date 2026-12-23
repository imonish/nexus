import {
  Camera,
  ChevronLeft,
  Image as ImageIcon,
  Receipt,
  StickyNote,
  Utensils,
  type LucideIcon,
} from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import {
  AppText,
  BottomSheet,
  GlassButton,
  GlassTextField,
  PressableScale,
  useToast,
} from '@/components/ui';
import { colors, radii, spacing, toneColors, withAlpha, type Tone } from '@/constants/theme';
import { toUserMessage } from '@/lib/api/errors';
import type { UploadFile } from '@/lib/api/types';
import { NOTE_MAX } from '@/lib/basket/limits';
import { pickPhoto, type PhotoSource } from '@/lib/basket/pickPhoto';
import { errorHaptic, successHaptic } from '@/lib/haptics';
import { useAddBasketNote, useAddBasketPhoto, useAddVoiceNote } from '@/lib/hooks/mutations';

import { VoiceNoteButton } from './VoiceNoteButton';

type Kind = 'meal' | 'receipt' | 'note';
type Step = 'choose' | Kind;

const KINDS: { kind: Kind; title: string; detail: string; icon: LucideIcon; tone: Tone }[] = [
  {
    kind: 'meal',
    title: 'Meal',
    detail: 'Photo → foods and calories',
    icon: Utensils,
    tone: 'warning',
  },
  {
    kind: 'receipt',
    title: 'Receipt',
    detail: 'Photo → shop, amount, category',
    icon: Receipt,
    tone: 'accent',
  },
  {
    kind: 'note',
    title: 'Note',
    detail: 'Type or speak, find it later',
    icon: StickyNote,
    tone: 'success',
  },
];

/** Add to the basket in two taps: pick what it is, then take a photo or type. */
export function AddToBasketSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const toast = useToast();
  const [step, setStep] = useState<Step>('choose');
  const [note, setNote] = useState('');
  const [recording, setRecording] = useState(false);
  const [picking, setPicking] = useState<PhotoSource | null>(null);
  const addPhoto = useAddBasketPhoto();
  const addNote = useAddBasketNote();
  const addVoice = useAddVoiceNote();
  const busy = addPhoto.isPending || addNote.isPending || addVoice.isPending || picking !== null;

  const close = () => {
    if (busy) return;
    onClose();
    // Reset after the slide-out, so the sheet doesn't jump while closing.
    setTimeout(() => {
      setStep('choose');
      setNote('');
    }, 300);
  };

  const fail = (error: unknown) => {
    errorHaptic();
    toast.show({ tone: 'error', message: toUserMessage(error) });
  };

  const addFrom = async (kind: 'meal' | 'receipt', source: PhotoSource) => {
    setPicking(source);
    const picked = await pickPhoto(source).catch(() => null);
    setPicking(null);
    if (!picked) return fail(new Error('picker'));
    if (picked.kind === 'cancelled') return;
    if (picked.kind === 'denied') {
      toast.show({
        tone: 'error',
        message:
          source === 'camera'
            ? 'Nexus needs the camera for this. Allow it in Settings.'
            : 'Nexus needs access to your photos for this. Allow it in Settings.',
      });
      return;
    }
    addPhoto.mutate(
      { kind, image: picked.file },
      {
        onSuccess: () => {
          successHaptic();
          toast.show({
            tone: 'success',
            message: kind === 'meal' ? 'Meal added to the queue.' : 'Receipt added to the queue.',
          });
          close();
        },
        onError: fail,
      },
    );
  };

  const saveNote = () =>
    addNote.mutate(note, {
      onSuccess: () => {
        successHaptic();
        toast.show({ tone: 'success', message: 'Note saved.' });
        close();
      },
      onError: fail,
    });

  const saveVoice = (audio: UploadFile) =>
    addVoice.mutate(audio, {
      onSuccess: (item) => {
        successHaptic();
        // What the hub heard, so a mistake is noticed at once. Tap the note to correct it.
        const text = item.text ?? '';
        const heard = text.length > 80 ? `${text.slice(0, 80)}…` : text;
        toast.show({ tone: 'success', message: `Saved: “${heard}”` });
        close();
      },
      onError: fail,
    });

  const title =
    step === 'choose' ? 'Add to basket' : KINDS.find((entry) => entry.kind === step)?.title;

  return (
    <BottomSheet visible={visible} onClose={close} dismissible={!busy} title={title}>
      {step !== 'choose' ? (
        <Pressable
          onPress={() => setStep('choose')}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={8}
          style={styles.back}>
          <ChevronLeft size={16} color={colors.accent} strokeWidth={2.4} />
          <AppText variant="subhead" tone="accent" weight="600">
            Back
          </AppText>
        </Pressable>
      ) : null}

      {step === 'choose' ? (
        <View style={styles.kinds}>
          {KINDS.map((entry) => {
            const color = toneColors[entry.tone];
            return (
              <PressableScale
                key={entry.kind}
                onPress={() => setStep(entry.kind)}
                accessibilityRole="button"
                accessibilityLabel={`${entry.title}: ${entry.detail}`}
                style={styles.kind}>
                <View style={[styles.kindIcon, { backgroundColor: withAlpha(color, 0.16) }]}>
                  <entry.icon size={24} color={color} strokeWidth={2} />
                </View>
                <View style={styles.flex}>
                  <AppText variant="headline">{entry.title}</AppText>
                  <AppText variant="footnote" tone="secondary">
                    {entry.detail}
                  </AppText>
                </View>
              </PressableScale>
            );
          })}
        </View>
      ) : step === 'note' ? (
        <View style={styles.body}>
          <GlassTextField
            label="Note"
            value={note}
            onChangeText={setNote}
            placeholder="e.g. Service the bike on Friday"
            multiline
            maxLength={NOTE_MAX}
            helper="Search finds notes by meaning, not just exact words."
            editable={!busy}
          />
          <GlassButton
            label="Save note"
            variant="primary"
            fullWidth
            loading={addNote.isPending}
            disabled={busy || recording || note.trim().length === 0}
            onPress={saveNote}
          />
          <VoiceNoteButton
            saving={addVoice.isPending}
            disabled={busy}
            onRecorded={saveVoice}
            onRecording={setRecording}
          />
        </View>
      ) : (
        <View style={styles.body}>
          <AppText variant="callout" tone="secondary">
            {step === 'meal'
              ? 'Get the whole plate in the frame. Your hub lists the foods and estimates the calories.'
              : 'Lay the receipt flat with the total visible. Your hub reads the shop, the amount and the category.'}
          </AppText>
          <GlassButton
            label="Take photo"
            icon={Camera}
            variant="primary"
            fullWidth
            loading={picking === 'camera' || (addPhoto.isPending && picking === null)}
            disabled={busy}
            onPress={() => void addFrom(step, 'camera')}
          />
          <GlassButton
            label="Choose from photos"
            icon={ImageIcon}
            fullWidth
            loading={picking === 'library'}
            disabled={busy}
            onPress={() => void addFrom(step, 'library')}
          />
        </View>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  kinds: {
    gap: spacing.sm,
  },
  kind: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radii.control + 4,
    backgroundColor: colors.wash,
  },
  kindIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: {
    flex: 1,
    gap: 2,
  },
  body: {
    gap: spacing.md,
  },
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginBottom: spacing.md,
    alignSelf: 'flex-start',
  },
});
