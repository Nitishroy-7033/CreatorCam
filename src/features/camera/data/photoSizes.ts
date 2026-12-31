/** One photo size the phone's camera really supports, e.g. { label: '12MP', size: '4064x3048' }. */
export type PhotoSize = { label: string; size: string };

const ASPECT: Record<string, number> = { '4:3': 4 / 3, '16:9': 16 / 9, '1:1': 1 };
const megapixels = (label: string) => parseInt(label, 10) || 0;

/** Turns the camera's raw "WxH" list into choices for one aspect ratio, largest first. */
export function photoSizesFor(raw: string[], ratio: string): PhotoSize[] {
  const sizes = raw
    .filter((s) => /^\d+x\d+$/.test(s))
    .map((size) => {
      const [w, h] = size.split('x').map(Number);
      return { size, area: w * h, aspect: Math.max(w, h) / Math.min(w, h) };
    })
    .filter((s) => Math.abs(s.aspect - ASPECT[ratio]) < 0.02)
    .sort((a, b) => b.area - a.area);

  const result: PhotoSize[] = [];
  for (const s of sizes) {
    const mp = Math.round(s.area / 1e6);
    // Sizes that round to the same label look identical to the user, so keep only the largest.
    if (mp >= 2 && !result.some((r) => r.label === `${mp}MP`)) result.push({ label: `${mp}MP`, size: s.size });
  }
  return result.slice(0, 4);
}

/**
 * The supported size closest to the saved choice without going over it; otherwise the smallest one.
 * 'Max' (the default) means the largest size this lens has, so a 50MP camera takes 50MP photos and a 200MP camera takes 200MP photos.
 */
export function matchPhotoSize(options: PhotoSize[], saved: string): PhotoSize | undefined {
  if (!megapixels(saved)) return options[0];
  return options.find((o) => megapixels(o.label) <= megapixels(saved)) ?? options[options.length - 1];
}
