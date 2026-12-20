# Plenoview

Plenoview is a multichannel OpenEXR viewer for computational imaging, rendering, and computer vision. Inspect RGB, alpha, depth, AOVs, spectral bands, and polarization data in a browser, on the desktop, or in VS Code.

**[Open the web viewer](https://elerac.github.io/plenoview/app/)** · [Try the Cornell Box](https://elerac.github.io/plenoview/app/?src=https://elerac.github.io/plenoview/cbox_rgb.exr) · [Project page](https://elerac.github.io/plenoview/)

[![Plenoview showing a multichannel OpenEXR image](https://elerac.github.io/plenoview/thumbnail.jpg)](https://elerac.github.io/plenoview/app/)

## Get started

1. Open the viewer in a browser with WebGL2. Drop an `.exr` file onto the canvas or choose **Gallery > cbox_rgb.exr**.
2. Select a channel in the bottom strip. Expand a group to inspect individual components.
3. Hover over a pixel to see its linear values in **Probe**. Click to lock the probe. Choose **Measure ROI** and drag a rectangle, or Shift-drag, to measure a region.
4. Adjust exposure or choose a palette under **Display**. Use **File > Export...** to save the result as a PNG. The source EXR stays unchanged.

## Features

- Compare files or channels side by side. Link zoom, cursor and region measurements, then save the visible layout as a PNG.
- Inspect multipart layers and measure channel statistics for an image or a region of interest.
- Explore panoramas, light a scene with an HDR environment, or view depth and position channels as a 3D point cloud.
- Convert spectral bands to RGB, visualize Stokes parameters, and inspect Mueller matrices.
- Export full images, screenshot regions, batches of file and channel combinations, and colormap gradients.

## Downloads

| Platform | Install |
| --- | --- |
| Windows x64 | [Download the installer](https://github.com/elerac/plenoview/releases/latest/download/Plenoview-windows-x64-setup.exe) |
| macOS on Apple Silicon | [Download the DMG](https://github.com/elerac/plenoview/releases/latest/download/Plenoview-macos-arm64.dmg) |
| VS Code | [Install from the Marketplace](https://marketplace.visualstudio.com/items?itemName=elerac.plenoview-vscode) · [Extension guide](vscode-extension/README.md) |

On Windows, right-click an `.exr` file and choose **Open with** to select Plenoview. To make it the default, search for `.exr` under **Settings > Apps > Default apps**. If Plenoview is missing from the list, browse to `Plenoview.exe`.

See [GitHub Releases](https://github.com/elerac/plenoview/releases/latest) for checksums and release notes.

## Documentation

| I want to… | Guide |
| --- | --- |
| Compare files, measure pixels, or export results | [Viewer controls](docs/viewer.md) |
| Understand channel grouping, Stokes displays, and colormaps | [Channels and display settings](docs/viewer.md#channels-and-display-settings) |
| Render a polarized environment | [Polarized path tracing](docs/polarized-path-tracing.md) |
| Load a remote EXR or embed the viewer in a page | [HTML and JavaScript API](docs/embedding.md) · [Live examples](https://elerac.github.io/plenoview/embed/) |
| Build, test, or extend the viewer | [Development guide](docs/development.md) |
| Check rendering accuracy and startup time | [GPU tests](tests/browser/README.md) · [Shader measurements](docs/shader-compilation-performance.md) |

## Local development

Use Node.js 22–25 and npm 10 or later.

```sh
npm ci
npm run dev
```

Open [the viewer](http://127.0.0.1:5173/app/) or [the project page](http://127.0.0.1:5173/) at the address printed by Vite. Run `npm test` for unit tests or `npm run build` for a static site in `dist/`.

## Sample data attribution

[`middlebury_chess1_rgb_p.exr`](public/middlebury_chess1_rgb_p.exr) is a half-resolution conversion of the `chess1` scene from the Middlebury 2021 mobile stereo datasets. It contains RGB and camera-space positions in meters.
