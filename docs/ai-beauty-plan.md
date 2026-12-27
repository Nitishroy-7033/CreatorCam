# AI Beauty mode: plan

Date: 2026-12-27. Status: approved. Phase 1 is coded (type-check and Kotlin compile pass); not yet run on the phone.

## Confirmed requirements

- New camera mode named **AI Beauty**, next to Photo, Video and the others.
- Takes **photos and videos**. With everything off it is a normal camera.
- Tools: **Skin**, **Reshape**, **Makeup**, **one-tap Looks**, **AR Stickers**, **Filters**, and a **before/after compare**.
- Works on **up to 3 faces** at once (today's Beauty uses only the largest face).
- Other modes keep today's basic Beauty panel. Makeup, Looks, Stickers and compare are only in AI Beauty.
- Everything runs on the phone. No picture is uploaded.

## What the app already has (reused, not rebuilt)

| Piece | Where | Used for |
|---|---|---|
| 468 face points (ML Kit Face Mesh) | `FaceShape.kt` | Finding lips, eyes, cheeks, brows |
| Face shape warps: slim, V face, chin, eyes, nose | `FaceShape.kt`, `beauty.ts` | Reshape tab |
| Skin smooth, tone, brighten | `beauty.ts`, `LookView.kt`, `VideoEngine.kt` | Skin tab |
| Filters and effects | `filters.ts`, `effects.ts`, `Fx.kt` | Filters tab |
| Mode list with flags | `modes.ts` | Adding the mode |
| Live look recorded into the file | `VideoEngine.kt` (`liveLook` modes) | Makeup in video |

## What is new

### 1. The mode

- One entry in `ALL_MODES`, added to the default row. (A saved layout gets it under More.)
- A small Photo / Video switch in the panel, because one mode does both.
- Built in phase 1 as a wrapper: AI Beauty runs the existing Photo camera or the existing Video camera, with its own panel on top. So it needs no new native camera, and photos keep their full size. The photo preview is drawn by `LookView`, the video preview by the video engine; both use the same warps and colours.

### 2. Makeup engine (the main new part)

One method for every makeup item, instead of separate code per item:

1. Each makeup item is a small transparent picture drawn on a **flat face map** (the standard layout of the 468 points).
2. For each face, the engine draws the face triangles with that picture on top of the camera frame. The picture bends with the face automatically.
3. A blend rule per item keeps it real:
   - Lipstick: colour changes, but the lip's own light and lines stay (so it does not look painted flat). Matte, gloss and satin finishes.
   - Blusher: very soft, low strength, mixes with skin colour.
   - Eyelash, eyeliner, eyebrow: dark shapes placed on the eye and brow points.
   - Eyeshadow: soft colour on the eyelid area.
4. The open mouth is cut out, so teeth are never coloured.

First set of items:

| Category | Styles | Colours |
|---|---|---|
| Lipstick | Matte, Gloss, Satin | 12 (Red, Ruby, Strawberry, Brick, Rose, Nude, Coral, Plum, ...) |
| Blusher | Round, Sweep, Sun-kissed | 6 (Peach, Red, Flower, Orange red, Apricot, Rose) |
| Eyelash | Sweet, Natural, Curling, Wild, Doll | Black, Brown |
| Eyeliner | Thin, Wing, Bold | Black, Brown, Plum |
| Eyeshadow | Soft, Smoky, Shimmer | 8 |
| Eyebrow | Natural, Arch, Straight | Black, Brown, Soft brown |

Each category: None + styles, colour dots, one strength slider.

### 3. One-tap Looks

A Look is a saved set of Skin + Reshape + Makeup + Filter values. Built in: Natural, Young, Elegant, Cute, Warm, Rose, Glam. One slider scales the whole look. The user can save their own.

### 4. Before / after compare

- A line the user drags across the preview: left shows the original, right shows the result.
- Hold the compare button to see the full original.
- Only for looking. Saved files always have the full result.

### 5. AR Stickers (last phase)

- Flat pictures tied to face points: ears and crowns on the forehead, glasses on the eyes, whiskers and nose on the nose, hearts around the head.
- Size follows face width; turn follows head tilt.
- Face paint stickers (whiskers, freckles, cheek hearts) reuse the makeup engine.
- Free emoji stickers the user can drag, pinch and rotate.
- Start with about 15 stickers made in-house, so there are no licence problems.

### 6. Up to 3 faces

- Face Mesh already returns all faces; keep the 3 largest.
- Each face gets its own warps and makeup. Same settings for all faces in phase 1.

## How this is better than the reference app

1. **Thumbnails show the user's own face.** Look and filter tiles are drawn from the live camera, not from stock model photos.
2. **Same result in preview, photo and video.** One drawing path for all three.
3. **Smoothing only on skin.** Eyes, hair, lips and brows stay sharp.
4. **Lips keep their texture**, and teeth are never coloured.
5. **Steady makeup.** Face points are smoothed between frames so lipstick does not shake.
6. **Private.** All on the phone, works offline, no account, no ads.
7. **Honest strength.** Slider defaults near 60, not 100, so first result looks natural.

## Screen layout

```
[ back ]                         [ flash ] [ ratio ] [ flip ]

              camera preview (compare line when on)

 ------o-----------------   [compare]         <- strength slider
 Looks | Skin | Reshape | Makeup | Stickers | Filters
 [None] [item] [item] [item] [item] ...       <- items of the tab
 [Reset]        ( shutter )        Photo / Video
```

- All icons are Lucide with `AnimatedIcon`.
- Makeup tab opens a category row first (Lipstick, Blusher, ...), then the items with a back arrow.
- A dot under a tab or tool shows that it is in use.

## Files

| File | Change |
|---|---|
| `src/features/camera/data/modes.ts` | Add the mode and the `beauty` flag |
| `src/features/camera/data/makeup.ts` (new) | Makeup items, colours, values, storage |
| `src/features/camera/data/looks.ts` (new) | Built-in and saved Looks |
| `src/features/camera/data/stickers.ts` (new) | Sticker list and anchor points |
| `src/features/camera/components/AiBeautyPanel.tsx` (new) | Tabs, item rows, slider, compare |
| `src/features/camera/CameraScreen.tsx` | Show the panel in this mode, Photo/Video switch |
| `modules/camera-looks/index.ts` | New props: `makeup`, `stickers`, `compare` |
| `.../cameralooks/Makeup.kt` (new) | Face map, triangle drawing, blend rules |
| `.../cameralooks/Stickers.kt` (new) | Sticker placement |
| `.../cameralooks/FaceShape.kt` | Up to 3 faces, point smoothing |
| `.../cameralooks/VideoEngine.kt`, `StudioView.kt`, `Pictures.kt` | Call makeup and stickers; compare line |
| `modules/camera-looks/android/src/main/assets/makeup/` (new) | Makeup and sticker pictures |

## Build order

Each phase ends with a build on the phone (flash off).

| Phase | What | Result |
|---|---|---|
| 1 | Mode, panel with tabs, Skin + Reshape + Filters, compare, 3 faces, photo + video | Usable mode with today's tools in the new layout |
| 2 | Makeup engine, Lipstick and Blusher | First real makeup |
| 3 | Eyelash, Eyeliner, Eyeshadow, Eyebrow | Full makeup |
| 4 | One-tap Looks with live thumbnails | Looks tab |
| 5 | AR Stickers | Stickers tab |

## Risks

| Risk | Plan |
|---|---|
| Speed with 3 faces at 30fps | Find faces on a small copy of the frame, on a background thread; drop to 1 face if frames slow down |
| Face Mesh is a beta library | Already used in the app for face shape, so no new risk |
| Makeup shakes or lags behind a fast head | Smooth the points; predict a little ahead |
| Hand or hair in front of the face still gets makeup | Not solved in phase 2. Later: use the person mask already in the app |
| Reshape preview needs Android 13 today | AI Beauty preview uses OpenGL, so this limit may go away; to confirm in phase 1 |
| 4K video with makeup | Limit the mode to 1080p (`max1080`) at first |
| Artwork quality decides how real it looks | Lashes, liners, brows drawn as vector shapes, tested on light and dark skin |

## Not in scope

- iOS.
- Hair colour, teeth whitening, body reshape.
- Downloadable sticker packs or a sticker store.
- Different makeup per face.
- Editing a photo from the gallery (camera only for now).

## Testing

- Unit tests for the data files (values, storage, Look scaling).
- On the phone: each tool on and off, 1 to 3 faces, front and back camera, photo and video, low light, face turned, mouth open, glasses.
- Compare a saved photo and a video frame with the preview.
