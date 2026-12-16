import * as Haptics from 'expo-haptics';

export type ImpactWeight = 'light' | 'medium' | 'heavy';

const IMPACT_STYLES: Record<ImpactWeight, Haptics.ImpactFeedbackStyle> = {
  light: Haptics.ImpactFeedbackStyle.Light,
  medium: Haptics.ImpactFeedbackStyle.Medium,
  heavy: Haptics.ImpactFeedbackStyle.Heavy,
};

/**
 * Haptics are purely decorative: every call is best-effort and silently
 * ignored when the device (or test environment) has no haptics engine.
 */
function safely(run: () => Promise<void> | void): void {
  try {
    const result = run();
    if (result && typeof result.catch === 'function') {
      result.catch(() => {});
    }
  } catch {
    // Ignore haptics failures.
  }
}

export function hapticImpact(weight: ImpactWeight = 'light'): void {
  safely(() => Haptics.impactAsync(IMPACT_STYLES[weight]));
}

export function hapticSelection(): void {
  safely(() => Haptics.selectionAsync());
}

export function hapticSuccess(): void {
  safely(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
}
