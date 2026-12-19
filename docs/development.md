# Developing Plenoview

The web app, desktop app and VS Code extension share a TypeScript viewer and WebGL2 renderer. Vite builds the front end for each host. Start in the repository root with Node.js 22–25 and npm 10 or later.

## Run the viewer

```sh
npm ci
npm run dev
```

Use the URL printed by Vite. The default routes are the [project page](http://127.0.0.1:5173/), [viewer](http://127.0.0.1:5173/app/) and [embed guide](http://127.0.0.1:5173/embed/). For a local test image, open `public/cbox_rgb.exr` in the viewer.

## Where to make changes

| Task | Start here |
| --- | --- |
| Start the viewer | [Entry point](../src/main.ts), [UI selection](../src/app/bootstrap.ts), [shared runtime](../src/app/start-viewer.ts) |
| Open files and manage sessions | [Session controller](../src/controllers/session-controller.ts), [load queue](../src/services/load-queue.ts), [platform adapters](../src/platform/) |
| Decode OpenEXR | [Loader](../src/exr.ts), [TinyEXR runtime](../src/exr-runtime.ts), [display windows](../src/exr-window.ts), [WASM adapter](../wasm/) |
| Recognize channels and compute pixel values | [Channel recognition](../src/channel-recognition.ts), [display evaluators](../src/display/), [analysis](../src/analysis/) |
| Change the interface or interaction | [Viewer state and effects](../src/app/), [UI](../src/ui/), [input handling](../src/interaction/) |
| Render images and manage memory | [WebGL renderer](../src/rendering/gl-image-renderer/), [shaders](../src/rendering/shaders/), [render cache](../src/services/render-cache-service.ts), [memory accounting](../src/memory/) |
| Export images | [Export actions](../src/app/bootstrap/export-actions.ts), [workers and pixels](../src/export/), [PNG encoder](../src/export-image.ts) |
| Embed the viewer | [Public wrapper](../public/embed/plenoview.js), [iframe runtime](../src/embed/), [API guide](embedding.md) |

The loader reads header metadata before decoding. TinyEXR supplies planar float channels and their finite ranges. For a cropped data window, the loader copies the visible rows directly from WASM memory into the final display buffer. Zero padding counts toward the range. When clipping removes part of a channel, the loader recomputes the range from the visible samples and any padding.

The generated decoder is checked in. To rebuild it, use Emscripten 6.0.7 and run `npm run build:tinyexr-wasm`. See the [TinyEXR source notes](../third_party/tinyexr/README.plenoview.md) for the pinned version and source checksums.

## Run checks

```sh
npm run lint
npm run typecheck
npm test
```

Run `npm run test:coverage` to run the unit tests with coverage thresholds. To run the browser tests, install Chromium once, then run Playwright.

```sh
npx playwright install chromium
npm run test:e2e
```

Playwright builds an instrumented site and serves it on port 4173. To reuse a build, run `npm run build:e2e` and set `PLAYWRIGHT_PREBUILT=true` for the test run. Rebuild after changing the source. CI runs the `@gpu-timing` check alone with one worker to avoid contention for SwiftShader.

For rendering changes, see the [GPU checks](../tests/browser/README.md), [shader measurements](shader-compilation-performance.md) and [polarized path tracing tests](polarized-path-tracing.md#validation).

## Measure startup and image processing

Run `npm run bench:bundle` to compare startup JavaScript sizes for the full and embedded viewers. The [bundle check](../scripts/benchmark-bundle.mjs) builds the web app in memory, counts each shared file once per viewer, and reports raw bytes alongside the sum of the individual gzip sizes. It fails if either startup bundle includes the other interface, export tools, panorama shaders, or inline workers. Totals exclude HTML, styles, WebAssembly, and resources fetched after opening an image.

Review the list of entry points in the bundle check whenever you change [the startup imports](../src/app/bootstrap.ts). To verify the totals in a browser, disable the cache and filter the network log to JavaScript. Open `/app/` and `/app/?ui=embed` separately, leaving both viewers empty with the default theme.

Run `npm run bench` to measure cropped EXR decoding, auto exposure, RGB and spectral image statistics, and PNG encoding. The [benchmark inputs](../tests/image-processing.bench.ts) are deterministic. The EXR case changes the display window in memory and leaves the sample file untouched.

For a comparison, keep the benchmark file and Node version the same across both runs. Close other CPU-intensive applications and compare each case with its own baseline. The timings exclude the UI, worker transfers, and GPU rendering.

```sh
npm run bench -- --outputJson baseline.json
npm run bench -- --compare baseline.json
```

## Build and deploy the web app

```sh
npm run build
npm run preview
```

The static site goes to `dist/`. Keep generated builds out of version control. For GitHub Pages, select GitHub Actions as the publishing source. The [Pages workflow](../.github/workflows/pages.yml) runs after [CI](../.github/workflows/ci.yml) succeeds on `main` or on manual dispatch. It sets `GITHUB_PAGES=true` to build with the `/plenoview/` base path, captures the README thumbnail and deploys `dist/`.

## Desktop app

Install stable Rust and the Tauri prerequisites for your operating system. Run `npm run desktop:dev` for development, `npm run desktop:check` for Rust checks and tests, or `npm run desktop:build` to build an installer. On macOS the unsigned app and DMG appear in `src-tauri/target/release/bundle/`.

The release workflow builds the Windows x64 NSIS installer and macOS Apple Silicon DMG and publishes them with checksums. A release tag must have the form `vX.Y.Z` and match the versions in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`.

## VS Code extension

Install the extension dependencies separately. The test and package commands each rebuild the webview assets.

```sh
npm ci --prefix vscode-extension
npm run vscode:test
npm run vscode:package
```

See the [extension guide](../vscode-extension/README.md) for requirements and available commands.

## Add a colormap

Save a NumPy array of shape `(N, 3)` for RGB or `(N, 4)` for RGBA in `public/colormaps/`. Supported types are `float32`, `float64` and `uint8`.

```python
import numpy as np

lut = np.array([
    [1.0, 0.0, 0.0],
    [0.0, 0.0, 0.0],
    [0.0, 1.0, 0.0],
], dtype=np.float32)
np.save("public/colormaps/red_black_green.npy", lut)
```

Append an entry to the `colormaps` array in the [manifest](../public/colormaps/manifest.json).

```json
{
  "label": "Red / Black / Green",
  "file": "red_black_green.npy"
}
```
