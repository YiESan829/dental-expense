import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.yiesan.dentalexpense',
  appName: 'Dental & Household Budget',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
