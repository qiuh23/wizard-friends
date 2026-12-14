export const BREAKPOINTS = Object.freeze({
  tinyMax: 359, mobileMax: 640, tabletMax: 1024,
  shortLandscapeMaxHeight: 600, shortLandscapeMinWidth: 480, portraitGridMaxHeight: 700,
});
const { tinyMax, mobileMax, tabletMax, shortLandscapeMaxHeight, shortLandscapeMinWidth, portraitGridMaxHeight } = BREAKPOINTS;
export const MEDIA_QUERIES = Object.freeze({
  tiny: `(max-width: ${tinyMax}px)`,
  mobile: `(max-width: ${mobileMax}px)`,
  tablet: `(max-width: ${tabletMax}px)`,
  desktop: `(min-width: ${tabletMax + 1}px)`,
  shortLandscape: `(min-width: ${shortLandscapeMinWidth}px) and (orientation: landscape) and (max-height: ${shortLandscapeMaxHeight}px)`,
});

export function isShortLandscape(width, height) {
  return width >= shortLandscapeMinWidth && width > height && height <= shortLandscapeMaxHeight;
}
export function tableLayoutMode(width, height) {
  if (isShortLandscape(width, height)) return 'strip';
  return width <= mobileMax && height <= portraitGridMaxHeight ? 'portrait-grid' : 'ring';
}
export function viewportTier(width, height) {
  if (isShortLandscape(width, height)) return 'short-landscape';
  return width <= mobileMax ? 'mobile' : width <= tabletMax ? 'tablet' : 'desktop';
}
