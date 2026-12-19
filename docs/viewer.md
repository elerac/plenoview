# Viewer controls

[Open Plenoview](https://elerac.github.io/plenoview/app/) · [Try a sample](https://elerac.github.io/plenoview/app/?src=https://elerac.github.io/plenoview/cbox_rgb.exr) · [Back to the project](../README.md)

## Open and compare files

Choose **File > Open...** or drop one or more EXR files onto the viewer. **File > Open Folder...** and folder drops include subfolders. You can also open examples from **Gallery**, including Middlebury Stereo, Beachball, Poly Haven, KAIST Hyperspectral, and Polanalyser. Remote samples require a network connection.

The viewer uses TinyEXR v3.2.0 compiled to WebAssembly. It supports multipart files, arbitrary channels, cropped data windows, subsampled channels, scanlines, and tiles. If a scanline file has missing block offsets but intact pixel blocks, the viewer can reconstruct the offsets in memory, including for multipart files. It leaves the source file unchanged.

Each file opens as a new session. Select a thumbnail in **Open Files** on the left to switch images. Filter the list by filename, rename an entry inline, or drag rows to reorder them. Duplicate names appear as `name.exr (2)`, `name.exr (3)`, and so on.

- To compare images, choose **Window > Split Vertically** or **Split Horizontally**. Drag a file from the list onto a pane. Choose **Single Pane** to return.
- Use **Reload** or **Close** on one row, or **File > Reload All** and **File > Close All** for the entire list. Reload reads the original source again.
- Each session remembers its layer and separate camera settings for the image, panorama, and 3D views. Switching files keeps the current view mode and carries over compatible channels, colormap settings, probe position, and region of interest (ROI).
- Turn on **Auto fit selected images** to fit new and newly selected images to the canvas in **Image viewer**.

## Navigate and measure

| Action | Control |
| --- | --- |
| Zoom around the pointer | Scroll the mouse wheel. Use `+` or `-` for keyboard zoom. |
| Pan in Image viewer | Drag with the left mouse button or press `W`, `A`, `S`, or `D`. |
| Read a pixel | Hover to update **Probe**. Click to lock or unlock the sample. |
| Measure an area | Shift-drag in Image viewer. Drag the rectangle to move it or a handle to resize it. |
| Toggle pixel rulers | **View > Rulers** |
| Reorder the active file | `Alt` or `Option` + `↑` / `↓` |
| Split vertically / horizontally on macOS | `Cmd+D` / `Cmd+Shift+D` |
| Preview in full screen | **Window > Full Screen Preview** |
| Export the active display | `Ctrl+S` / `Cmd+S` |

The image view zooms from 0.03125× to 512×. Magnification uses nearest-neighbor sampling so you can inspect individual pixels. Minification uses trilinear mipmap filtering where supported. Without `OES_texture_float_linear`, 32-bit float textures use nearest-neighbor sampling. At high zoom, the image view shows values inside pixels, with RGB components stacked vertically.

The **Probe** panel shows raw linear values before exposure, gamma, or colormap adjustments. The **ROI** panel reports bounds, dimensions, total pixels, and each channel's valid count, minimum, mean, and maximum. **Image Stats** covers the full display selection. A saved ROI survives mode changes and is clipped to the next image's bounds when needed. Clear it from the inspector.

Open **Metadata** in the top bar to check compression, data and display windows, line order, channel names, capture date, renderer, and other EXR header attributes. The top bar also provides **Auto exposure**, invalid-value warnings, screenshot export, full screen, and **Settings**.

## Channels and display settings

Choose a group in the bottom strip or expand its stack to inspect individual channels. The selected layer determines which groups are available.

| Channels | Display |
| --- | --- |
| `R/G/B` or `beauty.R/G/B` | RGB color. Expand the group to see each component in grayscale. |
| `A` or `beauty.A` | Alpha pairs with channels in the same namespace. Expand `RGBA`, `beauty.RGBA`, or `mask,A` to inspect alpha separately. |
| `Z`, masks, or other scalar AOVs | Grayscale. A colormap maps the selected channel directly. |
| XYZ or UV vectors | XYZ maps to red, green, and blue. UV maps to red and green with blue set to zero. |
| Wavelength bands | **Spectral RGB** combines the bands by default. Expand the group to select a wavelength. |
| `M00` through `M33` | **Mueller Matrix** shows a contiguous 4×4 grid in row-major order. Suffixes such as `.Y` create separate grids. Expand **Mueller Matrix.RGB** for individual color components. |

When the previous selection is unavailable, the viewer checks the following groups in order.

1. Ordinary RGB, RGB Mueller, then other RGB groups
2. Normal maps and UV, spectral RGB, then XYZ or position
3. Exact `Y`, grayscale, a complete Mueller grid, then a fallback channel

Use **Settings** to adjust recognition rules, spectral grouping, and Stokes visibility.

### Exposure and colormaps

With **Palette** set to **None**, exposure multiplies linear values by `2^EV` before gamma encoding. The default range is −10 to +10 EV in 0.1 EV steps. **Settings > Minimum EV** and **Maximum EV** also bound colormap EV and auto exposure. The range must include zero. **Auto Exposure Percentile** controls which brightness percentile drives auto exposure.

Choose a palette to map display luminance through a lookup table. Colormaps have separate EV and gamma controls. Changing palettes reuses the display texture.

- Adjust `vmin` and `vmax` with the slider or numeric fields. Double-click **Range** to restore automatic bounds. With automatic tracking enabled, bounds follow changes to the image, layer, and channel. Manual bounds carry over to compatible selections.
- A symmetric auto range uses `v = max(abs(min), abs(max))` and spans `[-v, v]`. Diverging palettes enable **Zero Center** automatically. This keeps manual ranges symmetric and also applies to fixed Stokes defaults.
- **Reverse** flips the color ramp. Double-click **Display** to reset the palette, exposure, gamma, and range controls while keeping the selected channels and camera.

### Polarization

Stokes sets provide normalized components (`S1/S0`, `S2/S0`, `S3/S0`) and derived parameters (`AoLP`, `DoP`, `DoLP`, `DoCP`, `CoP`, `ToP`). The available entries depend on which components are present.

- Scalar sets such as `S0.Y` through `S3.Y` produce entries such as `Stokes AoLP.Y`.
- RGB sets produce entries such as `DoLP.RGB`. With **None**, the viewer computes each component independently. With a colormap, it derives the parameter from Rec.709 luminance. Expand the stack for entries such as `AoLP.G`.
- Spectral sets such as `S0.500nm` through `S3.500nm` group into entries such as `S1/S0 Spectral RGB`. Expand them for individual wavelengths.

Scalar AoLP uses HSV over [0, π], degree parameters use Black-Red over [0, 1], and CoP and ToP use signed ellipticity angles over [−π/4, π/4]. CoP starts with **Zero Center** enabled. Switching within a group such as DoP, DoLP, and DoCP preserves the palette, bounds, range mode, and zero-center setting.

Angle colors can be modulated by their paired degree of polarization. CoP uses DoCP and ToP uses DoP by default. AoLP modulation starts off. Enable it to scale HSV value (`V`) or saturation (`S`) by DoLP. The DoLP gamma control adjusts the modulation strength before conversion back to RGB.

## Panorama and 3D views

Choose **View > Panorama viewer > Panorama image** for an equirectangular panorama (usually 2:1) or a horizontal-cross cubemap (4:3). Drag or use `W/A/S/D` to look around. The wheel adjusts horizontal field of view from 1° to 180°, approaching a hemisphere at the widest angle. The inspector can sample the source image, but the canvas hides pixel labels and probe rectangles. Return to **Image viewer** to edit an ROI.

**Environment lighting (path tracing)** lights a central sphere and six comparison spheres above a circular floor. Orbit the camera to compare reflections while keeping the scene and environment fixed. Rays that miss the scene show the panorama. The six-bounce renderer uses HDR importance sampling, multiple importance sampling, and Russian roulette.

The default limit is 65,536 samples per pixel. Set **Maximum SPP…** or **Max SPP** to a value from 1 to 1,048,576. Raising the limit resumes accumulation. Lowering it stops sampling once the count meets the limit. Exposure and gamma changes preserve progress. Changing the source, camera, viewport, or material resets it. The source-pixel probe is unavailable in this mode. See [polarized path tracing](polarized-path-tracing.md) for Stokes lighting, materials, coordinates, and validation.

Choose **View > 3D viewer** for a point cloud from RGB with depth or position channels. Try the Middlebury `chess1` sample from **Gallery**, drag to orbit, and use the wheel to zoom.

## Export and copy

| Command | Result |
| --- | --- |
| **File > Export...** | A PNG at the full display image size with the active selection, exposure, gamma, colormap, and alpha settings. Choose the PNG compression level in the dialog. |
| **File > Export Screenshot...** | A selected region from the image or panorama view. Multiple regions produce a ZIP. Optionally include JSON to reproduce the view. |
| **File > Export Batch...** | A ZIP of PNGs for the chosen files and channels. Use **Split RGB** to export components separately. |
| **File > Export Colormap...** | A PNG gradient with a choice of palette, dimensions, orientation, and filename. |
| Right-click > **Copy Image** | A clipboard image at 0.25×, 0.5×, 1×, 2×, or 4×. Enlargement uses nearest-neighbor sampling and reduction uses smooth filtering. |

The viewer composites alpha over the background on screen. Full-image PNG exports preserve alpha when present. To capture the rendered scene in path tracing mode, use **Export Screenshot...**. Full-image export saves the source selection.

## Memory use

**Settings > Display Cache Budget** defaults to **Automatic**. Fixed options are 64, 128, 256, 512, and 1024 MB. The viewer remembers this choice locally.

The budget controls retained GPU textures and CPU display buffers. The memory breakdown also includes decoded pixels and analysis data. Decoded files remain in memory until closed, and active resources can exceed the budget. Close unused files to release decoded pixels. Browser and driver overhead can raise total memory use further.

When you open a folder, the viewer estimates how much memory it needs to decode each file, including pixels outside the display window. If a file exceeds the background loading limit on its own, the viewer skips it and loads the remaining files. You can open that file individually or increase the display cache budget.

If a decoder's working memory grows to 128 MiB or more, the viewer releases the decoder after five seconds of inactivity. Your images stay open. The browser reclaims the memory on its own schedule, so total memory use may take longer to drop.
