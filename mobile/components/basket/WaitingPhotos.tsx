import { Clock } from 'lucide-react-native';

import { ListRow } from '@/components/ListRow';
import { GlassCard, GlassPill, useToast } from '@/components/ui';
import { toUserMessage } from '@/lib/api/errors';
import { useProcessBasket } from '@/lib/hooks/mutations';

/** Photos are read at night, one model at a time (NX-1304). This starts it now. */
export function WaitingPhotos({ count }: { count: number }) {
  const toast = useToast();
  const start = useProcessBasket();
  if (count === 0) return null;
  const readNow = () =>
    start.mutate(undefined, {
      onSuccess: () =>
        toast.show({
          tone: 'info',
          message: 'Your hub is reading them. Until it is done, the assistant answers slowly.',
        }),
      onError: (error) => toast.show({ tone: 'error', message: toUserMessage(error) }),
    });
  return (
    <GlassCard padding={0}>
      <ListRow
        icon={Clock}
        iconTone="warning"
        title={count === 1 ? '1 photo is waiting' : `${count} photos are waiting`}
        subtitle="Your hub reads them tonight"
        right={
          <GlassPill label="Read now" size="sm" disabled={start.isPending} onPress={readNow} />
        }
      />
    </GlassCard>
  );
}
