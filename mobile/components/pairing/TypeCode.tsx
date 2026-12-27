import { Keyboard, Link2 } from 'lucide-react-native';
import { useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { GlassButton, GlassCard, GlassTextField } from '@/components/ui';
import { spacing } from '@/constants/theme';
import { parseHubUrl } from '@/lib/api/hubUrl';
import { formatCode, isFullCode, type JoinOffer } from '@/lib/hub/joinCode';

type TypeCodeProps = {
  hub: string;
  loading: boolean;
  disabled: boolean;
  onChange: () => void;
  onJoin: (offer: JoinOffer) => void;
};

/** For a phone whose camera can't do it: the address and the code, by hand. */
export function TypeCode({ hub, loading, disabled, onChange, onJoin }: TypeCodeProps) {
  const codeRef = useRef<ComponentRef<typeof TextInput>>(null);
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState(hub);
  const [touched, setTouched] = useState(false);
  const [code, setCode] = useState('');
  const hubUrl = parseHubUrl(address);

  if (!open) {
    return (
      <GlassButton
        label="Type a code instead"
        icon={Keyboard}
        fullWidth
        disabled={disabled}
        onPress={() => setOpen(true)}
      />
    );
  }
  const submit = () => {
    if (hubUrl && isFullCode(code)) onJoin({ hubUrl, code });
  };
  return (
    <GlassCard>
      <View style={styles.form}>
        <GlassTextField
          label="Laptop address"
          value={address}
          onChangeText={(text) => {
            setAddress(text);
            onChange();
          }}
          onBlur={() => setTouched(true)}
          placeholder="100.101.102.103:8000"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          inputMode="url"
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => codeRef.current?.focus()}
          error={
            touched && address.trim() !== '' && !hubUrl
              ? 'Copy it as the laptop shows it, for example 100.101.102.103:8000'
              : null
          }
        />
        <GlassTextField
          ref={codeRef}
          label="Code"
          value={code}
          onChangeText={(text) => {
            setCode(formatCode(text));
            onChange();
          }}
          placeholder="K7MP-2XQA"
          autoCapitalize="characters"
          autoCorrect={false}
          autoComplete="off"
          importantForAutofill="no"
          returnKeyType="done"
          onSubmitEditing={submit}
          helper="Both are under the QR code. The code works once, for 10 minutes."
        />
        <GlassButton
          label="Connect"
          variant="primary"
          icon={Link2}
          fullWidth
          loading={loading}
          disabled={disabled || !hubUrl || !isFullCode(code)}
          onPress={submit}
        />
      </View>
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  form: {
    gap: spacing.xl,
  },
});
