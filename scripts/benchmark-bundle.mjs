import { relative } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build, normalizePath } from 'vite';

const { output } = await build({
  publicDir: false,
  logLevel: 'error',
  build: { write: false, reportCompressedSize: false }
});

const chunks = new Map();
const owners = new Map();
for (const chunk of output) {
  if (chunk.type !== 'chunk') continue;
  const modules = chunk.moduleIds.map(id => normalizePath(relative(process.cwd(), id)));
  for (const id of modules) owners.set(id, chunk.fileName);
  chunks.set(chunk.fileName, {
    modules,
    imports: chunk.imports,
    bytes: Buffer.byteLength(chunk.code),
    gzip: gzipSync(chunk.code).length
  });
}

const fullUi = 'src/app/bootstrap/create-ui.ts';
const embedUi = 'src/embed/embed-viewer-ui.ts';
const deferred = new Set([
  'src/app/bootstrap/export-actions.ts',
  'src/ui/export-dialogs.ts',
  'src/ui/export-image-dialog.ts',
  'src/ui/export-image-batch-dialog.ts',
  'src/ui/export-colormap-dialog.ts',
  'src/ui/spectrum-lattice-renderer.ts',
  'src/ui/spectral-plot-panel.ts',
  'src/rendering/gl-image-renderer/panorama-shader-source.ts',
  'src/rendering/gl-image-renderer/path-tracing-present-program.ts',
  'src/exr.ts',
  'src/vendor/tinyexr_wasm.js'
]);

function mustLoadOnDemand(id) {
  const [path, query] = id.split('?');
  if (path === 'src/exr-worker.ts' || path === 'src/export/export-worker.ts') {
    // A worker URL wrapper is small. An inline worker brings the entire decoder or encoder.
    const params = new URLSearchParams(query);
    return !params.has('worker') || params.has('inline');
  }
  return deferred.has(path) || path.includes('node_modules/fflate/');
}

function report(viewer, selectedUi, excludedUi) {
  // bootstrapApp starts two dynamic imports. Follow only static imports from
  // those roots and the page, counting each shared file once per viewer.
  const roots = ['app/index.html', 'src/app/start-viewer.ts', selectedUi];
  const files = new Set(roots.map(id => {
    if (!owners.has(id)) throw new Error(`Missing startup module ${id}`);
    return owners.get(id);
  }));
  let bytes = 0;
  let gzip = 0;
  for (const file of files) {
    const chunk = chunks.get(file);
    if (!chunk) throw new Error(`Missing startup chunk ${file}`);
    for (const dependency of chunk.imports) files.add(dependency);
    for (const id of chunk.modules) {
      if (excludedUi.includes(id) || mustLoadOnDemand(id)) {
        throw new Error(`${viewer} startup unexpectedly includes ${id} in ${file}`);
      }
    }
    bytes += chunk.bytes;
    gzip += chunk.gzip;
  }
  return { viewer, files: files.size, bytes, gzip };
}

console.log('Web startup JavaScript in bytes, with gzip applied to each file separately');
console.table([
  report('Full', fullUi, [embedUi]),
  report('Embedded', embedUi, [fullUi, 'src/ui/viewer-ui.ts'])
]);
