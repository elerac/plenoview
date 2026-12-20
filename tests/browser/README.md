# Panorama GPU checks

The renderer compiles dedicated ordinary-panorama and path-tracing programs on
first use, caching separate path-tracing variants for polarized and ordinary RGB
environments. `KHR_parallel_shader_compile` lets the render loop poll readiness
without synchronous link-status queries, while a small status message stays
visible during compilation. Screenshot exports wait for program readiness and
restore their source and palette before readback.

Lighting samples a cached RGBA32F texture containing linear values for the
selected channels, and exposure, gamma, palettes, and warning overlays apply
afterward. For ordinary RGB lighting the GPU stores nonnegative Rec. 709
luminance times each pixel’s solid angle in the unused alpha channel. It
reduces these weights into a quadtree. One RGBA texel holds the four child
sums, and the last four leaves are read from the original HDR texture.
The cache enforces a 128 MiB LRU budget that includes this hierarchy,
although a single large active image can exceed that limit. Disposing a session
or layer frees its cache entries. Float rendering requires
`EXT_color_buffer_float`, and linear interpolation also requires
`OES_texture_float_linear`. When parallel compilation is unavailable, the
smaller programs fall back to a synchronous readiness check.

## Real GPU correctness

Run `npm run dev -- --host 127.0.0.1`, then open
`http://127.0.0.1:5173/tests/browser/panorama-gpu-check.html` in Chrome.
The page uses production shader programs and float framebuffer readbacks. It
checks HDR and negative values, non-finite values, alpha, Stokes selection and
masking, hierarchy weights, cache reuse/eviction, and polished silver reflection in
path tracing (including a one-bounce limit).
All checks should pass. The GPU backend and compilation times are printed.
Reload timings may be much faster because the browser/driver caches programs.
For controlled cold comparisons and first-draw timing, see
[shader compilation measurements](../../docs/shader-compilation-performance.md).

## Browser regression tests on Windows

The default Playwright configuration uses SwiftShader. To test installed Chrome
and require a real GPU (D3D11 on Windows), run in PowerShell:

```powershell
npm run build:e2e
$env:PLAYWRIGHT_PREBUILT = 'true'
$env:PLAYWRIGHT_GPU = 'hardware'
npx playwright test e2e/panorama-programs.spec.ts e2e/environment-importance.spec.ts e2e/sphere-importance.spec.ts --workers=1
```

The panorama program test verifies both modes, exposure controls, compilation readiness, and
context health, checks for WebGL errors, and attaches the backend name and
screenshots. The importance tests check the RGB hierarchy on odd grids, integrate
the conditional sphere PDF and verify the mirror Jacobian by finite differences.
For two HDR texels below the horizon, they compare reflected energy and variance
per light on the floor with and without joint sampling, for both polished and
rough silver. Run `Remove-Item Env:PLAYWRIGHT_GPU` to return to the default
software backend. Run
`Remove-Item Env:PLAYWRIGHT_PREBUILT` to resume automatic builds.

## Local validation, September 2026

On NVIDIA RTX 4060 with Chrome ANGLE D3D11, the first split-program timing run
linked ordinary panorama in 1.7 s, the HDR bake in 1.3 s, and path tracing in
1.0 s. Submitting each program took under 1 ms, and compilation was polled
asynchronously. After preliminary loop simplification, the previous combined
shader still took about 38 s. These figures are local measurements and should
not be treated as portable performance thresholds. On this backend, the real-GPU
pixel harness also caught a NaN that bypassed floating-point conditional
sanitization. Selecting finite IEEE-754 integer bits before converting back to
float fixes the bug and prevents NaNs in HDR mip levels.
