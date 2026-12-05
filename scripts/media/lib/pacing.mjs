// Shared pacing for every GIF scene (ms of virtual time). One constant per kind of pause, so
// all GIFs breathe the same way. Delays the plugin itself decides (hover 400 ms before the
// detail card, 500 ms long press, the card's close grace) are NOT here: scenes wait for them
// through the real components, so they always match the product.

/** Pauses: how long the GIF rests. */
export const PAUSE = {
  /** Showing a state: the opening frame, the filled composer, suggestions back, after sending, a page switch, the typed draft. */
  state: 1300,
  /** Reading the detail card (it holds the most text). */
  readCard: 2100,
  /** Reading a link / × tip (one short line). */
  tipRead: 600,
  /** A beat between two actions: pointer arrived on a target before clicking, focus before typing, finger lifting, before the loop. */
  gap: 280,
}

/** Pointer travel. */
export const MOVE = {
  /** Within the main area (to a suggestion, the composer, the send button). */
  near: 650,
  /** Across to the sidebar, or back to the resting spot. */
  far: 800,
  /** Between neighbours on one entry (link → body, body → ×). */
  hop: 350,
}

/** Typing and deleting (the recorder runs at 25 fps: 40 ms frames, a whole centisecond grid for GIF delays). */
export const KEYS = {
  /** Per typed character: Chinese 3 frames, English 2 frames. */
  charZh: 120,
  charEn: 80,
  /** Clearing a draft: one Backspace, then auto-repeat; about 0.6 s in total whatever the length. */
  firstPressGap: 40,
  repeatMs: 560,
}
