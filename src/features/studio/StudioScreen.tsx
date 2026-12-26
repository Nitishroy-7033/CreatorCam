import { useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import { ThemeProvider } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ToastHost } from '../../components/Toast';
import type { StudioProject } from './model/project';
import { StudioEditor } from './StudioEditor';
import { StudioExport } from './StudioExport';
import { StudioHome } from './StudioHome';
import { studioTheme } from './theme';

type Page = { name: 'home' } | { name: 'editor' | 'export'; project: StudioProject };

/** The video editor. It is on its own: the camera is closed while it is open. */
export function StudioScreen({ folder, files, onBack }: { /** A vlog folder to open right away. */ folder?: string; /** Gallery items for a new project. */ files?: string[]; onBack: () => void }) {
  const insets = useSafeAreaInsets();
  const [page, setPage] = useState<Page>({ name: 'home' });
  const [wanted, setWanted] = useState(folder); // only once, not again when the user comes back to the first page
  const [given, setGiven] = useState(files);

  // The editor and the export page handle the phone's back button themselves.
  const home = page.name === 'home';
  const backRef = useRef(onBack);
  backRef.current = onBack;
  useEffect(() => {
    if (!home) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      backRef.current();
      return true;
    });
    return () => sub.remove();
  }, [home]);

  return (
    <ThemeProvider theme={studioTheme}>
      <View style={styles.root}>
        {page.name === 'home' ? (
          <StudioHome folder={wanted} files={given} onFolderTaken={() => (setWanted(undefined), setGiven(undefined))} onBack={onBack} onOpen={(project) => setPage({ name: 'editor', project })} />
        ) : page.name === 'editor' ? (
          <StudioEditor key={page.project.id} project={page.project} onBack={() => setPage({ name: 'home' })} onExport={(project) => setPage({ name: 'export', project })} />
        ) : (
          <StudioExport project={page.project} onBack={() => setPage({ name: 'editor', project: page.project })} />
        )}
        <ToastHost top={insets.top + 60} />
      </View>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
