import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Chip, SegmentedButtons, Text } from 'react-native-paper';

import { SEED_COLORS } from '../../theme/createTheme';

export type ThemeMode = 'system' | 'light' | 'dark';

type Props = {
  mode: ThemeMode;
  onModeChange: (mode: ThemeMode) => void;
  seed: string;
  onSeedChange: (hex: string) => void;
};

export function ThemeScreen({ mode, onModeChange, seed, onSeedChange }: Props) {
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Text variant="titleMedium">Appearance</Text>
      <SegmentedButtons
        value={mode}
        onValueChange={(value) => onModeChange(value as ThemeMode)}
        buttons={[
          { value: 'system', label: 'System' },
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
        ]}
      />

      <Text variant="titleMedium">Theme color</Text>
      <View style={styles.row}>
        {SEED_COLORS.map(({ name, hex }) => (
          <Chip
            key={hex}
            mode={seed === hex ? 'flat' : 'outlined'}
            selected={seed === hex}
            onPress={() => onSeedChange(hex)}
          >
            {name}
          </Chip>
        ))}
      </View>

      <Card mode="contained">
        <Card.Title title="Preview" subtitle="Buttons in the current theme" />
        <Card.Content style={styles.row}>
          <Button mode="contained">Filled</Button>
          <Button mode="contained-tonal">Tonal</Button>
          <Button mode="outlined">Outlined</Button>
        </Card.Content>
      </Card>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
