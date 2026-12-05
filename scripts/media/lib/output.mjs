// Canvas and output size shared by every GIF scene.
//
// The page is laid out at a real desktop size (CSS 1280×800: DSH keeps the full 280 px sidebar
// from 1024 px up, and the composer then takes about 70 % of the main area, as on a desktop),
// rendered at DPR 2, and scaled down with Lanczos to OUT_WIDTH for the GIF, so text is
// supersampled instead of hinted at 1×. Override with MEDIA_VIEW=WxH, MEDIA_DPR, MEDIA_OUT_WIDTH.

const [vw, vh] = (process.env.MEDIA_VIEW || '1280x800').split('x').map(Number)
export const VIEW = { width: vw, height: vh, dpr: Number(process.env.MEDIA_DPR || 2) }
export const OUT_WIDTH = Number(process.env.MEDIA_OUT_WIDTH || 1280)
