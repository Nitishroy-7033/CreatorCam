import { Activity, AudioLines, BarChart3, FlipHorizontal,
  Hand, Focus, Palette, Rows3, ScrollText, Type, Columns2, LayoutGrid, Shapes, Squircle, Crop, FileVideo, Film, Gauge, Headphones, Hourglass, Lock, Mic, MicVocal, Smartphone, SlidersVertical, Timer, Video } from 'lucide-react-native';

import { askForNotices } from '../askForNotices';
import { phoneVideoRates, useCameraSettings } from '../CameraSettings';
import { StagedList } from '../components/StagedList';
import { StreamSection } from '../components/ObsRow';
import { Section, ToggleRow } from '../components/SettingRows';
import { phone } from '../phone';
import { phoneVideo } from '../useMicrophones';
import type { TabProps } from './types';

/** Settings that only change videos. */
export function VideoTab({ link }: TabProps) {
  const { recordAudio, backgroundRecording } = useCameraSettings();
  return (
    <StagedList>
      <Section title="PICTURE">
        {link('videoResolution', Film, 'Video Resolution')}
        {phoneVideo().fps.length > 1 && link('videoFps', Timer, 'Frame Rate')}
        {link('videoQuality', Gauge, 'Video Quality')}
        {phoneVideoRates().length > 1 && link('videoBitrate', Activity, 'Bitrate', { hint: 'Auto follows Video Quality' })}
        {phone().hevc && link('videoFormat', FileVideo, 'File Format')}
        {link('videoRatio', Crop, 'Aspect Ratio', { hint: 'Videos are saved the way the screen shows them', last: !phoneVideo().steady })}
        {phoneVideo().steady && link('stabilization', Video, 'Stabilization', { hint: 'Not for Slow Motion and Dual Video', last: true })}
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

      {phone().dual && (
      <Section title="DUAL VIDEO">
        {link('dualLayout', Columns2, 'Layout')}
        {link('dualFrontShape', Squircle, 'Front Camera Shape', { hint: 'Corner roundness is inside' })}
        {link('dualBackShape', Squircle, 'Back Camera Shape', { hint: 'Corner roundness is inside' })}
        <ToggleRow k="dualShowLayouts" icon={LayoutGrid} title="Layout Buttons on Screen" hint="The 5 layouts over the camera" />
        <ToggleRow k="dualShowShape" icon={Shapes} title="Shape Button on Screen" hint="Box, rounded or circle for the small camera" last />
      </Section>
      )}

      <Section title="TELEPROMPTER">
        <ToggleRow k="prompterOn" icon={ScrollText} title="Teleprompter" hint="Your script scrolls over the camera while you record. Never saved in the video" />
        {link('prompterSize', Type, 'Text Size')}
        <ToggleRow k="prompterManual" icon={Hand} title="Manual Scroll" hint="Drag the text yourself; it does not scroll by itself" />
        <ToggleRow k="prompterMirror" icon={FlipHorizontal} title="Mirror Text" hint="For a mirror (beam splitter) rig" last />
      </Section>

      <Section title="PRO TOOLS">
        <ToggleRow k="zebra" icon={Rows3} title="Zebra Stripes" hint="Stripes where the picture is too bright and detail is lost" />
        <ToggleRow k="peaking" icon={Focus} title="Focus Peaking" hint="Colours the edges that are in focus" />
        {link('peakColor', Palette, 'Peaking Colour')}
        <ToggleRow k="histogram" icon={BarChart3} title="Histogram" hint="How bright the picture is, dark to light" last />
      </Section>

      <Section title="STREAM">
        <StreamSection link={link} />
      </Section>

      <Section title="RECORDING">
        {link('stopAfter', Hourglass, 'Stop Recording After', { hint: 'Pauses do not count' })}
        <ToggleRow k="keepAwake" icon={Smartphone} title="Keep Screen Awake" hint={backgroundRecording ? 'Off: the screen can go dark while the video goes on' : 'Off: the screen can go dark, which ends the video'} />
        <ToggleRow k="backgroundRecording" icon={Lock} title="Background Recording" hint="Keeps recording after you lock the screen. Not for Slow Motion" allow={askForNotices} last />
      </Section>
    </StagedList>
  );
}
