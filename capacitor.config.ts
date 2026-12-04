import type { CapacitorConfig } from '@capacitor/cli';

// One web codebase ships as two store apps:
//   Android  -> "ihatepdfonapk"
//   iOS      -> "ihatepdfonios" (display name set in ios/App/App/Info.plist)
const config: CapacitorConfig = {
  appId: 'cv.ihatepdf.app',
  appName: 'ihatepdfonapk',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
  ios: {
    contentInset: 'never',
    webContentsDebuggingEnabled: false,
  },
};

export default config;
