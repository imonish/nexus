import type { StageMessage, StageState } from '@/lib/lion/messages';

export type LionStageProps = {
  state: StageState;
  onMessage: (message: StageMessage) => void;
};
