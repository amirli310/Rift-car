import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.amirli.riftcar',
  appName: 'Rift Car',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
