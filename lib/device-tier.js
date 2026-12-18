// Quality tier for the 3D view. "lite" is a weak device (data saver, 4 GB of
// memory or less, 4 cores or fewer), "compact" is any touch or small screen,
// "full" is a desktop-class machine. The page-wide `perf-lite` class set in
// app/layout.js uses the same weak-device test, plus phones.
export function sceneTier() {
  const nav = navigator;
  if (nav.connection?.saveData || (nav.deviceMemory && nav.deviceMemory <= 4) || (nav.hardwareConcurrency && nav.hardwareConcurrency <= 4)) return "lite";
  const coarse = window.matchMedia?.("(pointer: coarse)").matches;
  const small = Math.min(window.screen?.width || 1920, window.innerWidth) < 760;
  return coarse || small ? "compact" : "full";
}
