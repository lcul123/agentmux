import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { agentmuxApiPlugin } from './server/vitePlugin';

export default defineConfig({
  plugins: [react(), agentmuxApiPlugin()],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'server/**/*.test.ts'],
  },
});
