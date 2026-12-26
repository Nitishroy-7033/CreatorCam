import { Circle, ImagePlus, RectangleVertical, Square } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { pickBackdrop } from '../../../modules/camera-looks/index';
import { showToast } from '../../components/Toast';
import { RoundIcon } from '../camera/components/CameraButtons';
import { messageOf } from '../camera/utils';
import type { BoxKind } from './useBackdrop';

const KINDS = [
  { kind: 'circle', label: 'Circle', icon: Circle },
  { kind: 'box', label: 'Rounded box', icon: RectangleVertical },
  { kind: 'square', label: 'Square', icon: Square },
] as const;

type Props = { kind: BoxKind; bottom: number; recording: boolean; onKind: (kind: BoxKind) => void; onPicture: (uri: string) => void };

/** The shape of the camera and the picture behind it. The picture cannot change while recording: picking one leaves the app. */
export function BackdropBar({ kind, bottom, recording, onKind, onPicture }: Props) {
  const [picking, setPicking] = useState(false);
  const pick = async () => {
    if (picking) return;
    setPicking(true);
    try {
      const uri = await pickBackdrop();
      if (uri) onPicture(uri);
    } catch (e) {
      showToast('error', 'Picture not added', messageOf(e));
    } finally {
      setPicking(false);
    }
  };
  return (
    <View style={[styles.bar, { bottom }]} pointerEvents="box-none">
      {KINDS.map((k) => (
        <RoundIcon key={k.kind} label={k.label} icon={k.icon} active={k.kind === kind} onPress={() => onKind(k.kind)} size={40} />
      ))}
      {!recording && <RoundIcon label="Choose background picture" icon={ImagePlus} motion="nod" onPress={pick} size={40} />}
    </View>
  );
}

const styles = StyleSheet.create({ bar: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 14 } });
