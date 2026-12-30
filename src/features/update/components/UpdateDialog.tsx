import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Dialog, Portal, ProgressBar, useTheme } from 'react-native-paper';

import { updateQuiet } from '../../../../modules/camera-looks';
import { megabytes } from '../model/release';
import { allowUpdates, closeUpdate, installedVersion, installUpdate, startUpdate, stopUpdate, type UpdateJob, useUpdateJob } from '../update';

const TITLES: Record<UpdateJob['state'], string> = {
  idle: '',
  checking: 'Looking for updates',
  newest: 'You are up to date',
  found: 'Update available',
  allow: 'Allow updates',
  busy: 'Downloading',
  ready: 'Ready to install',
  installing: 'Installing',
  failed: 'Not updated',
};

/** A new version of the app: what is new, the download, and the way to the install screen. `hold` keeps it away, for example while a video records. */
export function UpdateDialog({ hold }: { hold: boolean }) {
  const { colors } = useTheme();
  const job = useUpdateJob();
  const busy = job.state === 'busy';
  const hidden = job.state === 'idle' || ((job.state === 'busy' || job.state === 'ready') && job.quiet);
  const text = { color: colors.onSurfaceVariant, fontSize: 15 };
  return (
    <Portal>
      <Dialog visible={!hidden && !hold} onDismiss={closeUpdate}>
        <Dialog.Title>{TITLES[job.state]}</Dialog.Title>
        <Dialog.Content>
          {job.state === 'checking' ? (
            <ProgressBar indeterminate />
          ) : job.state === 'newest' ? (
            <Text style={text}>Version {installedVersion()?.name} is the newest one.</Text>
          ) : job.state === 'found' ? (
            <View style={styles.gap}>
              <Text style={text}>
                Version {job.release.version} · {megabytes(job.release.size)}
              </Text>
              {job.release.notes.length > 0 && (
                <ScrollView style={styles.notes}>
                  {job.release.notes.map((note) => (
                    <Text key={note} style={[text, styles.note]}>
                      • {note}
                    </Text>
                  ))}
                </ScrollView>
              )}
              <Text style={[text, styles.small]}>Your settings, projects and photos stay.</Text>
            </View>
          ) : job.state === 'allow' ? (
            <Text style={text}>Android asks for this once. On the next page, turn on “Allow from this source” for Creator Camera, then come back.</Text>
          ) : job.state === 'busy' ? (
            <View style={styles.gap}>
              <Text style={text}>
                Version {job.release.version} · {job.percent}%
              </Text>
              <ProgressBar progress={job.percent / 100} />
              <Text style={[text, styles.small]}>It goes on when you close this window or leave the app.</Text>
            </View>
          ) : job.state === 'ready' ? (
            <Text style={text}>
              {updateQuiet() ? `Version ${job.release.version} installs by itself when you are not using the app.` : `Version ${job.release.version} is downloaded.`} The app closes while it installs.
            </Text>
          ) : job.state === 'installing' ? (
            <Text style={text}>The app closes by itself. Android may ask you to confirm.</Text>
          ) : job.state === 'failed' ? (
            <Text style={text}>{job.message}.</Text>
          ) : null}
        </Dialog.Content>
        <Dialog.Actions>
          {busy ? (
            <>
              <Button onPress={stopUpdate}>Stop</Button>
              <Button onPress={closeUpdate}>Hide</Button>
            </>
          ) : (
            <>
              <Button onPress={closeUpdate}>{job.state === 'found' || job.state === 'allow' || job.state === 'ready' ? 'Later' : 'Close'}</Button>
              {job.state === 'found' && <Button onPress={() => void startUpdate()}>Update</Button>}
              {job.state === 'ready' && <Button onPress={() => void installUpdate()}>Install now</Button>}
              {job.state === 'allow' && <Button onPress={() => void allowUpdates()}>Open settings</Button>}
              {job.state === 'failed' && job.release && <Button onPress={() => void startUpdate()}>Try again</Button>}
            </>
          )}
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

const styles = StyleSheet.create({
  gap: { gap: 12 },
  notes: { maxHeight: 200 },
  note: { marginBottom: 6 },
  small: { fontSize: 13 },
});
