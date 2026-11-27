import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { QualityLevel } from '../types/game';

// Subtle Cinematic Color Grading + Vignette Shader (Dark Natural Palette, NO neon)
const CinematicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uVignette: { value: 0.34 },
    uContrast: { value: 1.07 },
    uWarmth: { value: new THREE.Vector3(1.03, 1.0, 0.94) },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uVignette;
    uniform float uContrast;
    uniform vec3 uWarmth;
    varying vec2 vUv;

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 col = texel.rgb;

      // Subtle S-curve cinematic contrast & muted warmth
      col = (col - 0.5) * uContrast + 0.5;
      col *= uWarmth;

      // Subtle atmospheric vignette
      float dist = distance(vUv, vec2(0.5));
      float vig = smoothstep(0.88, 0.25, dist);
      col *= mix(1.0 - uVignette, 1.0, vig);

      gl_FragColor = vec4(max(col, 0.0), texel.a);
    }
  `,
};

export class PostProcessingPipeline {
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private gradePass: ShaderPass;
  private fxaaPass: ShaderPass;
  private renderer: THREE.WebGLRenderer;
  private isSoftwareGl: boolean;
  private quality: QualityLevel = 'high';

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    isSoftwareGl: boolean
  ) {
    this.renderer = renderer;
    this.isSoftwareGl = isSoftwareGl;

    const w = renderer.domElement.clientWidth || window.innerWidth;
    const h = renderer.domElement.clientHeight || window.innerHeight;

    this.composer = new EffectComposer(renderer);
    this.composer.addPass(new RenderPass(scene, camera));

    // Restrained cinematic bloom (only high-luminance amber thrusters, cores, sun rim)
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.34, 0.45, 0.86);
    this.composer.addPass(this.bloomPass);

    this.gradePass = new ShaderPass(CinematicGradeShader);
    this.composer.addPass(this.gradePass);

    this.composer.addPass(new OutputPass());

    this.fxaaPass = new ShaderPass(FXAAShader);
    const pr = renderer.getPixelRatio();
    this.fxaaPass.material.uniforms['resolution'].value.set(1 / (w * pr), 1 / (h * pr));
    this.composer.addPass(this.fxaaPass);
  }

  public setQuality(quality: QualityLevel): void {
    this.quality = quality;
    if (this.isSoftwareGl) return;

    if (quality === 'high') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      this.renderer.shadowMap.enabled = true;
      this.bloomPass.enabled = true;
      this.bloomPass.strength = 0.34;
      this.gradePass.enabled = true;
      this.fxaaPass.enabled = true;
    } else if (quality === 'medium') {
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
      this.renderer.shadowMap.enabled = true;
      this.bloomPass.enabled = true;
      this.bloomPass.strength = 0.24;
      this.gradePass.enabled = true;
      this.fxaaPass.enabled = false;
    } else {
      this.renderer.setPixelRatio(1);
      this.renderer.shadowMap.enabled = false;
      this.bloomPass.enabled = false;
      this.gradePass.enabled = false;
      this.fxaaPass.enabled = false;
    }
  }

  public resize(width: number, height: number): void {
    const pr = this.renderer.getPixelRatio();
    this.composer.setSize(width, height);
    this.bloomPass.resolution.set(width, height);
    this.fxaaPass.material.uniforms['resolution'].value.set(1 / (width * pr), 1 / (height * pr));
  }

  public render(scene: THREE.Scene, camera: THREE.Camera): void {
    if (this.isSoftwareGl || this.quality === 'low') {
      this.renderer.render(scene, camera);
    } else {
      this.composer.render();
    }
  }

  public dispose(): void {
    this.bloomPass.dispose();
    this.composer.dispose();
  }
}
