import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Circle,
  type LucideIcon,
  ShieldCheck,
  X,
} from 'lucide-react-native';

import { AnimatedIcon } from './AnimatedIcon';

// react-native-paper asks for icons by Material name (back arrow, chip check mark, list icons).
// This maps those names to Lucide so the whole app uses one icon set.
const ICONS: Record<string, LucideIcon> = {
  'arrow-left': ArrowLeft,
  check: Check,
  close: X,
  'chevron-right': ChevronRight,
  'chevron-down': ChevronDown,
  'menu-down': ChevronDown,
  'shield-key-outline': ShieldCheck,
};

export function PaperIcon({ name, color, size }: { name: unknown; color?: string; size: number }) {
  const icon = ICONS[String(name)] ?? Circle;
  return <AnimatedIcon icon={icon} color={color} size={size} />;
}
