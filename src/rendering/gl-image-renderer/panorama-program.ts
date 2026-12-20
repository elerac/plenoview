import vertexSource from '../shaders/fullscreen-triangle.vert.glsl?raw';
import { resolvePanoramaDisplayMode, resolvePanoramaLightingMethod } from '../../panorama-lighting';
import type { ViewerRenderState } from '../../types';
import { normalizeEnvironmentSphereMaterial } from '../../environment-sphere-material';
import { DISPLAY_SOURCE_SLOT_COUNT } from '../../display/bindings';
import {
  COLORMAP_TEXTURE_UNIT,
  ENVIRONMENT_RADIANCE_TEXTURE_UNIT,
  ENVIRONMENT_STOKES_TEXTURE_UNITS,
  PATH_TRACING_ACCUMULATION_TEXTURE_UNIT,
  PATH_TRACING_ENVIRONMENT_TABLE_TEXTURE_UNIT,
  PATH_TRACING_STOKES_TEXTURE_UNITS
} from './constants';
import { createPendingProgram, type PendingProgram } from './pending-program';
import type { PanoramaProgramKind } from './panorama-shader-source';
import { getCommonUniforms, getRequiredUniformLocation } from './program-utils';
import type { PanoramaUniforms, PathTracingPresentUniforms, ProgramBundle } from './types';
import type { EnvironmentReduceUniforms } from './environment-importance-texture';

type ProgramKind = PanoramaProgramKind | 'radiance';
interface PathTracingProgramOptions {
  depolarizingSphere?: boolean;
  accumulationOnly?: boolean;
}
interface ProgramEntry {
  pending: PendingProgram;
  bundle: ProgramBundle<PanoramaUniforms> | null;
}

// Source text is shared by all canvases. Compiled programs belong to one WebGL context.
let shaderSources: typeof import('./panorama-shader-source') | undefined;

export async function preloadPanoramaShaders(): Promise<void> {
  shaderSources ??= await import('./panorama-shader-source');
}

/** Only requested modes compile. Polling never asks the driver to wait for a link. */
export class PanoramaPrograms {
  private readonly entries = new Map<string, ProgramEntry>();
  private pendingReduction: PendingProgram | null = null;
  private reduction: ProgramBundle<EnvironmentReduceUniforms> | null = null;
  private pendingPresent: PendingProgram | null = null;
  private present: ProgramBundle<PathTracingPresentUniforms> | null = null;
  private loadingSources = false;
  private sourceError: Error | null = null;
  private disposed = false;

  constructor(private readonly gl: WebGL2RenderingContext) {}

  private getSources(): typeof shaderSources {
    if (this.disposed) throw new Error('Renderer has been disposed.');
    if (!shaderSources) {
      if (this.sourceError) throw this.sourceError;
      if (!this.loadingSources) {
        this.loadingSources = true;
        void preloadPanoramaShaders().catch((error: unknown) => {
          this.sourceError = error instanceof Error ? error : new Error('Failed to load panorama shaders.');
        });
      }
      // The render loop already polls pending links and can leave panorama at any time.
      return undefined;
    }
    return shaderSources;
  }

  getReduction(): ProgramBundle<EnvironmentReduceUniforms> | null {
    const sources = this.getSources();
    if (!sources || this.reduction) return this.reduction;
    this.pendingReduction ??= createPendingProgram(this.gl, vertexSource, sources.environmentReduceFragmentSource);
    const program = this.pendingReduction.poll();
    if (program) {
      this.reduction = {
        program,
        uniforms: {
          inputTexture: getRequiredUniformLocation(this.gl, program, 'uInputTexture'),
          sourceSize: getRequiredUniformLocation(this.gl, program, 'uSourceSize'),
          inputSize: getRequiredUniformLocation(this.gl, program, 'uInputSize'),
          inputOffsetY: getRequiredUniformLocation(this.gl, program, 'uInputOffsetY')
        }
      };
    }
    return this.reduction;
  }

  getPresent(): ProgramBundle<PathTracingPresentUniforms> | null {
    const sources = this.getSources();
    if (!sources || this.present) return this.present;
    this.pendingPresent ??= createPendingProgram(this.gl, vertexSource, sources.createPathTracingPresentFragmentSource());
    const program = this.pendingPresent.poll();
    if (program) this.present = sources.resolvePathTracingPresentProgram(this.gl, program);
    return this.present;
  }

  get(kind: ProgramKind, polarized = false, options: PathTracingProgramOptions = {}): ProgramBundle<PanoramaUniforms> | null {
    const sources = this.getSources();
    if (!sources) return null;
    const depolarizingSphere = Boolean(options.depolarizingSphere);
    const accumulationOnly = Boolean(options.accumulationOnly);
    const key = kind === 'pathTracing' && polarized
      ? `pathTracingPolarized:${depolarizingSphere}:${accumulationOnly}` : kind;
    let entry = this.entries.get(key);
    if (!entry) {
      entry = {
        pending: createPendingProgram(this.gl, vertexSource, kind === 'radiance'
          ? sources.environmentRadianceFragmentSource
          : sources.createPanoramaFragmentSource(kind, polarized, polarized ? depolarizingSphere : undefined,
            polarized && accumulationOnly)),
        bundle: null
      };
      this.entries.set(key, entry);
    }
    if (entry.bundle) return entry.bundle;
    const program = entry.pending.poll();
    if (!program) return null;
    entry.bundle = this.resolveBundle(program, kind);
    return entry.bundle;
  }

  async prepare(state: ViewerRenderState, signal?: AbortSignal, polarized = false, useAccumulation = false): Promise<void> {
    if (state.viewerMode !== 'panorama') return;
    const kind = resolvePanoramaProgramKind(state);
    const depolarizingSphere = normalizeEnvironmentSphereMaterial(state.environmentSphereMaterial).type === 'roughplastic';
    for (;;) {
      signal?.throwIfAborted();
      const program = this.get(kind, polarized, { depolarizingSphere, accumulationOnly: useAccumulation });
      const needsBake = kind === 'pathTracing' && !polarized;
      const radiance = !needsBake || this.get('radiance');
      const reduction = !needsBake || this.getReduction();
      const present = kind !== 'pathTracing' || !useAccumulation || this.getPresent();
      if (program && radiance && reduction && present) return;
      await new Promise<void>((resolve) => setTimeout(resolve, 16));
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.pendingReduction?.dispose();
    this.pendingReduction = null;
    this.reduction = null;
    this.pendingPresent?.dispose();
    this.pendingPresent = null;
    this.present = null;
    for (const entry of this.entries.values()) entry.pending.dispose();
    this.entries.clear();
  }

  private resolveBundle(program: WebGLProgram, kind: ProgramKind): ProgramBundle<PanoramaUniforms> {
    const gl = this.gl;
    const optional = (name: string) => gl.getUniformLocation(program, name);
    const uniforms: PanoramaUniforms = {
      ...getCommonUniforms(gl, program, true),
      environmentPolarized: optional('uEnvironmentPolarized'),
      conductorEta: optional('uConductorEta'),
      conductorK: optional('uConductorK'),
      environmentSphereRoughSilver: optional('uEnvironmentSphereRoughSilver'),
      environmentSpherePolarizedPlastic: optional('uEnvironmentSpherePolarizedPlastic'),
      pathTracingOutputComponent: optional('uPathTracingOutputComponent'),
      pathTracingOutputColorChannel: optional('uPathTracingOutputColorChannel'),
      environmentRadianceTexture: optional('uEnvironmentRadianceTexture'),
      environmentLinearFiltering: optional('uEnvironmentLinearFiltering'),
      pathTracingMaxBounces: optional('uPathTracingMaxBounces'),
      panoramaYawDeg: optional('uPanoramaYawDeg'),
      panoramaPitchDeg: optional('uPanoramaPitchDeg'),
      panoramaHfovDeg: optional('uPanoramaHfovDeg'),
      pathTracingPass: optional('uPathTracingPass'),
      pathTracingSampleIndex: optional('uPathTracingSampleIndex'),
      pathTracingBlendWeight: optional('uPathTracingBlendWeight'),
      pathTracingPreviousTexture: optional('uPathTracingPreviousTexture'),
      environmentImportanceTexture: optional('uEnvironmentImportanceTexture'),
      environmentImportanceTextureSize: optional('uEnvironmentImportanceTextureSize'),
      environmentImportanceGridSize: optional('uEnvironmentImportanceGridSize'),
      environmentImportanceEntryCount: optional('uEnvironmentImportanceEntryCount'),
      environmentSphereSmoothSilver: optional('uEnvironmentSphereSmoothSilver'),
      environmentSphereDiffuseReflectance: optional('uEnvironmentSphereDiffuseReflectance'),
      environmentSphereAlpha: optional('uEnvironmentSphereAlpha'),
      environmentSphereIntIor: optional('uEnvironmentSphereIntIor'),
      environmentSphereExtIor: optional('uEnvironmentSphereExtIor'),
      environmentSphereDistribution: optional('uEnvironmentSphereDistribution'),
      environmentSphereNonlinear: optional('uEnvironmentSphereNonlinear')
    };
    // These variants deliberately omit unused uniforms; WebGL ignores null writes.
    const required = kind === 'radiance' ? ['uDisplayMode']
      : ['uPanoramaYawDeg', 'uPanoramaPitchDeg', 'uPanoramaHfovDeg'];
    if (kind === 'pathTracing') required.push('uEnvironmentRadianceTexture');
    for (const name of required) getRequiredUniformLocation(gl, program, name);
    gl.useProgram(program);
    gl.uniform1iv(optional('uSourceTextures[0]'), Int32Array.from({ length: DISPLAY_SOURCE_SLOT_COUNT }, (_, index) => index));
    gl.uniform1i(optional('uColormapTexture'), COLORMAP_TEXTURE_UNIT);
    gl.uniform1i(uniforms.environmentRadianceTexture, ENVIRONMENT_RADIANCE_TEXTURE_UNIT);
    gl.uniform1i(uniforms.pathTracingPreviousTexture, PATH_TRACING_ACCUMULATION_TEXTURE_UNIT);
    gl.uniform1i(uniforms.environmentImportanceTexture, PATH_TRACING_ENVIRONMENT_TABLE_TEXTURE_UNIT);
    for (let component = 1; component < 4; component += 1) {
      gl.uniform1i(optional(`uEnvironmentStokesS${component}Texture`), ENVIRONMENT_STOKES_TEXTURE_UNITS[component]);
      gl.uniform1i(optional(`uPathTracingPreviousS${component}Texture`), PATH_TRACING_STOKES_TEXTURE_UNITS[component]);
    }
    gl.uniform1i(optional('uRoughPlasticTransmittanceTexture'), 7);
    return { program, uniforms };
  }
}

export function resolvePanoramaProgramKind(state: ViewerRenderState): PanoramaProgramKind {
  return resolvePanoramaDisplayMode(state.panoramaDisplayMode) === 'image'
    ? 'image' : resolvePanoramaLightingMethod(state.panoramaLightingMethod);
}
