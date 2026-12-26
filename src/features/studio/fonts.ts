import { editFonts } from '../../../modules/camera-looks/index';

let found: string[] | null = null;

/** The font to show a text in, the same one as in the saved video (EditFonts.kt). */
export function fontFor(family: string): string {
  found ??= editFonts();
  return found.includes(family) ? `studio-${family}` : family;
}
