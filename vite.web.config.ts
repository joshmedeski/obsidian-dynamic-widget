import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => {
  const prod = mode === 'production';
  const entry = process.env.WEB_ENTRY ?? 'galaxy';
  const source = { galaxy: 'galaxy-web', records: 'records-web', videos: 'videos-web', library: 'library-web', city: 'city-web', 'area-library': 'area-library-web' }[entry];
  if (!source) throw new Error(`Unknown WEB_ENTRY ${entry}`);

  return {
    publicDir: false,
    resolve: {
      alias: {
        '@': resolve(process.cwd(), './src'),
      },
    },
    build: {
      lib: {
        entry: resolve(process.cwd(), `src/${source}.ts`),
        formats: ['es'],
        fileName: () => `${entry}.js`,
      },
      minify: prod,
      sourcemap: prod ? false : 'inline',
      emptyOutDir: false,
      outDir: 'build',
    },
  };
});
