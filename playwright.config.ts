import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4399';
export default defineConfig({
  testDir: 'tests/browser',
  use: { baseURL, viewport: {width: 360, height: 740} },
  webServer: { command: 'npm run preview -- --host 127.0.0.1 --port 4399', url: baseURL },
});
