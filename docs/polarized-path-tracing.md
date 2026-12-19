# Polarized environment path tracing

## Use

1. Open a polarized environment map with **File > Open...** or drop it into the viewer. The example below uses a local `public/penvmap.exr`, which is omitted from the repository.
2. Choose **View > Panorama viewer > Environment lighting (path tracing)**.
3. Select **Rough Conductor**, **Rough Plastic (White)**, or **Rough Plastic (Black)** in the right-hand **View** panel. The conductor starts at **0.01** roughness (`alpha`) and both plastics at **0.1**. Adjust **Roughness** to change the value. All three presets use the Beckmann microfacet distribution. Both plastic presets use the polarized `pplastic` implementation.
4. Select `S0.RGB`, `S1.RGB`, `S2.RGB`, `S3.RGB`, or a derived Stokes channel such as `DoLP.RGB` or `AoLP.RGB` in the channel strip to display its rendered Stokes result in the main viewport. Root RGB displays rendered S0, small channel thumbnails preview the source EXR, and the source-pixel Probe panel stays hidden during path tracing.

Enable **Auto exposure** for an intensity preview of the example HDR map (roughly −8.3 EV). The initial 0 EV display clips much of its high radiance to white.

Polarized lighting activates when the EXR provides complete RGB `S0`, `S1`, and `S2` layers. `S3` is optional and defaults to zero, but if present it must include all three RGB channels. Because the example EXR also includes root RGB, its initial RGB selection activates polarized lighting automatically. Ordinary RGB environments remain unpolarized.

Signed S1–S3 values stay linear throughout light transport. Four RGBA32F render targets accumulate S0–S3 before the viewer evaluates ratios, angles, exposure, gamma, masking, or colormaps. Display changes reuse the accumulated buffer, while source, camera, viewport, and material changes reset it. Validation of rendered fully polarized vectors applies a small FP32 tolerance, and source-image validation keeps its original tolerance.

Each camera path applies its ordered Mueller-matrix throughput to the emitter Stokes vector and rotates the result into the sensor frame. The viewport displays the mean of those rendered vectors. `S1/S0`, `S2/S0`, and `S3/S0` divide the averaged components, and `DoLP = sqrt(S1² + S2²) / S0`, `DoP = sqrt(S1² + S2² + S3²) / S0`, and `AoLP = atan2(S2, S1) / 2` are computed from that same average. Selecting a component never replaces the illumination with that component's EXR texture.

## Reference implementation

The emitter follows [`public/penvmap.cpp`](../public/penvmap.cpp). Optics and materials are ported from [Mitsuba 3 at `f2f30d101bbd5ee07b6e54643c7fef6949924b8f`](https://github.com/mitsuba-renderer/mitsuba3/tree/f2f30d101bbd5ee07b6e54643c7fef6949924b8f):

- `include/mitsuba/render/{mueller,fresnel,microfacet}.h`
- `src/bsdfs/{conductor,roughconductor,pplastic,roughplastic}.cpp`
- `src/integrators/{path,stokes}.cpp`
- `include/mitsuba/render/ior.h` and `src/core/spectrum.cpp`

The [Mitsuba license](../public/licenses/mitsuba.txt) is included in the built site's `licenses/` directory.

### Environment and coordinates

For a scene-to-map direction `d` in emitter-local coordinates, penvmap computes the following texture coordinates.

```
u = atan2(d.x, -d.z) / (2 pi)
v = acos(d.y) / pi
pixel.x = fract(u - 0.5 / W) * W
pixel.y = clamp(v, 0, 1) * (H - 1)
```

Bilinear interpolation wraps the last longitude column back to the first and includes both latitude poles. Every component uses the same bilinear interpolation, including negative values. The renderer repeats edge pixels as needed to reach a minimum width of 2 and height of 3.

Input Stokes vectors use `stokes_basis(-d)` because light propagates toward the scene. The viewer converts directions and bases together with `R = diag(-1, -1, 1)`, a proper 180° rotation around Z, which preserves the viewer's equirectangular orientation and circular-polarization handedness. To reproduce the viewer's scene coordinates in Mitsuba, set the emitter's `to_world` transform to this rotation. Camera orbit rotates only the sensor and leaves the emitter fixed. Output Stokes vectors use the Mitsuba sensor reference axis `cross(ray.d, camera_vertical)`.

The sampling distribution is the bilinear density of `max(luminance(S0), 0) * sin(theta)`, using Mitsuba's RGB luminance coefficients. A cell alias table and conditional linear-density inversion sample the same continuous distribution as penvmap's hierarchical sampler. Random sample sequences differ. MIS compensation is disabled, matching the plugin default.

### Materials and paths

- **Rough Conductor** uses silver optical constants with the rough conductor's Beckmann visible-normal distribution, Smith masking, reflection Jacobian, and full Mueller matrix.
- **Rough Plastic (White/Black)** follows Mitsuba's polarized `pplastic`, combining microfacet dielectric reflection with smooth-interface transmission into and out of a diffuse substrate. Diffuse reflectance is RGB `(1, 1, 1)` for white and `(0, 0, 0)` for black, and both presets keep the dielectric specular reflection. The diffuse Mueller matrix is `T_exit * depolarizer(albedo) * T_entry`. The substrate depolarizes, and exit transmission still generates polarization. Both lobes apply their scattering-plane basis rotations, and sampling mixes Beckmann visible microfacet normals with cosine-weighted diffuse directions using Mitsuba's reflectance-only probability. This material omits roughplastic's transmittance LUT, nonlinear correction, and eta-squared factor. Under polarized environment lighting, the comparison spheres and floor also use pplastic.
- Legacy serialized materials can still load the conductor's delta reflection or depolarizing `roughplastic`, although these options are no longer in the menu. Restored center-sphere materials use the Beckmann distribution. Legacy roughplastic uses Mitsuba's 64-entry rough-interface transmittance table and integrated internal reflectance, and its entire BSDF depolarizes to match Mitsuba.
- Silver eta/k values come from Mitsuba's Ag spectra, projected using its RGB conversion. Run `node scripts/generate-silver-ior.mjs` to reproduce the constants offline.
- Path throughput is a Mueller matrix per RGB channel. Camera-to-emitter path extension right-multiplies each world-basis BSDF. Contributions apply `throughput * BSDF * emitter_Stokes`.
- Direct environment and BSDF samples use power-heuristic MIS. Russian roulette starts after five scattering events, using the maximum RGB M00 throughput and a 0.95 survival cap.

The viewer traces six surface scattering events and then evaluates an escaping environment ray, which matches Mitsuba `max_depth=7` because Mitsuba counts the emitter vertex. Geometry uses the viewer's procedural sphere-and-floor scene, and transport is RGB-only because the supplied plugin does not support spectral variants.

Progressive rendering defaults to 65,536 samples per pixel. Use **View > Panorama viewer > Maximum SPP…** or **Max SPP** in the View panel to set an integer from 1 to 1,048,576. Raising the limit resumes the current accumulation. Lowering it pauses rendering once the sample count reaches or exceeds the limit while keeping existing samples. This setting persists across image sessions and appears in shared viewer state and screenshot reproduction metadata.

Polarized screenshot exports accumulate onto a separate 64-sample surface before computing derived Stokes views, leaving the live viewport's progress intact. Because of the 64-sample budget, exported screenshots can appear noisier than a converged viewport. Full-image export still outputs the source image selection.

This renderer is a standalone GLSL/FP32 port and does not embed a Mitsuba runtime in the browser. Random sequences, floating-point math, and inverse-error-function approximations differ from Mitsuba. The tests check individual calculations numerically. Full images can differ from Mitsuba renderings.

## Validation

```
npm run typecheck
npm run lint
npm test
npx playwright test e2e/polarization-numerics.spec.ts e2e/penvmap-rendering.spec.ts --workers=1
```

The numerical browser tests compare production GLSL against independent Jones/Mueller calculations, covering complex phase, reflection basis conversions, noncommuting matrix chains, sensor rotation, signed environment interpolation, visible-normal PDFs, and a complete mirror path. Integration tests read every production accumulation attachment and switch display, material, and view modes. The real-EXR integration case runs when `public/penvmap.exr` is present locally, while a generated RGB Stokes fixture always runs.

On Windows, set `PLAYWRIGHT_GPU=hardware` to test installed Chrome with ANGLE D3D11 (the default test backend uses SwiftShader). Set `PLAYWRIGHT_PREBUILT=true` to reuse an existing E2E build.

The example 2048×1024 EXR requires about 192 MiB for four environment textures and its full-resolution importance table, on top of decoded channels and viewport accumulation. A single active environment can exceed the cache's standard 128 MiB budget. Closing its session frees these resources.
