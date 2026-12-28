import { requireOptionalNativeModule } from 'expo-modules-core';

export type NetworkType = 'wifi' | 'mobile' | 'none';

interface DriveAccessNativeModule {
  connect(): Promise<string>;
  getToken(email: string): Promise<string | null>;
  clearToken(token: string): Promise<void>;
  networkType(): NetworkType;
}

/** Null on platforms or builds without the native part (iOS, older builds, Jest). */
export const driveAccess = requireOptionalNativeModule<DriveAccessNativeModule>('DriveAccess');
