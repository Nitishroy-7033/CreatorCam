import { Aperture, Crop, FileImage, Focus, Hand, Image as ImageIcon, Sparkles, Sun, Timer, Volume2, Zap } from 'lucide-react-native';

import { canSaveHeic } from '../storage';
import { StagedList } from '../components/StagedList';
import { Section, ToggleRow } from '../components/SettingRows';
import type { TabProps } from './types';

/** Settings that only change photos. */
export function PhotoTab({ link }: TabProps) {
  return (
    <StagedList>
      <Section title="PICTURE">
        {link('photoResolution', ImageIcon, 'Photo Resolution')}
        {link('photoRatio', Crop, 'Aspect Ratio', { hint: 'Only for photos' })}
        {link('photoQuality', Aperture, 'Photo Quality', { hint: 'Lower quality makes smaller files' })}
        {canSaveHeic() && link('photoFormat', FileImage, 'Photo Format')}
        <ToggleRow k="mergeHdr" icon={Sun} title="HDR" hint="Mixes three photos, so bright windows and dark corners both show. Takes longer: hold still. Only in Photo mode" />
        {link('defaultFilter', Sparkles, 'Default Filter', { hint: 'Also used when you open Video', last: true })}
      </Section>

      <Section title="TAKING THE PHOTO">
        {link('defaultTimer', Timer, 'Default Timer', { hint: 'Also used when you open Video' })}
        <ToggleRow k="tapToShoot" icon={Hand} title="Tap Screen to Shoot" hint="Tapping the preview takes a photo" />
        <ToggleRow k="autofocus" icon={Focus} title="Continuous Autofocus" />
        <ToggleRow k="shutterSound" icon={Volume2} title="Shutter Sound" />
        <ToggleRow k="shutterFlash" icon={Zap} title="Screen Flash on Capture" hint="White blink when a photo is taken" last />
      </Section>
    </StagedList>
  );
}
