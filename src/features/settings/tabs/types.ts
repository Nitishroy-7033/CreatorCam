import type { LucideIcon } from 'lucide-react-native';
import type { ReactNode } from 'react';

import type { PageKey } from '../pages';

/** What every tab needs from the settings screen. */
export type TabProps = {
  /** A row that opens the page of one setting and shows its current value. */
  link: (key: PageKey, icon: LucideIcon, title: string, options?: { hint?: string; last?: boolean; thumb?: ReactNode }) => ReactNode;
};
