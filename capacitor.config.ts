import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'app.sonata.poc',
  appName: 'Sonata POC',
  webDir: 'dist',
  android: {
    // Sem registro de cada evento no Logcat: no APK de teste ele atrasava o afinador.
    // A latência continua em Ajustes (tabela e botão Copiar).
    loggingBehavior: 'none',
  },
};

export default config;
