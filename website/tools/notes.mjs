/** The lines under "## <version>" in release-notes.md. */
export function notesOf(text, version) {
  const lines = text.split(/\r?\n/);
  const start = lines.indexOf(`## ${version}`);
  if (start < 0) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => l.startsWith('## '));
  return (end < 0 ? rest : rest.slice(0, end)).filter((l) => l.startsWith('- ')).map((l) => l.slice(2).trim());
}
