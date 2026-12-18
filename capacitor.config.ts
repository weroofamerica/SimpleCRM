import type { CapacitorConfig } from '@capacitor/cli'

// The iPhone app (built in the cloud by Codemagic, see codemagic.yaml and docs/IPHONE.md).
// The app's screens are bundled inside it (webDir), so it works like an installed app, not a website.
const config: CapacitorConfig = {
  appId: 'com.roofingamerica.simplecrm',
  appName: 'SimpleCRM',
  webDir: 'dist',
  ios: { contentInset: 'never', scheme: 'SimpleCRM' },
  plugins: {
    PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] },
  },
}

export default config
