import { Alert, Linking, PermissionsAndroid, Platform } from 'react-native';

/** Background Recording shows a notification with a Stop button. Newer phones ask before an app may show one. */
export async function askForNotices(): Promise<boolean> {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 33) return true;
  const answer = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
  if (answer === 'granted') return true;
  if (answer === 'never_ask_again') {
    Alert.alert('Notifications are not allowed', 'Background Recording shows a notification with a Stop button. Allow notifications for Creator Camera in the phone settings, then turn this on again.', [
      { text: 'Not now', style: 'cancel' },
      { text: 'Open Settings', onPress: () => void Linking.openSettings() },
    ]);
  }
  return false;
}
