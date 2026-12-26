import { useState } from 'react';
import { Button, Dialog, Portal, TextInput } from 'react-native-paper';

/** Asks for a new name of a project. Draw it only while it is needed. */
export function RenameDialog({ name: first, onSave, onClose }: { name: string; onSave: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(first);
  const save = () => {
    if (!name.trim()) return;
    onSave(name.trim());
    onClose();
  };
  return (
    <Portal>
      <Dialog visible onDismiss={onClose}>
        <Dialog.Title>Rename</Dialog.Title>
        <Dialog.Content>
          <TextInput mode="outlined" autoFocus selectTextOnFocus maxLength={40} value={name} onChangeText={setName} onSubmitEditing={save} accessibilityLabel="Project name" />
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={onClose}>Cancel</Button>
          <Button disabled={!name.trim()} onPress={save}>
            Save
          </Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}
