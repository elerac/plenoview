import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { colormaps } from './public/colormaps/manifest.json';

const githubPagesBase = '/plenoview/';
const rootDir = fileURLToPath(new URL('.', import.meta.url));
const appHtml = resolve(rootDir, 'app/index.html');
const projectHtml = resolve(rootDir, 'index.html');
const embedHtml = resolve(rootDir, 'embed/index.html');

export default defineConfig(({ mode }) => {
  const desktopBuild = mode === 'desktop';
  const vscodeBuild = mode === 'vscode';
  const appOnlyBuild = desktopBuild || vscodeBuild;
  const base = appOnlyBuild ? './' : process.env.GITHUB_PAGES === 'true' ? githubPagesBase : '/';
  const tauriDevHost = process.env.TAURI_DEV_HOST;
  const tauriPlatform = process.env.TAURI_ENV_PLATFORM;
  const crossOriginIsolated = Boolean(
    tauriPlatform || process.env.VITE_CROSS_ORIGIN_ISOLATED === 'true'
  );
  const isolationHeaders = crossOriginIsolated
    ? {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp'
      }
    : undefined;
  const buildInput = appOnlyBuild
    ? {
        app: appHtml
      }
    : {
        main: projectHtml,
        embed: embedHtml,
        app: appHtml
      };

  return {
    base,
    plugins: [{
      name: 'preload-viewer-colormaps',
      transformIndexHtml(_html, context) {
        if (context.filename !== appHtml) return;
        // Both requests normally wait for WebGL setup, then for each other.
        // Keep the manifest authoritative when the first palette changes.
        return ['manifest.json', colormaps[0].file].map(file => ({
          tag: 'link',
          attrs: { rel: 'preload', as: 'fetch', crossorigin: 'anonymous', href: `${base}colormaps/${file}` },
          injectTo: 'head-prepend' as const
        }));
      }
    }],
    publicDir: appOnlyBuild ? false : 'public',
    // Keep blob workers for packaged WebViews (VS Code only permits blob:).
    // Browsers can fetch and cache each worker on first use.
    resolve: {
      alias: appOnlyBuild ? [{ find: /-worker[.]ts[?]worker$/u, replacement: '-worker.ts?worker&inline' }] : []
    },
    clearScreen: !tauriPlatform,
    server: {
      port: 5173,
      strictPort: Boolean(tauriPlatform || tauriDevHost),
      host: tauriDevHost || '127.0.0.1',
      headers: isolationHeaders,
      hmr: tauriDevHost
        ? {
            protocol: 'ws',
            host: tauriDevHost,
            port: 5173
          }
        : undefined,
      watch: {
        ignored: ['**/src-tauri/**']
      }
    },
    preview: {
      headers: isolationHeaders
    },
    envPrefix: ['VITE_', 'TAURI_ENV_*'],
    build: {
      ...(desktopBuild
        ? {
            outDir: 'dist-desktop',
            target: tauriPlatform === 'windows' ? 'chrome105' : 'safari13',
            minify: process.env.TAURI_ENV_DEBUG ? false : 'esbuild',
            sourcemap: Boolean(process.env.TAURI_ENV_DEBUG)
          }
        : vscodeBuild
          ? {
              outDir: 'vscode-extension/media/plenoview',
              target: 'chrome120',
              minify: 'esbuild',
              sourcemap: false
            }
        : {}),
      rollupOptions: {
        input: buildInput
      }
    }
  };
});
