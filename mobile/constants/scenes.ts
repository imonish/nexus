import { Clapperboard, Gamepad2, Moon, Target, type LucideIcon } from 'lucide-react-native';

import { colors } from './theme';

export type SceneId = 'focus' | 'gaming' | 'movie' | 'sleep';

export type Scene = {
  id: SceneId;
  label: string;
  icon: LucideIcon;
  tint: string;
  /** Read out by screen readers. What each scene does is set up on the hub. */
  hint: string;
};

/** One-tap presets on Home. Each sends `{ type: "scene", params: { scene: id } }` to a laptop. */
export const SCENES: readonly Scene[] = [
  {
    id: 'focus',
    label: 'Focus',
    icon: Target,
    tint: colors.accent,
    hint: 'Quiets distractions on the laptop.',
  },
  {
    id: 'gaming',
    label: 'Gaming',
    icon: Gamepad2,
    tint: colors.success,
    hint: 'Frees up the laptop for games.',
  },
  {
    id: 'movie',
    label: 'Movie',
    icon: Clapperboard,
    tint: colors.warning,
    hint: 'Sets the laptop up for watching.',
  },
  {
    id: 'sleep',
    label: 'Sleep',
    icon: Moon,
    tint: '#BF5AF2',
    hint: 'Winds the laptop down for the night.',
  },
];
