import { useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { usePermissions as useMediaPermissions } from 'expo-media-library';
import { useCallback, useEffect } from 'react';
import { AppState } from 'react-native';

export type PermissionKey = 'camera' | 'microphone' | 'gallery';

/** 'unknown' means the status is still loading. */
export type PermissionStatus = 'unknown' | 'granted' | 'denied' | 'undetermined';

export type PermissionItem = {
  key: PermissionKey;
  status: PermissionStatus;
  /** False when Android will not show the system popup again, so only Settings can change it. */
  canAskAgain: boolean;
};

type Response = { status: string; canAskAgain: boolean } | null;

function toItem(key: PermissionKey, response: Response): PermissionItem {
  if (!response) return { key, status: 'unknown', canAskAgain: true };
  const status = response.status === 'granted' || response.status === 'denied'
    ? response.status
    : 'undetermined';
  return { key, status, canAskAgain: response.canAskAgain };
}

/** Camera, microphone and gallery permissions in one place. */
export function useAppPermissions() {
  const [camera, requestCamera, getCamera] = useCameraPermissions();
  const [microphone, requestMicrophone, getMicrophone] = useMicrophonePermissions();
  const [gallery, requestGallery, getGallery] = useMediaPermissions({
    granularPermissions: ['photo', 'video'],
  });

  const refresh = useCallback(async () => {
    await Promise.all([getCamera(), getMicrophone(), getGallery()]);
  }, [getCamera, getMicrophone, getGallery]);

  // The user may change a permission in Settings, so check again when the app comes back.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => subscription.remove();
  }, [refresh]);

  /** Shows the system popups one after another. Each popup waits for the previous one. */
  const requestAll = useCallback(async () => {
    await requestCamera();
    await requestMicrophone();
    await requestGallery();
  }, [requestCamera, requestMicrophone, requestGallery]);

  const items: PermissionItem[] = [
    toItem('camera', camera),
    toItem('microphone', microphone),
    toItem('gallery', gallery),
  ];
  const byKey = Object.fromEntries(items.map((item) => [item.key, item])) as Record<
    PermissionKey,
    PermissionItem
  >;

  return {
    items,
    byKey,
    isLoading: items.some((item) => item.status === 'unknown'),
    /** True when at least one permission has never been asked. */
    hasUnasked: items.some((item) => item.status === 'undetermined'),
    allGranted: items.every((item) => item.status === 'granted'),
    requestAll,
  };
}
