import { StyleSheet, Text, View } from 'react-native';
import { Button, Dialog, Portal, ProgressBar, useTheme } from 'react-native-paper';

import { cancelHandoff, forgetHandoff, useHandoffJob } from '../computer';

/** What happens while a project goes to OneClick on the computer. */
export function HandoffDialog({ onScan }: { /** Opens the camera, where the code can be scanned. */ onScan: () => void }) {
  const { colors } = useTheme();
  const job = useHandoffJob();
  const busy = job.state === 'busy';
  const text = { color: colors.onSurfaceVariant, fontSize: 15 };
  return (
    <Portal>
      <Dialog visible={job.state !== 'idle'} dismissable={!busy} onDismiss={forgetHandoff}>
        <Dialog.Title>{job.state === 'code' ? 'Connect your computer' : busy ? 'Packing and sending' : job.state === 'done' ? 'Done' : 'Not sent'}</Dialog.Title>
        <Dialog.Content>
          {job.state === 'code' ? (
            <Text style={text}>On the computer, open OneClick and choose “Connect phone”. Then open Scan in the camera and point it at the code. You need to do this only once.</Text>
          ) : job.state === 'busy' ? (
            <View style={styles.busy}>
              <Text style={text} numberOfLines={1}>
                “{job.name}” · {job.percent}%
              </Text>
              <ProgressBar progress={job.percent / 100} />
            </View>
          ) : job.state === 'done' ? (
            <Text style={text}>{job.computer ? `“${job.name}” is on ${job.computer}. It opens there by itself.` : `“${job.name}” is in Download/Creator Camera. Copy it to the computer and choose “Open backup” in OneClick.`}</Text>
          ) : job.state === 'failed' ? (
            <Text style={text}>{job.message}.</Text>
          ) : null}
        </Dialog.Content>
        <Dialog.Actions>
          {busy ? (
            <Button onPress={cancelHandoff}>Stop</Button>
          ) : (
            <>
              {(job.state === 'code' || (job.state === 'failed' && job.message.includes('Scan it again'))) && (
                <Button
                  onPress={() => {
                    forgetHandoff();
                    onScan();
                  }}
                >
                  Open camera
                </Button>
              )}
              <Button onPress={forgetHandoff}>Close</Button>
            </>
          )}
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

const styles = StyleSheet.create({ busy: { gap: 12 } });
