import {
  Clapperboard,
  Gamepad2,
  House,
  Moon,
  Sparkles,
  Target,
  type LucideIcon,
} from 'lucide-react-native';

import { colors } from './theme';

export type SceneLook = { label: string; icon: LucideIcon; tint: string };

/** How well-known scenes look. What they do is set on the hub (SCENES in its .env). */
const LOOKS: Record<string, SceneLook> = {
  home: { label: "I'm home", icon: House, tint: colors.accent },
  focus: { label: 'Focus', icon: Target, tint: colors.accent },
  gaming: { label: 'Gaming', icon: Gamepad2, tint: colors.success },
  movie: { label: 'Movie', icon: Clapperboard, tint: colors.warning },
  sleep: { label: 'Sleep', icon: Moon, tint: '#BF5AF2' },
};

/** Any other name still gets a tile: "deep-work" → "Deep work". */
export function sceneLook(id: string): SceneLook {
  const words = id.replace(/[-_]+/g, ' ').trim();
  return (
    LOOKS[id] ?? {
      label: words.charAt(0).toUpperCase() + words.slice(1),
      icon: Sparkles,
      tint: colors.accent,
    }
  );
}
