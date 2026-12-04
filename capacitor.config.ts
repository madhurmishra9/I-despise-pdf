import type { CapacitorConfig } from '@capacitor/cli';

// One web codebase ships as two store apps:
//   Android  -> "I-despise-pdf"  (strings.xml)
//   iOS      -> "I-despise-pdf" (display name set in ios/App/App/Info.plist)
const config: CapacitorConfig = {
  appId: 'io.github.madhurmishra9.idespisepdf',
  appName: 'I-despise-pdf',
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
