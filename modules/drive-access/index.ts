import { requireOptionalNativeModule } from 'expo-modules-core';

export type NetworkType = 'wifi' | 'mobile' | 'none';

interface DriveAccessNativeModule {
  connect(): Promise<string>;
  /**
   * Opens Google's own Drive chooser. Resolves to the ids the user picked
   * (the app gets access to exactly those). Missing in older builds.
   */
  pickFolder?(email: string): Promise<string[]>;
  getToken(email: string): Promise<string | null>;
  clearToken(token: string): Promise<void>;
  networkType(): NetworkType;
}

/** Null on platforms or builds without the native part (iOS, older builds, Jest). */
export const driveAccess = requireOptionalNativeModule<DriveAccessNativeModule>('DriveAccess');
