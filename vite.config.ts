import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(() => {
    return {
      // O LPG mora em freedom.app.br/lpg. O endereço antigo continua valendo:
      // o netlify.toml devolve os mesmos arquivos com e sem o /lpg.
      base: '/lpg/',
      server: {
        port: 3000,
        host: '0.0.0.0',
      },
      plugins: [react()],
      resolve: {
        alias: {
          '@': path.resolve(__dirname, '.'),
        }
      }
    };
});
