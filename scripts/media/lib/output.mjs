// Framing of every GIF: the CSS viewport the page is laid out in, the part of it that is filmed
// (clip, CSS px; null = the whole viewport), DPR, and the output width.
//
// The page keeps real desktop layouts (DSH shows the full 280 px sidebar from 1024 px up), and the
// camera closes in on what each GIF demonstrates, so the dock, composer and detail card fill the
// frame instead of floating in white space. Every frame is 16:10, rendered at DPR 2 and scaled
// with Lanczos to OUT_WIDTH (the subject ends up 1.25–1.43× larger than in a full 1280×800 shot). The new-conversation
// frame starts at the headline and reaches below the discovery's card, which is tallest in the
// languages whose title is cut in the list (the card then repeats the title).
//   new   GIF 1  new-conversation page; hero, suggestions, card and composer (sidebar not needed)
//   row   GIF 2  existing conversation; title bar, last messages, the row, card and composer
//   quiet GIF 3  needs the sidebar (New session, switching conversations): whole window
// MEDIA_DPR / MEDIA_OUT_WIDTH override the DPR and the output width.

export const DPR = Number(process.env.MEDIA_DPR || 2)
export const OUT_WIDTH = Number(process.env.MEDIA_OUT_WIDTH || 1280)

export const FRAMING = {
  new: { width: 1280, height: 800, clip: { x: 332, y: 210, width: 896, height: 560 } },
  row: { width: 1280, height: 600, clip: { x: 296, y: 0, width: 960, height: 600 } },
  quiet: { width: 1024, height: 640, clip: null },
}

/** Back-compat: the default viewport. */
export const VIEW = { width: 1280, height: 800, dpr: DPR }

/**
 * Frame rate and motion blur of every take: 20 fps, each output frame the average of 6 captures
 * over the first half of its interval (a 180° shutter), so moving things (pointer, finger,
 * suggestions folding, the card, deleting) blur while still text stays sharp; chosen by the user
 * over 25 fps plain and 30 fps plain. Override with MEDIA_FPS, MEDIA_SUBFRAMES, MEDIA_SHUTTER.
 */
export const MOTION = {
  fps: Number(process.env.MEDIA_FPS || 20),
  subframes: Number(process.env.MEDIA_SUBFRAMES || 6),
  shutter: Number(process.env.MEDIA_SHUTTER || 0.5),
}

/**
 * Frame rate per GIF (the user's choice): the new-conversation page at 22 fps, the existing
 * conversation and the "out of your way" GIF at 30 fps. MEDIA_FPS overrides all of them.
 */
export const FPS = {
  new: Number(process.env.MEDIA_FPS || 22),
  row: Number(process.env.MEDIA_FPS || 30),
  quiet: Number(process.env.MEDIA_FPS || 30),
}
