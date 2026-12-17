import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fleetRelayPlugin } from './vite-plugin-relay';

const certPath = path.resolve(__dirname, 'certs/cert.pem');
const keyPath = path.resolve(__dirname, 'certs/key.pem');
const forceHttpOnly = process.env.HTTP_ONLY === '1';
const hasCerts = !forceHttpOnly && fs.existsSync(certPath) && fs.existsSync(keyPath);

const httpsConfig = hasCerts
  ? {
      cert: fs.readFileSync(certPath),
      key: fs.readFileSync(keyPath),
    }
  : undefined;

export default defineConfig({
  plugins: [react(), fleetRelayPlugin({ httpsEnabled: hasCerts, certPath: hasCerts ? certPath : undefined })],
  server: {
    host: true,
    port: 5173,
    https: httpsConfig,
    // Backend integration edges (Plan 01 / Plan 03):
    // When FastAPI runs on 127.0.0.1:8000, /api/* and /ws/session/* route cleanly over the same origin.
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
      },
      '/ws/session': {
        target: 'ws://127.0.0.1:8000',
        ws: true,
      },
    },
  },
  preview: {
    host: true,
    port: 5173,
    https: httpsConfig,
  },
});
