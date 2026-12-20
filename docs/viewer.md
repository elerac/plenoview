# Viewer controls

[Open Plenoview](https://elerac.github.io/plenoview/app/) · [Try a sample](https://elerac.github.io/plenoview/app/?src=https://elerac.github.io/plenoview/cbox_rgb.exr) · [Back to the project](../README.md)

## Open and compare files

On the empty canvas, choose **Open EXR…** to browse files or **Try sample** to open the Cornell Box from **Gallery**. You can also use **File > Open...** or drop one or more EXR files onto the viewer. **File > Open Folder...** and folder drops include subfolders. Drop an individual EXR while a folder is loading to prioritize that file. The remaining folder images continue loading. You can also open examples from **Gallery**, including Middlebury Stereo, Beachball, Poly Haven, KAIST Hyperspectral, and Polanalyser. Remote samples require a network connection.

The viewer uses TinyEXR v3.2.0 compiled to WebAssembly. It supports multipart files, arbitrary channels, cropped data windows, subsampled channels, scanlines, and tiles. If a scanline file has missing block offsets but intact pixel blocks, the viewer can reconstruct the offsets in memory, including for multipart files. It leaves the source file unchanged.

Each file opens as a new session. Select a thumbnail in **Open Files** on the left to switch images. Rename an entry inline or drag rows to reorder them. A filename filter appears when two or more files are open. For matching filenames, the viewer shows the shortest folder path that distinguishes them or adds a free suffix such as `(2)` or `(3)`.

- Choose **Compare** in the bottom bar, then drag a file from the list onto a pane. Choose **1 pane** to focus on the active image.
- Use **Reload** or **Close** on one row, or **File > Reload All** and **File > Close All** for the entire list. Reload reads the original source again.
- Each session remembers its layer and separate camera settings for the image, panorama, and 3D views. Switching files keeps the current view mode and carries over compatible channels, colormap settings, probe position, and region of interest (ROI).
- Turn on **Auto fit selected images** to fit new and newly selected images to the canvas in **Image viewer**.

### Compare channels or files

Choose **Compare** in the bottom bar. Two copies of the current image appear side by side or stacked, depending on the space available. Click a pane or its header to edit it. The letter beside **Display** identifies the active pane. Drag a channel thumbnail onto a pane to change its channel, or drag an open file onto it to replace its image.

For a quick comparison, open the Cornell Box sample, choose **Compare**, then **4 panes**. Leave RGB in A and expand the RGB stack to assign R, G and B to the other panes. Draw a region in one pane, then click each header to read its measurements.

- Choose **1 pane** in the comparison toolbar or **Window > Single Pane** to focus on the active image. Choose **Restore**, press `Esc`, or choose **1 pane** again to return to the previous layout. Double-clicking a pane header also toggles this view. On a touch screen, tap a header, tap **1 pane**, then tap **Restore** when you’re done.
- **2 panes** recalls the last pair when it includes the active pane. **4 panes** brings the grid back. Hidden panes keep their files, channels, exposure and view settings. They do not receive navigation or measurement changes while hidden.
- Open the arrow beside **4 panes** for **More layouts**. The diagrams show where each pane will go. Choose **Side by side** or **Stacked** to keep a specific direction when resizing, or choose **3 columns** or **Large left** for three panes. Under **Show hidden panes**, choose a pane to bring it into the active position.
- Drag a divider to resize, double-click it to center, or choose **Equalize** in **More layouts** to reset all dividers. A focused divider also accepts arrow keys and Enter.
- To swap positions, drag a pane header onto another pane. A thumbnail follows the pointer and shows the destination letter. Release to slide the two panes into each other’s positions, or press `Esc` to cancel. If your system requests reduced motion, the panes switch instantly. You can also right-click a header or press and hold it on a touch screen, then choose the other pane by letter. With the keyboard, focus the header and press `Shift+F10`. Use the arrow keys to select a pane, `Enter` to swap, or `Esc` to cancel.
- To close a pane, hover over it and click **×** in the upper-right corner. On a touch screen, select the pane first to reveal **×**. Closing a pane removes that view and keeps its file open. Use **Headers** in **More layouts** to hide the labels.
- **Sync all** pauses synchronization. Click **Sync off** to resume the previous selection. The arrow beside the sync button lets you link pan and zoom, the cursor and locked probe, or the region of interest (ROI) independently. Turning an item back on aligns visible 2D images with the active pane.
- **Pixel** aligns EXR display-window coordinates at the same zoom. **Normalized** maps relative positions and matches the displayed width across resolutions while preserving each image’s aspect ratio. Linked probes outside the target data window disappear. Linked regions are clipped to its bounds.

## Navigate and measure

The bottom bar shows the active file, displayed image dimensions, channel count, selection and zoom. **Fit** fits the current image once. **Auto fit selected images** in the top bar applies to future selections. Narrow screens show a shorter summary. Use **Files**, **Channels**, **Display** and **Inspect** to switch panels. Tap the selected panel button again to give the image more room.

| Action | Control |
| --- | --- |
| Zoom around the pointer | Scroll the mouse wheel. Use `+` or `-` for keyboard zoom. |
| Pan in Image viewer | Drag with the left mouse button or press `W`, `A`, `S`, or `D`. |
| Read a pixel | Hover to update **Probe**. Click to lock or unlock the sample. |
| Measure an area | Choose **Measure ROI** and drag with one finger or the mouse in Image viewer. You can also Shift-drag. Drag the rectangle to move it or a handle to resize it. |
| Toggle pixel rulers | **View > Rulers** |
| Reorder the active file | `Alt` or `Option` + `↑` / `↓` |
| Split vertically / horizontally on macOS | `Cmd+D` / `Cmd+Shift+D` |
| Preview in full screen | **Window > Full Screen Preview** |
| Export the active display | `Ctrl+S` / `Cmd+S` |

The image view zooms from 0.03125× to 512×. Magnification uses nearest-neighbor sampling so you can inspect individual pixels. Minification uses trilinear mipmap filtering where supported. Without `OES_texture_float_linear`, 32-bit float textures use nearest-neighbor sampling. At high zoom, the image view shows values inside pixels, with RGB components stacked vertically.

The **Probe** panel shows raw linear values before exposure, gamma, or colormap adjustments. The **ROI** panel reports bounds, dimensions, total pixels, and each channel's valid count, minimum, mean, and maximum. **Image Stats** covers the full display selection. Expand its pixel count to see finite, NaN and infinite counts and the invalid percentage per channel. The summary counts invalid values across all displayed channels, so one pixel can contribute more than one. A saved ROI survives mode changes and is clipped to the next image's bounds when needed. Clear it from the inspector.

Open **Metadata** in the top bar to check compression, data and display windows, line order, channel names, capture date, renderer, and other EXR header attributes. The top bar also provides **Auto exposure**, invalid-value warnings, screenshot export, full screen, and **Settings**.

## Channels and display settings

Choose a group in the bottom strip. Use the arrow beside its channel count to expand or collapse the group, even when the strip shows only names. You can also press `Tab` from the channel tile to focus the arrow, then `Enter` or `Space` to toggle it. The selected layer determines which groups are available.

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

- Adjust `vmin` and `vmax` with the slider or numeric fields. In **Manual** mode, bounds carry over to compatible selections. Choose **Reset** beside **Range** or double-click the label to restore **Auto** mode. The bounds then follow changes to the image, layer, and channel.
- A symmetric auto range uses `v = max(abs(min), abs(max))` and spans `[-v, v]`. Diverging palettes enable **Zero Center** automatically. This keeps manual ranges symmetric and also applies to fixed Stokes defaults.
- **Reverse** flips the color ramp. Choose **Reset** beside **Display** to reset the palette, exposure, gamma, and range while keeping the selected channels and camera. Use **Reset** beside **View** to restore the camera. Double-clicking either heading also resets that section.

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

For ordinary RGB panoramas, the GPU builds a sampling hierarchy using the luminance and solid angle of every source pixel. This helps the renderer find small bright lights such as the sun. It also accounts for linear interpolation between neighboring pixels on equirectangular maps and skips unused areas of horizontal-cross cubemaps. A 2% uniform sampling component keeps all directions reachable. The renderer preserves HDR contributions without clamping, so rare bright outliers can still occur in indirect reflections.

With a silver center sphere and RGB lighting, the renderer also samples reflections of lights anywhere in the panorama. At eligible hits on the floor or comparison spheres, it has a one-in-eight chance of testing a path through the silver sphere toward the environment direction already sampled for direct lighting. It checks both segments for occlusion, even when the direct light is blocked. This adds some ray tests and reuses the existing GPU textures, with no limit on the number of lights.

For polished silver the renderer solves for the mirror point and accounts for the change in solid angle. For rough silver it samples around that point and evaluates the selected material's actual reflection model. Multiple importance sampling combines these paths with ordinary surface sampling and direct lighting at the silver sphere. The extra strategy applies only to RGB panoramas with a silver center sphere.

The default limit is 65,536 samples per pixel. Set **Maximum SPP…** or **Max SPP** to a value from 1 to 1,048,576. Raising the limit resumes accumulation. Lowering it stops sampling once the count meets the limit. Exposure and gamma changes preserve progress. Changing the source, camera, viewport, or material resets it. The source-pixel probe is unavailable in this mode. See [polarized path tracing](polarized-path-tracing.md) for Stokes lighting, materials, coordinates, and validation.

Choose **View > 3D viewer** for a point cloud from RGB with depth or position channels. Try the Middlebury `chess1` sample from **Gallery**, drag to orbit, and use the wheel to zoom.

## Export and copy

| Command | Result |
| --- | --- |
| **File > Export...** | A PNG at the full display image size with the active selection, exposure, gamma, colormap, and alpha settings. Choose the PNG compression level in the dialog. |
| **File > Export Screenshot...** | A PNG of the visible comparison in split view. In single-pane view, export a selected region as a PNG. Multiple regions or **Include reproduction JSON** produce a ZIP. |
| **File > Export Batch...** | A ZIP of PNGs for the chosen files and channels. Use **Split RGB** to export components separately. |
| **File > Export Colormap...** | A PNG gradient with a choice of palette, dimensions, orientation, and filename. |
| Right-click > **Copy Image** | A clipboard image at 0.25×, 0.5×, 1×, 2×, or 4×. Enlargement uses nearest-neighbor sampling and reduction uses smooth filtering. |

When two or more panes are visible, the camera button or **File > Export Screenshot...** opens **Export Comparison**. The PNG captures the visible panes at the canvas resolution, including their current framing, display settings and ROI overlays. Clear **Include pane labels with filenames and channels** to hide the labels. Choose **1 pane** before using the camera to select a region of the active image.

In single-pane view, use the arrow keys to move the active screenshot region and hold `Shift` with the arrows to resize it. Use `Page Up` or `Page Down` to switch regions and `Tab` to reach the export controls.

**Include reproduction JSON** saves a JSON file beside each screenshot in the ZIP. It records the filename, display name, crop, camera and display settings. Enable **Include the source path or full URL in JSON** only when you want to share the location, including any URL query parameters. This option starts off each time you open the dialog.

The viewer composites alpha over the background on screen. Full-image PNG exports preserve alpha when present. To capture the rendered scene in path tracing mode, use **Export Screenshot...**. Full-image export saves the source selection.

## Memory use

**Settings > Display Cache Budget** defaults to **Automatic**. Fixed options are 64, 128, 256, 512, and 1024 MB. The viewer remembers this choice locally.

The budget controls retained GPU textures and CPU display buffers. The memory breakdown also includes decoded pixels and analysis data. Decoded files remain in memory until closed, and active resources can exceed the budget. Close unused files to release decoded pixels. Browser and driver overhead can raise total memory use further.

When you open a folder, the viewer estimates how much memory it needs to decode each file, including pixels outside the display window. If a file exceeds the background loading limit on its own, the viewer skips it and loads the remaining files. You can open that file individually or increase the display cache budget.

If a decoder's working memory grows to 128 MiB or more, the viewer releases the decoder after five seconds of inactivity. Your images stay open. The browser reclaims the memory on its own schedule, so total memory use may take longer to drop.
