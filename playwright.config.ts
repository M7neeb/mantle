import { defineConfig, devices } from '@playwright/test';

// Edge draws on the real graphics card; CI has none and uses the software one.
const ci = !!process.env.CI;
export default defineConfig({
  testDir: 'tests/e2e', timeout: ci ? 180_000 : 60_000, workers: ci ? 1 : 3, fullyParallel: true, reporter: 'list',
  use: { baseURL: 'http://localhost:4173', launchOptions: ci ? { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } : { args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] } },
  projects: [
    { name: 'desk', grepInvert: /@alone/, use: { channel: ci ? undefined : 'msedge', viewport: { width: 1280, height: 720 } } },
    { name: 'phone', grep: /@phone/, use: { channel: ci ? undefined : 'msedge', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true } },
    // Timing only counts when no other test keeps the graphics card busy.
    { name: 'speed', grep: /@alone/, fullyParallel: false, workers: 1, dependencies: ['desk', 'phone'], use: { channel: ci ? undefined : 'msedge', viewport: { width: 1280, height: 720 } } },
    ...(process.env.SAFARI ? [{ name: 'safari', use: { ...devices['iPhone 15'], launchOptions: {} } }] : []),
  ],
  webServer: { command: 'npx vite preview --port 4173 --strictPort', url: 'http://localhost:4173', reuseExistingServer: !ci },
});
