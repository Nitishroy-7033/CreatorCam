import { Check, Copy, Hash, Plus, QrCode, RefreshCw, Smartphone, Unplug, Wifi } from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  copyText,
  remoteMicQr,
  type RemoteMicState,
  remoteMicStart,
  remoteMicState,
  remoteMicStop,
  watchRemoteMic,
} from '../../../../modules/camera-looks/index';
import { AnimatedIcon } from '../../../components/AnimatedIcon';
import { ACCENT } from './SettingRows';

/** The microphone key of the other phone while it is connected. */
export const REMOTE_MIC = 'remote';

const OFF: RemoteMicState = { state: 'off', code: '', link: '', device: '', channels: 'mono', message: '', rtt: 0, hidden: false, muted: false, level: 0, copy: true, remembered: '' };

/** The other phone's connection, kept up to date. */
export function useRemoteMic(): RemoteMicState {
  const [state, setState] = useState<RemoteMicState>(OFF);
  useEffect(() => {
    try {
      setState(remoteMicState());
      return watchRemoteMic(setState);
    } catch {
      return; // an app built before this existed
    }
  }, []);
  return state;
}

/** "Wi‑Fi strong" and so on, from the round trip time. */
export function wifiWord(rtt: number) {
  if (rtt <= 0) return 'Wi‑Fi';
  return rtt < 50 ? 'Wi‑Fi strong' : rtt < 150 ? 'Wi‑Fi OK' : 'Wi‑Fi weak';
}

/**
 * Footer of the Microphone page: another phone as a wireless microphone. Shows the connected phone with a way to
 * disconnect, and "Add new source", which opens the sheet that connects one.
 */
export function RemoteMicSection({ chosen, onUse }: { chosen: boolean; onUse: () => void }) {
  const remote = useRemoteMic();
  const [open, setOpen] = useState(false);
  const live = remote.state === 'connected' || remote.state === 'lost' || remote.state === 'rejoining';

  return (
    <View>
      <Text style={styles.sectionTitle}>OTHER PHONES</Text>
      <Text style={styles.note}>Use any phone (iPhone or Android) as a wireless microphone. It connects through the same Wi‑Fi. Nothing to install on it.</Text>
      <View style={styles.card}>
        {live && (
          <Pressable onPress={onUse} style={[styles.row, styles.rowLine, chosen && styles.rowOn]}>
            <View style={styles.icon}>
              <AnimatedIcon icon={Smartphone} size={18} color="#FFF" motion="nod" trigger={remote.device} />
            </View>
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>{remote.device}</Text>
              <View style={styles.status}>
                <Dot on={remote.state === 'connected'} />
                <Text style={styles.rowHint}>
                  {remote.state === 'rejoining'
                    ? 'Reconnecting by itself · keep its mic page open'
                    : remote.state === 'lost'
                      ? 'Out of reach · reconnecting'
                      : `Connected · ${remote.channels === 'stereo' ? 'Stereo' : 'Mono'} · ${wifiWord(remote.rtt)}`}
                  {remote.hidden ? ' · screen off' : ''}
                </Text>
              </View>
            </View>
            {chosen && <AnimatedIcon icon={Check} size={20} color={ACCENT} motion="pop" />}
            <Pressable onPress={remoteMicStop} hitSlop={10} style={styles.unplug} accessibilityLabel="Disconnect and forget this phone">
              <AnimatedIcon icon={Unplug} size={18} color="#FFFFFF99" motion="wiggle" />
            </Pressable>
          </Pressable>
        )}
        <Pressable onPress={() => setOpen(true)} style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
          <View style={[styles.icon, styles.addIcon]}>
            <AnimatedIcon icon={Plus} size={18} color={ACCENT} motion="spin" />
          </View>
          <View style={styles.rowText}>
            <Text style={[styles.rowTitle, { color: ACCENT }]}>{live ? 'Connect another phone' : 'Add new source'}</Text>
            <Text style={styles.rowHint}>Use another phone as a microphone</Text>
          </View>
        </Pressable>
      </View>
      <AddSourceSheet visible={open} onClose={() => setOpen(false)} onUse={onUse} />
    </View>
  );
}

function Dot({ on }: { on: boolean }) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.ease), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return <Animated.View style={[styles.dot, { backgroundColor: on ? '#34C759' : '#FF9F0A', opacity: pulse.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 0.35, 1] }) }]} />;
}

type Step = 'pick' | 'show' | 'ok';

/** The sheet from the approved mock: pick how to connect, show the QR code or code, then the connected phone. */
function AddSourceSheet({ visible, onClose, onUse }: { visible: boolean; onClose: () => void; onUse: () => void }) {
  const insets = useSafeAreaInsets();
  const remote = useRemoteMic();
  const [step, setStep] = useState<Step>('pick');
  const [way, setWay] = useState<'qr' | 'code'>('qr');
  const [stereo, setStereo] = useState(false);
  const [copy, setCopy] = useState(true);

  useEffect(() => {
    if (visible) setStep('pick');
  }, [visible]);
  useEffect(() => {
    if (step === 'show' && remote.state === 'connected') setStep('ok');
  }, [step, remote.state]);

  const connect = () => {
    remoteMicStart('Camera', stereo, copy);
    setStep('show');
  };
  const cancel = () => {
    if (step === 'show') remoteMicStop();
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={cancel} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={styles.scrim} onPress={cancel} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
        <View style={styles.grab} />
        {step === 'pick' && (
          <>
            <Text style={styles.h3}>Add new source</Text>
            <Text style={styles.sub}>Choose how the other phone connects.</Text>
            <View style={styles.ways}>
              <Way icon={QrCode} title="Scan QR code" hint="Fastest" on={way === 'qr'} onPress={() => setWay('qr')} />
              <Way icon={Hash} title="Enter a code" hint="If the camera can't scan" on={way === 'code'} onPress={() => setWay('code')} />
            </View>
            <Text style={styles.label}>Sound</Text>
            <Segment items={['Mono · 48 kHz', 'Stereo · 48 kHz']} index={stereo ? 1 : 0} onPick={(i) => setStereo(i === 1)} />
            <Text style={styles.label}>After recording</Text>
            <Segment items={['Get full‑quality copy', 'Live sound only']} index={copy ? 0 : 1} onPick={(i) => setCopy(i === 0)} />
            <Primary title={way === 'qr' ? 'Show QR code' : 'Show code'} onPress={connect} />
            <Ghost title="Cancel" onPress={cancel} />
          </>
        )}
        {step === 'show' && <ShowCode remote={remote} way={way} onRetry={connect} onCancel={cancel} />}
        {step === 'ok' && (
          <>
            <Text style={styles.h3}>{remote.device} connected</Text>
            <Text style={styles.sub}>Speak into it. The bars should move.</Text>
            <LevelBars />
            <Primary
              title="Use this microphone"
              onPress={() => {
                onUse();
                onClose();
              }}
            />
            <Ghost title="Not now" onPress={onClose} />
          </>
        )}
      </View>
    </Modal>
  );
}

function ShowCode({ remote, way, onRetry, onCancel }: { remote: RemoteMicState; way: 'qr' | 'code'; onRetry: () => void; onCancel: () => void }) {
  const [copied, setCopied] = useState(0);
  const qr = useMemo(() => {
    if (!remote.code) return null;
    try {
      return remoteMicQr(remote.link);
    } catch {
      return null;
    }
  }, [remote.code, remote.link]);
  const site = remote.link.replace(/^https:\/\//, '');
  const shown = way === 'qr' ? site : site.replace(/\/c\/\d+$/, '');
  const failed = remote.state === 'error';

  return (
    <>
      <Text style={styles.h3}>Connect the other phone</Text>
      <Text style={styles.sub}>Both phones must be on the same Wi‑Fi.</Text>
      {failed ? (
        <View style={styles.fail}>
          <Text style={styles.failText}>{remote.message || 'Something went wrong.'}</Text>
          <Primary title="Try again" icon={RefreshCw} onPress={onRetry} />
        </View>
      ) : !remote.code ? (
        <View style={styles.making}>
          <ActivityIndicator color={ACCENT} />
          <Text style={styles.rowHint}>Making a code…</Text>
        </View>
      ) : (
        <>
          {way === 'qr' && qr ? (
            <View style={styles.qr}>
              <Image source={{ uri: qr }} style={styles.qrImage} />
            </View>
          ) : (
            <Text style={styles.code}>{`${remote.code.slice(0, 3)} ${remote.code.slice(3)}`}</Text>
          )}
          <View style={styles.link}>
            <Text style={styles.linkText} numberOfLines={1}>
              {shown}
            </Text>
            <Pressable
              onPress={() => {
                copyText(way === 'qr' ? remote.link : remote.code);
                setCopied((n) => n + 1);
              }}
              style={styles.copy}
              hitSlop={8}
            >
              <AnimatedIcon icon={copied ? Check : Copy} size={14} color={ACCENT} motion="pop" trigger={copied} />
              <Text style={styles.copyText}>{copied ? 'Copied' : 'Copy'}</Text>
            </Pressable>
          </View>
          <View style={styles.steps}>
            {[
              way === 'qr' ? 'Open the camera on the other phone and scan this code' : `On the other phone, open ${shown} and type this code`,
              'Tap “Allow” when it asks for the microphone',
              'Keep its screen on while you record',
            ].map((t, i) => (
              <View key={t} style={styles.stepRow}>
                <Text style={styles.stepNo}>{i + 1}</Text>
                <Text style={styles.stepText}>{t}</Text>
              </View>
            ))}
          </View>
          <View style={styles.waiting}>
            <ActivityIndicator size="small" color={ACCENT} />
            <Text style={styles.rowHint}>Waiting for the other phone…</Text>
          </View>
        </>
      )}
      <Ghost title="Cancel" onPress={onCancel} />
    </>
  );
}

/** Live loudness of the other phone, so it is clear sound comes in. */
function LevelBars() {
  const [levels, setLevels] = useState<number[]>(() => Array(24).fill(0));
  useEffect(() => {
    const timer = setInterval(() => {
      let v = 0;
      try {
        v = remoteMicState().level;
      } catch {
        // an app built before this existed
      }
      setLevels((old) => [...old.slice(1), Math.min(1, Math.sqrt(v) * 1.2)]);
    }, 80);
    return () => clearInterval(timer);
  }, []);
  return (
    <View style={styles.bars}>
      <AnimatedIcon icon={Wifi} size={18} color="#34C759" motion="pop" />
      {levels.map((l, i) => (
        <View key={i} style={[styles.bar, { height: 6 + l * 38 }]} />
      ))}
    </View>
  );
}

function Way({ icon, title, hint, on, onPress }: { icon: typeof QrCode; title: string; hint: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.way, on && styles.wayOn]}>
      <AnimatedIcon icon={icon} size={24} color={on ? ACCENT : '#FFF'} motion="pop" trigger={on} />
      <Text style={styles.wayTitle}>{title}</Text>
      <Text style={styles.wayHint}>{hint}</Text>
    </Pressable>
  );
}

function Segment({ items, index, onPick }: { items: string[]; index: number; onPick: (i: number) => void }) {
  return (
    <View style={styles.seg}>
      {items.map((t, i) => (
        <Pressable key={t} onPress={() => onPick(i)} style={[styles.segItem, i === index && styles.segOn]}>
          <Text style={[styles.segText, i === index && styles.segTextOn]}>{t}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function Primary({ title, onPress, icon }: { title: string; onPress: () => void; icon?: typeof QrCode }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.primary, pressed && { opacity: 0.8 }]}>
      {icon && <AnimatedIcon icon={icon} size={16} color="#000" motion="spin" />}
      <Text style={styles.primaryText}>{title}</Text>
    </Pressable>
  );
}

function Ghost({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.ghost}>
      <Text style={styles.ghostText}>{title}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { color: '#FFFFFF80', fontSize: 13, fontWeight: '600', letterSpacing: 0.5, marginTop: 24, marginBottom: 6, marginHorizontal: 4 },
  note: { color: '#FFFFFFA0', fontSize: 13, lineHeight: 18, marginHorizontal: 4, marginBottom: 10 },
  card: { backgroundColor: '#1C1C1E', borderRadius: 14, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#38383A' },
  rowOn: { backgroundColor: '#FF95001A' },
  rowPressed: { backgroundColor: '#2C2C2E' },
  icon: { width: 34, height: 34, borderRadius: 9, backgroundColor: '#2C2C2E', alignItems: 'center', justifyContent: 'center' },
  addIcon: { backgroundColor: 'transparent', borderWidth: 1.5, borderStyle: 'dashed', borderColor: ACCENT },
  rowText: { flex: 1 },
  rowTitle: { color: '#FFF', fontSize: 16, fontWeight: '600' },
  rowHint: { color: '#FFFFFF99', fontSize: 13, marginTop: 2 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 2 },
  unplug: { padding: 4, marginLeft: 4 },
  scrim: { flex: 1, backgroundColor: '#0009' },
  sheet: { backgroundColor: '#1C1C1E', borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 18, paddingTop: 8 },
  grab: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: '#48484A', marginBottom: 14 },
  h3: { color: '#FFF', fontSize: 20, fontWeight: '700' },
  sub: { color: '#FFFFFFA0', fontSize: 14, marginTop: 4, marginBottom: 16 },
  ways: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  way: { flex: 1, backgroundColor: '#2C2C2E', borderRadius: 14, padding: 14, alignItems: 'center', gap: 4, borderWidth: 1.5, borderColor: 'transparent' },
  wayOn: { borderColor: ACCENT, backgroundColor: '#FF95001A' },
  wayTitle: { color: '#FFF', fontSize: 15, fontWeight: '600', marginTop: 4 },
  wayHint: { color: '#FFFFFF80', fontSize: 12, textAlign: 'center' },
  label: { color: '#FFFFFF80', fontSize: 12, fontWeight: '600', letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 6 },
  seg: { flexDirection: 'row', backgroundColor: '#2C2C2E', borderRadius: 10, padding: 3, marginBottom: 16 },
  segItem: { flex: 1, paddingVertical: 9, borderRadius: 8, alignItems: 'center' },
  segOn: { backgroundColor: '#48484A' },
  segText: { color: '#FFFFFFA0', fontSize: 13, fontWeight: '600' },
  segTextOn: { color: '#FFF' },
  primary: { flexDirection: 'row', gap: 8, justifyContent: 'center', alignItems: 'center', backgroundColor: ACCENT, borderRadius: 14, paddingVertical: 15, marginTop: 4 },
  primaryText: { color: '#000', fontSize: 16, fontWeight: '700' },
  ghost: { paddingVertical: 14, alignItems: 'center' },
  ghostText: { color: '#FFFFFFB0', fontSize: 15, fontWeight: '600' },
  making: { alignItems: 'center', gap: 10, paddingVertical: 40 },
  fail: { gap: 12, paddingVertical: 12 },
  failText: { color: '#FF6961', fontSize: 15, lineHeight: 21, textAlign: 'center' },
  qr: { alignSelf: 'center', backgroundColor: '#FFF', borderRadius: 16, padding: 12, marginBottom: 14 },
  qrImage: { width: 200, height: 200 },
  code: { color: '#FFF', fontSize: 40, fontWeight: '700', letterSpacing: 10, textAlign: 'center', marginVertical: 8 },
  link: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#2C2C2E', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 14 },
  linkText: { flex: 1, color: '#FFFFFFD0', fontSize: 14 },
  copy: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  copyText: { color: ACCENT, fontSize: 14, fontWeight: '600' },
  steps: { gap: 8, marginBottom: 14 },
  stepRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  stepNo: { width: 22, height: 22, borderRadius: 11, backgroundColor: ACCENT, color: '#000', fontSize: 12, fontWeight: '700', textAlign: 'center', lineHeight: 22 },
  stepText: { flex: 1, color: '#FFFFFFC0', fontSize: 14, lineHeight: 20 },
  waiting: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 6 },
  bars: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, height: 60, marginVertical: 12 },
  bar: { width: 5, borderRadius: 3, backgroundColor: '#34C759' },
});
