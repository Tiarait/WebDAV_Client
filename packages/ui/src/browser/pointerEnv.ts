/**
 * Desktop listing chrome (marquee select, in-app item drag).
 * Off for touch / coarse pointers so scroll isn’t fighting gestures.
 */
export function listingDesktopGesturesOk(e?: PointerEvent): boolean {
  if (e?.pointerType === 'touch') return false;
  if (typeof window === 'undefined' || !window.matchMedia) return true;
  return !window.matchMedia('(pointer: coarse)').matches;
}
