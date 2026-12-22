import {
  CircleCheck,
  CircleDashed,
  CircleSlash,
  CircleX,
  ShieldX,
  TimerOff,
  type LucideIcon,
} from 'lucide-react-native';

import { ListRow } from '@/components/ListRow';
import { AppText } from '@/components/ui';
import type { Tone } from '@/constants/theme';
import type { AuditEntry, AuditStatus } from '@/lib/api/types';

/** Done is the normal case, so only the others get a word on the right. */
const LOOK: Record<AuditStatus, { icon: LucideIcon; tone: Tone; label?: string }> = {
  done: { icon: CircleCheck, tone: 'accent' },
  failed: { icon: CircleX, tone: 'danger', label: 'Failed' },
  refused: { icon: ShieldX, tone: 'warning', label: 'Refused' },
  cancelled: { icon: CircleSlash, tone: 'neutral', label: 'Cancelled' },
  expired: { icon: TimerOff, tone: 'neutral', label: 'No answer' },
  running: { icon: CircleDashed, tone: 'warning', label: 'Running' },
  needs_confirmation: { icon: CircleDashed, tone: 'warning', label: 'Waiting' },
  queued: { icon: CircleDashed, tone: 'neutral', label: 'Queued' },
};

/** One line of the audit log: what, on which device, by whom and when, and why if it failed. */
export function ActivityRow({ entry, when }: { entry: AuditEntry; when: string }) {
  const { icon, tone, label } = LOOK[entry.status];
  const facts = [entry.device_name, entry.by, when].filter(Boolean).join(' · ');
  return (
    <ListRow
      icon={icon}
      iconTone={tone}
      title={entry.action}
      subtitle={entry.note ? `${facts}\n${entry.note}` : facts}
      right={
        label ? (
          <AppText variant="caption" tone="secondary">
            {label}
          </AppText>
        ) : undefined
      }
    />
  );
}
