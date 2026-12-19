# Plenoview

Plenoview is an OpenEXR viewer for Visual Studio Code. It opens `.exr` files in a read-only custom editor with the same multichannel inspection tools as the Plenoview web and desktop apps.

## Features

- Decode OpenEXR files locally through the packaged Plenoview viewer and WebAssembly runtime.
- Inspect RGB, alpha, depth, masks, AOVs, vector channels, spectral channels, Stokes parameters, and Mueller matrix layers.
- Switch between image, panorama, and 3D viewer modes.
- Adjust exposure, gamma, colormaps, value ranges, zero-center mapping, and invalid-value display.
- Use pixel probes, metadata inspection, pixel rulers, ROI statistics, and high-zoom pixel labels.
- Open a folder of EXR files and keep multiple decoded images open in one Plenoview editor.
- Export PNG images, screenshot regions, batch ZIPs, and colormap gradients.
- Split the viewer into single, vertical, or horizontal panes for comparison.

## Usage

Open any `.exr` file in VS Code. Plenoview is registered as a custom editor for OpenEXR files.

Open the Command Palette and type `Plenoview` to find these commands.

- `Plenoview: Open EXR File`
- `Plenoview: Open EXR Folder`
- `Plenoview: Export Image`
- `Plenoview: Export Screenshot`
- `Plenoview: Export Batch`
- `Plenoview: Export Colormap`
- `Plenoview: Reload All`
- `Plenoview: Close All`
- `Plenoview: Show Metadata`
- `Plenoview: Open Settings`
- `Plenoview: Image Viewer`
- `Plenoview: Panorama Viewer`
- `Plenoview: 3D Viewer`
- `Plenoview: Toggle Rulers`
- `Plenoview: Split Viewer Vertically`
- `Plenoview: Split Viewer Horizontally`
- `Plenoview: Reset Viewer Panes`

## Read-only files

Plenoview never modifies source `.exr` files. Use the export commands to save PNG images, screenshots, ZIP archives or colormap gradients.

## Requirements

Use desktop VS Code 1.120.0 or newer on a system with WebGL2 support. The extension does not run in VS Code for the Web.

## Privacy

Local EXR files are read through VS Code workspace APIs and decoded inside the Plenoview webview. The extension does not upload local files to a server.

Selecting a remote gallery sample downloads it from its host over HTTPS.

## Links

- Plenoview web app: https://elerac.github.io/plenoview/app/
- Source repository: https://github.com/elerac/plenoview
- Issues: https://github.com/elerac/plenoview/issues
