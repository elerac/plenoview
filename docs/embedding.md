# Embed Plenoview

See the [live examples](https://elerac.github.io/plenoview/embed/) to try the controls. The wrapper registers `<plenoview-viewer>` and `window.Plenoview`.

## Link to a remote file

Append `?src=<encoded-exr-url>` to the [viewer URL](https://elerac.github.io/plenoview/app/). For example, [open the Cornell Box](https://elerac.github.io/plenoview/app/?src=https://elerac.github.io/plenoview/cbox_rgb.exr). Use `encodeURIComponent` if the EXR URL contains query parameters. The EXR host must allow the viewer origin to fetch the file.

## HTML custom element

Load the wrapper script and add the custom element to your page.

```html
<script src="https://elerac.github.io/plenoview/embed/plenoview.js"></script>

<plenoview-viewer
  src="https://elerac.github.io/plenoview/cbox_rgb.exr"
  name="Cornell Box"
  width="640"
  height="420">
</plenoview-viewer>
```

## Attributes

| Attribute | Description |
| --- | --- |
| `src` | EXR URL to load. |
| `name` | Label for the source and, when applicable, its filename. |
| `view` | Choose `image`, `panorama`, or `3d`. |
| `auto-load` | Set to `false` to wait for the user to select **Click to load image**. Defaults to `true`. |
| `width` / `height` | CSS sizes (numeric values are treated as pixels). The defaults are `100%` and `320px`. |
| `viewer-url` | Viewer deployment URL, needed if the wrapper script is served from another location. |
| `source-origin` | Choose the loading policy from `auto`, `parent`, or `viewer`. |
| `bottom-panel` | Show `probe`, `channels`, or `none`. The default is `probe`. |
| `panorama-auto-rotate` | Set to `true` on panorama embeds to rotate the yaw automatically. Defaults to `false`. |
| `panorama-rotation-speed` | Signed panorama rotation speed in degrees per second. Defaults to `6` and clamps to `-60` through `60`. |
| `three-d-auto-orbit` | Set to `true` on 3D embeds to orbit the point cloud around a front view. Defaults to `false`. |
| `three-d-orbit-speed` | Maximum center yaw speed in degrees per second. Defaults to `6` and clamps to `0` through `30`. |
| `three-d-orbit-yaw` | 3D orbit yaw amplitude in degrees. Defaults to `12` and clamps to `0` through `30`. |
| `three-d-orbit-pitch` | 3D orbit pitch amplitude in degrees. Defaults to `2` and clamps to `0` through `8`. |

The embed supports pan, zoom, hover probe or compact channel selection, panorama auto-rotation, 3D point-cloud orbit, and an `Open full viewer` button.

## JavaScript API

Use `Plenoview.create(target, options)` to change the source or view from JavaScript.

```html
<div id="viewer"></div>
<script src="https://elerac.github.io/plenoview/embed/plenoview.js"></script>
<script>
  const viewer = Plenoview.create('#viewer', {
    src: 'https://elerac.github.io/plenoview/cbox_rgb.exr',
    name: 'Cornell Box',
    width: 640,
    height: 420,
    bottomPanel: 'channels',
    autoLoad: true,
    viewerUrl: 'https://elerac.github.io/plenoview/app/'
  });
</script>
```

Use the returned controller to update the viewer.

| Method | Description |
| --- | --- |
| `loadUrl(src, options)` | Load an EXR URL. `options` accepts `name`, `view`, `sourceOrigin`, panorama animation fields, and 3D orbit fields. |
| `loadFile(file, options)` | Load a browser `File`. `options` accepts `name`, `view`, panorama animation fields, and 3D orbit fields. |
| `setView(view)` | Switch to `image`, `panorama`, or `3d`. |
| `setPanoramaAutoRotate(enabled)` | Enable or disable panorama auto-rotation. |
| `setPanoramaRotationSpeed(speedDegPerSecond)` | Set signed panorama rotation speed in degrees per second. |
| `setThreeDAutoOrbit(enabled)` | Enable or disable 3D point-cloud orbit. |
| `setThreeDOrbitSpeed(speedDegPerSecond)` | Set 3D orbit speed. |
| `setThreeDOrbitYaw(yawAmplitudeDeg)` | Set 3D orbit yaw amplitude. |
| `setThreeDOrbitPitch(pitchAmplitudeDeg)` | Set 3D orbit pitch amplitude. |
| `destroy()` | Remove the embedded viewer. |

## Source loading and CORS

- In `auto` mode, the embedding page fetches relative and `blob:` URLs, while the viewer loads absolute remote URLs.
- Set `source-origin="parent"` / `sourceOrigin: 'parent'` or `source-origin="viewer"` / `sourceOrigin: 'viewer'` to force loading on either side.
- Remote files loaded by the viewer must allow CORS requests from the viewer origin, such as `https://elerac.github.io`.
- Loading relative EXR URLs directly from `file://` pages behaves inconsistently across browsers. Serve URL-based examples over local HTTP, or use `loadFile(file)` for local files.
