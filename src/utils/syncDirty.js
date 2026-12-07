// Lightweight dirty-tracking bridge so local settings changes update sync timestamps
// without introducing circular imports between UI utils and databaseService.

let suppressDepth = 0;

export const runWithoutDirtyTracking = (fn) => {
  suppressDepth += 1;
  globalThis.__glasstabSuppressDirty = true;
  try {
    return fn();
  } finally {
    suppressDepth = Math.max(0, suppressDepth - 1);
    globalThis.__glasstabSuppressDirty = suppressDepth > 0;
  }
};

export const isDirtyTrackingSuppressed = () => suppressDepth > 0;

export const notifyLocalSettingChanged = (scope = 'settings') => {
  if (suppressDepth > 0 || globalThis.__glasstabSuppressDirty || typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('glasstab_local_setting_changed', { detail: { scope } })
  );
};
