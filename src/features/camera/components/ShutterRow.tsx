import { ArrowLeftRight, Images, Mic, MicOff, Pause, Play, SwitchCamera } from 'lucide-react-native';
import { useRef } from 'react';
import { Animated, Image, Pressable, View } from 'react-native';

import { AnimatedIcon } from '../../../components/AnimatedIcon';
import type { Shot } from '../../settings/CameraSettings';
import { styles } from '../CameraScreen.styles';
import { ACCENT } from '../constants';
import { RoundIcon, spring } from './CameraButtons';
import { ShutterSpinner } from './ShutterSpinner';

type Props = {
  isRecording: boolean;
  isPaused: boolean;
  /** Pause can be shown (the phone supports it, or the live look records it). */
  canPause: boolean;
  micMuted: boolean;
  /** The mute button shows while recording. */
  showMute: boolean;
  /** Live look modes keep pause on the left; others keep it on the right, in place of flip. */
  liveLook: boolean;
  isVideo: boolean;
  taking: boolean;
  /** Hides the shutter and flip (the More page is open, or a scan mode). */
  hideShutter: boolean;
  hideFlip: boolean;
  isDual: boolean;
  /** Changes when the flip turns, to spin its icon. */
  flipKey: string;
  innerColor: Animated.AnimatedInterpolation<string>;
  thumbScale: Animated.Value;
  lastShot: Shot | undefined;
  onShutter: () => void;
  onPause: () => void;
  onMute: () => void;
  onFlip: () => void;
  onGallery: () => void;
};

/** Pause and mute while recording. Mute in non-live modes starts a new clip, so it says so. */
function RecControls({ p, side }: { p: Props; side: 'left' | 'right' }) {
  const pause = <RoundIcon label={p.isPaused ? 'Resume' : 'Pause'} icon={p.isPaused ? Play : Pause} onPress={p.onPause} size={46} />;
  const label = p.micMuted ? 'Unmute sound' : 'Mute sound';
  return (
    <View>
      {side === 'left' || p.canPause ? pause : <View style={styles.flipSpacer} />}
      {p.showMute && (
        <View style={side === 'left' ? styles.muteSlot : styles.muteSlotLeft}>
          <RoundIcon
            label={side === 'left' ? label : `${label} (starts a new clip)`}
            icon={p.micMuted ? MicOff : Mic}
            onPress={p.onMute}
            size={46}
            motion="wiggle"
          />
        </View>
      )}
    </View>
  );
}

/** Gallery thumbnail, shutter and flip, with pause and mute in their place while recording. */
export function ShutterRow(p: Props) {
  const scale = useRef(new Animated.Value(1)).current;
  const recLeft = p.isRecording && p.liveLook;
  const recRight = p.isRecording && !p.liveLook;

  return (
    <View style={styles.shutterRow}>
      {recLeft ? (
        <RecControls p={p} side="left" />
      ) : (
        <Pressable onPress={p.onGallery} disabled={p.isRecording} style={p.isRecording && styles.hidden}>
          <Animated.View style={[styles.thumb, { transform: [{ scale: p.thumbScale }] }]}>
            {p.lastShot?.type === 'photo' ? (
              <Image source={{ uri: p.lastShot.uri }} style={styles.thumbImage} />
            ) : (
              <AnimatedIcon icon={Images} size={19} strokeWidth={1.75} />
            )}
          </Animated.View>
        </Pressable>
      )}

      <Pressable
        onPress={p.onShutter}
        disabled={p.hideShutter}
        style={p.hideShutter ? styles.hidden : undefined} // while taking, the spinning ring shows it is busy
        onPressIn={() => spring(scale, 0.9).start()}
        onPressOut={() => spring(scale, 1).start()}
      >
        <Animated.View style={[styles.shutterOuter, { transform: [{ scale }] }]}>
          <Animated.View
            style={{
              // Photo: orange circle. Video: red circle, the same size (a small dot looked like recording). A red square while recording.
              width: p.isRecording ? 28 : 62,
              height: p.isRecording ? 28 : 62,
              borderRadius: p.isRecording ? 7 : 31,
              backgroundColor: p.innerColor,
              opacity: p.taking ? 0.6 : 1,
            }}
          />
          {p.taking && <ShutterSpinner color={p.isVideo ? '#FF3B30' : ACCENT} />}
        </Animated.View>
      </Pressable>

      {recRight ? (
        <RecControls p={p} side="right" />
      ) : (
        // Dual Video always uses both cameras, so this button swaps where they sit instead of turning the camera.
        <Pressable
          onPress={p.onFlip}
          disabled={p.hideFlip}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={p.isDual ? 'Switch views' : 'Turn camera'}
          style={[styles.flip, p.hideFlip && styles.hidden]}
        >
          <AnimatedIcon icon={p.isDual ? ArrowLeftRight : SwitchCamera} size={21} strokeWidth={1.75} motion="spin" trigger={p.flipKey} />
        </Pressable>
      )}
    </View>
  );
}
