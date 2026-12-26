import { Camera, CircleCheck, CircleHelp, CircleX, Images, type LucideIcon, Mic, ShieldCheck } from 'lucide-react-native';
import { useState } from 'react';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Text, useTheme } from 'react-native-paper';

import { AnimatedIcon } from '../../components/AnimatedIcon';
import type { PermissionItem, PermissionKey } from './useAppPermissions';

const DETAILS: Record<PermissionKey, { icon: LucideIcon; title: string; why: string; ifRefused: string }> = {
  camera: {
    icon: Camera,
    title: 'Camera',
    why: 'To show the live preview with your LUTs and to take photos and videos.',
    ifRefused: 'You cannot shoot until you turn it on.',
  },
  microphone: {
    icon: Mic,
    title: 'Microphone',
    why: 'To record sound with your videos. It is used only while you record.',
    ifRefused: 'Videos will be recorded without sound.',
  },
  gallery: {
    icon: Images,
    title: 'Photos and videos',
    why: 'To save what you shoot to your gallery and to open your own clips and LUT previews.',
    ifRefused: 'Your shots cannot be saved to the gallery.',
  },
};

type Props = {
  items: PermissionItem[];
  onRequestAll: () => Promise<void>;
  onDone: () => void;
};

export function PermissionsScreen({ items, onRequestAll, onDone }: Props) {
  const { colors } = useTheme();
  const [isAsking, setIsAsking] = useState(false);

  const allGranted = items.every((item) => item.status === 'granted');
  const anyAskable = items.some((item) => item.status !== 'granted' && item.canAskAgain);
  const needsSettings = items.some((item) => item.status === 'denied' && !item.canAskAgain);

  async function handleAllow() {
    setIsAsking(true);
    try {
      await onRequestAll();
    } finally {
      setIsAsking(false);
    }
    onDone();
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.header}>
        <View style={styles.headerIcon}>
          <AnimatedIcon icon={ShieldCheck} size={40} strokeWidth={1.5} color={colors.primary} />
        </View>
        <Text variant="headlineSmall">Before you start</Text>
        <Text variant="bodyMedium" style={{ color: colors.onSurfaceVariant }}>
          Creator Camera needs these permissions. Nothing is uploaded; everything stays on your phone.
        </Text>
      </View>

      {items.map((item) => {
        const detail = DETAILS[item.key];
        const isGranted = item.status === 'granted';
        return (
          <Card key={item.key} mode="contained">
            <Card.Title
              title={detail.title}
              titleVariant="titleMedium"
              left={() => <AnimatedIcon icon={detail.icon} size={22} strokeWidth={1.75} color={colors.primary} />}
              right={() => (
                <View style={styles.status}>
                  <AnimatedIcon
                    size={18}
                    icon={isGranted ? CircleCheck : item.status === 'denied' ? CircleX : CircleHelp}
                    color={isGranted ? colors.primary : item.status === 'denied' ? colors.error : colors.outline}
                    motion={item.status === 'denied' ? 'wiggle' : 'pop'}
                    trigger={item.status}
                  />
                  <Text variant="labelMedium" style={{ color: colors.onSurfaceVariant }}>
                    {isGranted ? 'Allowed' : item.status === 'denied' ? 'Not allowed' : 'Not asked'}
                  </Text>
                </View>
              )}
            />
            <Card.Content style={styles.cardBody}>
              <Text variant="bodyMedium">{detail.why}</Text>
              {!isGranted && (
                <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
                  If not allowed: {detail.ifRefused}
                </Text>
              )}
            </Card.Content>
          </Card>
        );
      })}

      <View style={styles.actions}>
        {allGranted ? (
          <Button mode="contained" onPress={onDone}>
            Continue
          </Button>
        ) : (
          <>
            {anyAskable && (
              <Button mode="contained" loading={isAsking} disabled={isAsking} onPress={handleAllow}>
                Allow access
              </Button>
            )}
            {needsSettings && (
              <Button mode="contained-tonal" onPress={() => void Linking.openSettings()}>
                Open Settings
              </Button>
            )}
            <Button mode="text" onPress={onDone} disabled={isAsking}>
              Not now
            </Button>
          </>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12 },
  header: { gap: 8, paddingVertical: 8 },
  headerIcon: { alignSelf: 'flex-start' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingRight: 16 },
  cardBody: { gap: 6 },
  actions: { gap: 8, paddingTop: 8 },
});
