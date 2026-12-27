import {
  Aperture, AudioLines, Bluetooth, Cable, Camera, ChevronUp, CirclePlay, Clapperboard, createElement, Download, FileText,
  Flower, FlipHorizontal2, Folder, GalleryHorizontal, Hourglass, Images, type IconNode, Laptop, Mic, Moon, Move, Play, Plus,
  ScanLine, Settings, Smartphone, Sparkles, SwitchCamera, UserRound, UserRoundCheck, Users, Video, Volume2, Wallpaper, WandSparkles, Usb, ZapOff,
  ArrowUpToLine, Blend, Feather, Layers, Magnet, MonitorPlay, Music, RectangleVertical, RotateCw, Scissors, SlidersHorizontal, Type, Undo2,
} from 'lucide';
import type { Motion } from './data';

const ICONS: Record<string, IconNode> = {
  Aperture, AudioLines, Bluetooth, Cable, Camera, ChevronUp, CirclePlay, Clapperboard, Download, FileText, Flower, FlipHorizontal2, Folder,
  GalleryHorizontal, Hourglass, Images, Laptop, Mic, Moon, Move, Play, Plus, ScanLine, Settings, Smartphone, Sparkles, SwitchCamera,
  UserRound, UserRoundCheck, Users, Video, Volume2, Wallpaper, WandSparkles, Usb, ZapOff,
  ArrowUpToLine, Blend, Feather, Layers, Magnet, MonitorPlay, Music, RectangleVertical, RotateCw, Scissors, SlidersHorizontal, Type, Undo2,
};

/** A Lucide icon with one of the app's five motions (see src/components/AnimatedIcon.tsx in the app). */
export function icon(name: string, motion: Motion = 'pop') {
  const svg = createElement(ICONS[name]);
  svg.setAttribute('class', `ico ico-${motion}`);
  svg.setAttribute('aria-hidden', 'true');
  return svg.outerHTML;
}

/** Fills every <i data-icon="Name" data-motion="pop"> already in the page. */
export function fillIcons(root: ParentNode = document) {
  root.querySelectorAll<HTMLElement>('i[data-icon]').forEach((el) => {
    el.outerHTML = icon(el.dataset.icon!, el.dataset.motion as Motion);
  });
}
