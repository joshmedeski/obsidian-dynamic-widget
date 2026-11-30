import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => {
  const prod = mode === 'production';

  return {
    publicDir: false,
    resolve: {
      alias: {
        '@': resolve(process.cwd(), './src'),
      },
    },
    build: {
      lib: {
        entry: resolve(process.cwd(), 'src/galaxy-web.ts'),
        formats: ['es'],
        fileName: () => 'galaxy.js',
      },
      minify: prod,
      sourcemap: prod ? false : 'inline',
      emptyOutDir: false,
      outDir: 'build',
    },
  };
});
