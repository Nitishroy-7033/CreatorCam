import { TimerOff } from 'lucide-react-native';
import { View } from 'react-native';

import { AnimatedIcon } from '../../../components/AnimatedIcon';
import { BigValue, OptionCards } from '../../../components/OptionCards';
import { Sheet } from '../../../components/Sheet';
import { ACCENT, flashOptions, type FlashChoice, RATIOS, TIMERS } from '../constants';
import type { PhotoSize } from '../data/photoSizes';
import { styles } from '../CameraScreen.styles';

export type PickSheetName = 'flash' | 'timer' | 'ratio' | 'resolution';

type Props = {
  /** The open sheet, if it is one of these. */
  open: string | null;
  onClose: () => void;
  flash: FlashChoice;
  onFlash: (v: FlashChoice) => void;
  /** Front camera: offers the screen ring light too. */
  front?: boolean;
  timer: number;
  onTimer: (v: number) => void;
  ratioKey: string;
  onRatio: (v: string) => void;
  resolution: string;
  onResolution: (v: string) => void;
  isVideo: boolean;
  videoResolutions: readonly string[];
  photoSizes: PhotoSize[];
};

/** The camera's one-choice sheets: flash, timer, aspect ratio and resolution. A pick closes the sheet. */
export function PickSheets(p: Props) {
  // A short wait so the picked card shows its selected state before the sheet slides away.
  const pick = <T,>(apply: (v: T) => void) => (v: T) => {
    apply(v);
    setTimeout(p.onClose, 320);
  };

  return (
    <>
      <Sheet visible={p.open === 'flash'} title="Flash" onClose={p.onClose}>
        <OptionCards
          value={p.flash}
          onPick={pick(p.onFlash)}
          options={flashOptions(!!p.front).map((o) => ({
            value: o.mode,
            label: o.label,
            caption: o.label,
            visual: (on) => <AnimatedIcon icon={o.icon} size={26} color={on ? ACCENT : '#FFF'} motion="zap" trigger={on} />,
          }))}
        />
      </Sheet>

      <Sheet visible={p.open === 'timer'} title="Timer" onClose={p.onClose}>
        <OptionCards
          value={p.timer}
          onPick={pick(p.onTimer)}
          options={TIMERS.map((t) => ({
            value: t,
            label: t ? `${t} seconds` : 'Off',
            caption: t ? 'seconds' : 'Off',
            visual: (on) =>
              t ? <BigValue value={`${t}`} on={on} /> : <AnimatedIcon icon={TimerOff} size={26} color={on ? ACCENT : '#FFF'} motion="wiggle" trigger={on} />,
          }))}
        />
      </Sheet>

      <Sheet visible={p.open === 'ratio'} title="Aspect Ratio" onClose={p.onClose}>
        <OptionCards
          value={p.ratioKey}
          onPick={pick(p.onRatio)}
          options={RATIOS.map((r) => ({
            value: r.key,
            label: r.key,
            caption: r.key,
            visual: (on) => <View style={[styles.ratioShape, { width: r.shape[0], height: r.shape[1] }, on && { borderColor: ACCENT }]} />,
          }))}
        />
      </Sheet>

      <Sheet visible={p.open === 'resolution'} title={p.isVideo ? 'Video Resolution' : 'Photo Resolution'} onClose={p.onClose}>
        <OptionCards
          value={p.resolution}
          onPick={pick(p.onResolution)}
          options={
            p.isVideo
              ? p.videoResolutions.map((r) => ({
                  value: r,
                  label: r,
                  caption: r === '4K' ? 'Sharpest' : r === '1440p' ? 'Quad HD' : r === '1080p' ? 'Full HD' : 'Smallest',
                  visual: (on) => <BigValue value={r.replace('p', '')} unit={r.endsWith('p') ? 'p' : undefined} on={on} />,
                }))
              : p.photoSizes.map((s) => ({
                  value: s.label,
                  label: s.label,
                  caption: s.size.replace('x', ' × '),
                  visual: (on) => <BigValue value={s.label.replace('MP', '')} unit="MP" on={on} />,
                }))
          }
        />
      </Sheet>
    </>
  );
}
