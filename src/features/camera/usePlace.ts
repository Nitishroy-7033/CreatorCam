import { useEffect } from 'react';
import { Alert, AppState, Linking, PermissionsAndroid } from 'react-native';

import { watchPlace } from '../../../modules/camera-looks/index';

/** Keeps looking where the phone is while `on` and while the app is on the screen. */
export function usePlace(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const look = (active: boolean) => {
      try {
        watchPlace(active);
      } catch {} // an app built before this existed
    };
    look(AppState.currentState === 'active');
    const listener = AppState.addEventListener('change', (state) => look(state === 'active'));
    return () => {
      listener.remove();
      look(false);
    };
  }, [on]);
}

/** Asks for the location permission. A rough location is enough. Gives false when the user says no. */
export async function askForPlace() {
  const { ACCESS_FINE_LOCATION: fine, ACCESS_COARSE_LOCATION: rough } = PermissionsAndroid.PERMISSIONS;
  const answers = await PermissionsAndroid.requestMultiple([fine, rough]);
  if (answers[fine] === 'granted' || answers[rough] === 'granted') return true;
  if (answers[rough] === 'never_ask_again') {
    Alert.alert('Location is not allowed', 'Allow location for Creator Camera in the phone settings, then turn this on again.', [
      { text: 'Not now', style: 'cancel' },
      { text: 'Open Settings', onPress: () => void Linking.openSettings() },
    ]);
  }
  return false;
}
