import { StyleSheet } from 'react-native';

import { ACCENT, BUTTON_BG, EDGE_GRAB, MODE_WIDTH, textShadow } from './constants';

export const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  frame: { position: 'absolute', left: 0, right: 0, overflow: 'hidden' },
  // Placed by cameraBox: top, left, width and height.
  camera: { position: 'absolute' },
  center: { alignItems: 'center', justifyContent: 'center', gap: 12 },
  blockedIcon: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(255,149,0,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { color: '#FFF', fontSize: 22, fontWeight: '600' },
  body: { color: '#AAA', fontSize: 15, textAlign: 'center', lineHeight: 21, paddingHorizontal: 32 },
  permButton: { marginTop: 8 },
  flash: { backgroundColor: '#FFF' },
  hidden: { opacity: 0 },
  stretch: { alignSelf: 'stretch' },
  spacer: { flex: 1 },

  gridLine: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.35)' },
  gridV: { top: 0, bottom: 0, width: StyleSheet.hairlineWidth },
  gridH: { left: 0, right: 0, height: StyleSheet.hairlineWidth },

  bracket: { position: 'absolute', width: 80, height: 80 },
  corner: { position: 'absolute', width: 18, height: 18, borderColor: '#FFF' },
  tl: { left: 0, top: 0, borderLeftWidth: 2, borderTopWidth: 2, borderTopLeftRadius: 6 },
  tr: { right: 0, top: 0, borderRightWidth: 2, borderTopWidth: 2, borderTopRightRadius: 6 },
  bl: { left: 0, bottom: 0, borderLeftWidth: 2, borderBottomWidth: 2, borderBottomLeftRadius: 6 },
  br: { right: 0, bottom: 0, borderRightWidth: 2, borderBottomWidth: 2, borderBottomRightRadius: 6 },

  sideButtons: { position: 'absolute', left: 14 },
  sideButtonsRight: { left: undefined, right: 14 },
  // The grab area along the picture's bottom edge, and the bar that shows while it is dragged.
  edgeStrip: { position: 'absolute', left: 0, right: 0, height: EDGE_GRAB + 6, alignItems: 'center' },
  edgeHandle: { position: 'absolute', top: EDGE_GRAB - 2, width: 40, height: 4, borderRadius: 2, backgroundColor: '#FFF' },

  // Big ratio name in the middle of the picture while its edge is dragged.
  ratioBig: { color: '#FFF', fontSize: 44, fontWeight: '700', letterSpacing: 1, ...textShadow },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  // The same row placed on the bottom of the picture (Full View): its height is TOP_BAR_HEIGHT.
  topBarLow: { position: 'absolute', left: 0, right: 0, height: 48, paddingBottom: 0 },
  // Equal widths on both sides keep the arrow exactly in the middle.
  topGroup: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 36 },
  topGroupRight: { justifyContent: 'flex-end' },


  recRow: { flex: 1, alignItems: 'center' },
  // The sound wave hangs just under the timer pill, without making the top bar taller.
  waveSlot: { position: 'absolute', top: 42, alignSelf: 'center' },
  recPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    height: 36, // same as the buttons, so the bar keeps its height while recording
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: '#FF3B30',
  },
  recDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#FFF' },
  recText: { color: '#FFF', fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },

  savingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingRight: 6 },
  cancelJoin: { height: 24, paddingHorizontal: 10, borderRadius: 12, justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.18)' },
  cancelJoinText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  savingPill: { position: 'absolute', alignSelf: 'center', height: 32, paddingHorizontal: 14, borderRadius: 16, justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.7)' },
  savingText: { color: '#FFF', fontSize: 13, fontWeight: '600' },

  countdown: { color: '#FFF', fontSize: 120, fontWeight: '200', textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 10 },
  flipBubble: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  flipText: { color: '#FFF', fontSize: 15, fontWeight: '600', textAlign: 'center' },

  controlsSmall: { minHeight: 0 },
  busy: { opacity: 0.45 },
  speedRow: { flexDirection: 'row', justifyContent: 'center', gap: 10, marginBottom: 12 },
  codeCard: { alignSelf: 'stretch', marginHorizontal: 16, padding: 14, borderRadius: 18, backgroundColor: '#1C1C1E', gap: 12 },
  codeText: { color: '#FFF', fontSize: 15 },
  codeRow: { flexDirection: 'row', justifyContent: 'space-around' },
  bottom: { alignItems: 'center', gap: 18, paddingTop: 14 },
  controls: { alignSelf: 'stretch', minHeight: 150, alignItems: 'center', justifyContent: 'flex-end', gap: 16 },

  modeWindow: { alignSelf: 'stretch', height: 34, overflow: 'hidden' },
  modeTrack: { flexDirection: 'row' },
  modeItem: { width: MODE_WIDTH, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 4, height: 26 },
  modeText: { color: '#FFF', fontSize: 14, fontWeight: '600', ...textShadow },
  modeTextOn: { color: ACCENT },
  modeLine: {
    position: 'absolute',
    bottom: 2,
    alignSelf: 'center',
    width: 22,
    height: 3,
    borderRadius: 2,
    backgroundColor: ACCENT,
  },

  proButtons: { flexDirection: 'row', gap: 18 },
  proCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.6)',
    backgroundColor: BUTTON_BG,
    alignItems: 'center',
    justifyContent: 'center',
  },
  proCircleOn: { borderColor: ACCENT },
  proCircleKey: { color: '#FFF', fontSize: 13, fontWeight: '700' },
  proCircleVal: { color: 'rgba(255,255,255,0.7)', fontSize: 9 },
  dialRow: { gap: 8, paddingHorizontal: 16 },
  dialChip: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 16,
    justifyContent: 'center',
    backgroundColor: BUTTON_BG,
  },
  dialChipOn: { backgroundColor: ACCENT },
  dialText: { color: '#FFF', fontSize: 13, fontWeight: '600' },
  dialTextOn: { color: '#000' },

  filterPanel: { alignSelf: 'stretch', minHeight: 150, gap: 12 },
  filterHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20 },
  filterTitle: { color: '#FFF', fontSize: 15, fontWeight: '600', ...textShadow },
  filterRow: { gap: 10, paddingHorizontal: 16 },
  filterItem: { alignItems: 'center', gap: 6 },
  filterThumb: {
    width: 62,
    height: 62,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#3A3A3C',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  filterThumbOn: { borderColor: ACCENT },
  filterName: { color: '#FFF', fontSize: 11, fontWeight: '500', ...textShadow },

  shutterRow: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 40,
  },
  thumb: {
    width: 46,
    height: 46,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.85)',
    backgroundColor: BUTTON_BG,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbImage: { width: '100%', height: '100%' },
  shutterOuter: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 3.5,
    borderColor: '#FFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  flip: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: BUTTON_BG,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flipSpacer: { width: 46 },
  // Beside the pause button, without pushing the shutter off the middle.
  muteSlot: { position: 'absolute', left: 58, top: 0 },
  // Normal video modes: to the left of the pause button on the right side.
  muteSlotLeft: { position: 'absolute', right: 58, top: 0 },

  ratioShape: { borderWidth: 2, borderRadius: 5, borderColor: '#FFF' },
  moreGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 22 },
  morePage: { flex: 1, backgroundColor: '#000' },
  moreScroll: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 12, paddingBottom: 12 },
  moreHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingRight: 10 },
  moreTitle: { color: '#FFF', fontSize: 20, fontWeight: '600', marginLeft: 10, marginBottom: 14 },
  customize: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 14 },
  customizeText: { color: ACCENT, fontSize: 14, fontWeight: '600' },

});
