import { AudioLines, Columns2, LayoutGrid, Shapes, Squircle, Crop, FileVideo, Film, Gauge, Headphones, Hourglass, Mic, MicVocal, Smartphone, SlidersVertical, Timer, Video } from 'lucide-react-native';

import { useCameraSettings } from '../CameraSettings';
import { StagedList } from '../components/StagedList';
import { Section, ToggleRow } from '../components/SettingRows';
import { phoneVideo } from '../useMicrophones';
import type { TabProps } from './types';

/** Settings that only change videos. */
export function VideoTab({ link }: TabProps) {
  const { recordAudio } = useCameraSettings();
  return (
    <StagedList>
      <Section title="PICTURE">
        {link('videoResolution', Film, 'Video Resolution')}
        {link('videoFps', Timer, 'Frame Rate')}
        {link('videoQuality', Gauge, 'Video Quality')}
        {link('videoFormat', FileVideo, 'File Format')}
        {link('videoRatio', Crop, 'Aspect Ratio', { hint: 'Videos are saved the way the screen shows them' })}
        {link('stabilization', Video, 'Stabilization', { hint: 'Works only if the phone supports it', last: true })}
      </Section>

      <Section title="SOUND">
        <ToggleRow k="recordAudio" icon={Mic} title="Record Audio" last={!recordAudio} />
        {recordAudio && (
          <>
            {link('microphone', MicVocal, 'Microphone', { hint: 'Not for Slow Motion and Dual Video' })}
            {link('micVolume', SlidersVertical, 'Mic Volume')}
            {phoneVideo().clean && <ToggleRow k="noiseReduction" icon={AudioLines} title="Noise Reduction" hint="Less wind and background hum" />}
            <ToggleRow k="stereoSound" icon={Headphones} title="Stereo Sound" hint="Off: the same sound on both sides" last />
          </>
        )}
      </Section>

      <Section title="DUAL VIDEO">
        {link('dualLayout', Columns2, 'Layout')}
        {link('dualFrontShape', Squircle, 'Front Camera Shape', { hint: 'Corner roundness is inside' })}
        {link('dualBackShape', Squircle, 'Back Camera Shape', { hint: 'Corner roundness is inside' })}
        <ToggleRow k="dualShowLayouts" icon={LayoutGrid} title="Layout Buttons on Screen" hint="The 5 layouts over the camera" />
        <ToggleRow k="dualShowShape" icon={Shapes} title="Shape Button on Screen" hint="Box, rounded or circle for the small camera" last />
      </Section>

      <Section title="RECORDING">
        {link('stopAfter', Hourglass, 'Stop Recording After', { hint: 'Pauses do not count' })}
        <ToggleRow k="keepAwake" icon={Smartphone} title="Keep Screen Awake" hint="Off: the screen can go dark, which ends the video" last />
      </Section>
    </StagedList>
  );
}
