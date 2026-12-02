import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

const whatsShopBuildId = Date.now().toString(36);

export default defineConfig(() => {
  return {
    define: {
      __WHATSSHOP_BUILD_ID__: JSON.stringify(whatsShopBuildId),
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        writeBundle(outputOptions): void {
          // Run only after Vite has written the bundle. closeBundle can run
          // even when output files were never emitted, which made the
          // post-build marker step fail with ENOENT on Render.
          const distDir = path.resolve(outputOptions.dir || 'dist');
          if (!fs.existsSync(path.join(distDir, 'index.html'))) {
            return;
          }
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
          // Make the service-worker script change on every production build.
          // Browsers then detect a new deployment even when public/sw.js itself
          // was not edited, install it, and activate it via skipWaiting().
          // The build marker is the entry script file name written into
          // index.html. The running bundle compares it with its own URL, so the
          // marker can never disagree with the deployed code (a timestamp could,
          // because the config may be evaluated more than once per build).
          const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
          const entryMatch = indexHtml.match(/<script[^>]+type="module"[^>]+src="([^"]+\.js)"/);
          const deployedBuildId = entryMatch ? entryMatch[1] : whatsShopBuildId;
          const serviceWorkerPath = path.join(distDir, 'sw.js');
          if (fs.existsSync(serviceWorkerPath)) {
            fs.appendFileSync(serviceWorkerPath, `\n// WhatsShop build version: ${deployedBuildId}\n`);
          }
          // Every deployment publishes an uncached build marker. Already-open
          // tabs poll this endpoint and reload themselves as soon as production
          // changes, even if a browser delays the service-worker update check.
          fs.writeFileSync(
            path.join(distDir, 'version.json'),
            JSON.stringify({ buildId: deployedBuildId, builtAt: new Date().toISOString() }) + '\n',
            'utf8'
          );
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
