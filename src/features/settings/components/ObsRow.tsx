import { AudioLines, Clapperboard, Laptop, Trash2, FlipHorizontal, Gauge, KeyRound, Mic, MonitorPlay, RefreshCw, Timer } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { Alert, Pressable, Switch, View } from 'react-native';

import { AnimatedIcon } from '../../../components/AnimatedIcon';

import { copyText, obsNewCode } from '../../../../modules/camera-looks/index';
import { chooseComputer, forgetComputer, savedComputer, useComputers } from '../../studio/computer';
import { computerName } from '../../studio/model/handoff';
import { startStream, startToComputer, stopStream, useObs } from '../../stream/streamControl';
import { useOriginals } from '../../stream/originals';
import { useCameraSettings } from '../CameraSettings';
import { ACCENT, RowShell, ToggleRow } from './SettingRows';

/**
 * The STREAM section: the camera picture, with every look and beauty, sent to a laptop page for OBS. The link stays
 * the same, so it goes into OBS once. The same controls are on the laptop page (add ?panel to the link).
 */
export function StreamSection({ link }: { link: (key: 'streamQuality' | 'streamFps', icon: typeof Gauge, title: string, extra?: { hint?: string; last?: boolean }) => ReactNode }) {
  const s = useCameraSettings();
  const obs = useObs();
  const waiting = useOriginals();
  const running = obs.state !== 'off' && obs.state !== 'error';
  const [on, toComputer] = [running && !obs.computer, running && !!obs.computer];
  const short = obs.link.replace('https://', '');
  const hint =
    toComputer
      ? 'The camera is in OneClick now'
      : obs.state === 'live'
      ? `Live on ${obs.viewers === 1 ? '1 laptop' : `${obs.viewers} laptops`} · ${obs.height}p ${obs.fps} fps · tap to copy the link`
      : obs.state === 'waiting'
        ? `Open ${short} on the laptop · tap to copy`
        : obs.state === 'starting'
          ? 'Starting…'
          : obs.state === 'error' || obs.message
            ? obs.message
            : short
              ? `Link for OBS: ${short} · tap to copy`
              : 'See this camera on a laptop or in OBS (Browser Source)';
  const flip = (v: boolean) => {
    try {
      if (v) startStream(s);
      else stopStream();
    } catch {}
  };
  const flipComputer = async (v: boolean) => {
    try {
      if (!v) return stopStream();
      const code = await savedComputer();
      if (code) startToComputer(s, code);
      else Alert.alert('Connect your computer', 'On the computer, open OneClick and choose “Connect phone”. Then open Scan in the camera and point it at the code. You need to do this only once.');
    } catch {}
  };
  const [spins, setSpins] = useState(0);
  const renew = () =>
    Alert.alert('New stream code?', 'The old code and link stop working. Put the new link in OBS again.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'New Code', onPress: () => (setSpins((n) => n + 1), obsNewCode()) },
    ]);
  return (
    <>
      <RowShell
        icon={Clapperboard}
        title="Live in OneClick"
        hint={
          waiting && !toComputer
            ? `${waiting === 1 ? '1 recording still goes' : `${waiting} recordings still go`} to the computer. Keep both apps open`
            : toComputer
            ? obs.state === 'live' ? 'Connected · OneClick starts and stops the recording' : 'Connecting…'
            : obs.computer && obs.message ? obs.message : 'See and record this camera on the computer, also with several phones. Uses your Wi-Fi only'
        }
        right={<Switch value={toComputer} onValueChange={flipComputer} trackColor={{ true: ACCENT }} />}
      />
      <LinkedComputers live={toComputer} />
      <ToggleRow k="streamMicOnly" icon={Mic} title="Only as a Microphone" hint="OneClick gets the sound of this phone, without the picture. Switch Live in OneClick off and on after a change" />
      <RowShell
        icon={MonitorPlay}
        title="Stream to Laptop / OBS"
        hint={hint}
        onPress={obs.link ? () => copyText(obs.link) : undefined}
        right={<Switch value={on} onValueChange={flip} trackColor={{ true: ACCENT }} />}
      />
      <RowShell
        icon={KeyRound}
        title={obs.code ? `Stream Code  ${obs.code}` : 'Stream Code'}
        hint={obs.code ? 'Type it at creatorcam-mic.vercel.app/obs · it stays the same · tap to copy' : 'Turn the stream on once to get the code'}
        onPress={obs.code ? () => copyText(obs.code) : undefined}
        right={
          <Pressable onPress={renew} hitSlop={12} accessibilityLabel="Make a new stream code">
            <AnimatedIcon icon={RefreshCw} size={20} color={ACCENT} motion="spin" trigger={spins} />
          </Pressable>
        }
      />
      <RowShell
        icon={MonitorPlay}
        title="Remote Control Link"
        hint={obs.link ? `${short}?panel · open in a browser tab to change looks, beauty and camera from the laptop · tap to copy` : 'Turn the stream on once to get the link'}
        onPress={obs.link ? () => copyText(`${obs.link}?panel`) : undefined}
      />
      {link('streamQuality', Gauge, 'Quality')}
      {link('streamFps', Timer, 'Frame Rate')}
      <ToggleRow k="streamSound" icon={AudioLines} title="Send Sound" hint="The phone mic goes to OBS with the picture. The page reconnects for a moment" />
      <ToggleRow k="mirrorFront" icon={FlipHorizontal} title="Mirror Front Camera" hint="Same as the phone screen" last />
    </>
  );
}

/**
 * Every computer this phone is linked with, and how many. The live picture goes to one at a time: its switch moves it
 * there. Remove forgets a computer; to link it again, scan its code again.
 */
function LinkedComputers({ live }: { /** The picture goes to OneClick now. */ live: boolean }) {
  const s = useCameraSettings();
  const list = useComputers();
  const [current, setCurrent] = useState<string | null>(null);
  useEffect(() => {
    void savedComputer().then(setCurrent);
  }, [list, live]);
  if (!list.length) return null;
  const goLive = async (code: string, v: boolean) => {
    try {
      if (!v) {
        if (code === current) stopStream();
        return;
      }
      if (live) stopStream();
      await chooseComputer(code);
      setCurrent(code);
      startToComputer(s, code);
    } catch {}
  };
  const remove = (code: string) =>
    Alert.alert(`Remove ${computerName(code)}?`, 'The phone stops sending to it. To connect again, scan its code in OneClick again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          if (code === current && live) stopStream();
          await forgetComputer(code);
          setCurrent(await savedComputer());
        },
      },
    ]);
  const liveCount = live && current && list.includes(current) ? 1 : 0;
  return (
    <>
      <RowShell icon={Laptop} title={`Linked Computers  ${list.length}`} hint={liveCount ? 'Live on 1 computer' : 'Not live on any computer'} />
      {list.map((code) => {
        const isLive = live && code === current;
        return (
          <RowShell
            key={code}
            icon={MonitorPlay}
            title={computerName(code)}
            hint={isLive ? 'Live now · switch off to stop' : 'Switch on to go live here'}
            right={
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
                <Switch value={isLive} onValueChange={(v) => void goLive(code, v)} trackColor={{ true: ACCENT }} />
                <Pressable onPress={() => remove(code)} hitSlop={12} accessibilityLabel={`Remove ${computerName(code)}`}>
                  <Trash2 size={20} color="#FF453A" />
                </Pressable>
              </View>
            }
          />
        );
      })}
    </>
  );
}
