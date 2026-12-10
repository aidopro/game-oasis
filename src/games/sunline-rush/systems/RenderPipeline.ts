import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/** HDR (HalfFloat) composer: selective bloom on true emissives, then a display-space speed vignette. */
export class RenderPipeline {
  readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly finish: ShaderPass;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.5, 1.0);
    const q = new URLSearchParams(location.search);
    this.bloom.enabled = !q.has('nobloom');
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.finish = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uFx: { value: new THREE.Vector2() } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform sampler2D tDiffuse; uniform vec2 uFx; varying vec2 vUv;
        void main(){
          float uSpeed = uFx.x; float uFlash = uFx.y;
          vec2 c = vUv - 0.5;
          float r = length(c);
          // speed: subtle radial chromatic split toward the edges
          vec2 off = c * uSpeed * 0.012;
          vec3 col;
          col.r = texture2D(tDiffuse, vUv + off).r;
          col.g = texture2D(tDiffuse, vUv).g;
          col.b = texture2D(tDiffuse, vUv - off).b;
          // speed lines: thin radial streaks that only appear near top speed / boost
          float ang = atan(c.y, c.x);
          float streak = fract(sin(floor(ang * 90.0) * 91.7) * 4375.85);
          float lines = step(0.93, streak) * smoothstep(0.22, 0.6, r) * smoothstep(0.55, 1.0, uSpeed);
          col += vec3(0.85, 0.95, 1.0) * lines * 0.22;
          float vig = 1.0 - smoothstep(0.32 - uSpeed * 0.08, 0.85, r);
          col *= mix(0.55, 1.0, vig);
          col += vec3(1.0, 0.85, 0.7) * uFlash;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.finish.enabled = !q.has('nofinish');
    this.composer.addPass(this.finish);
  }

  setSize(w: number, h: number, dpr: number): void {
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.bloom.resolution.set(w * dpr * 0.5, h * dpr * 0.5);
  }

  setFx(speed01: number, flash: number): void {
    (this.finish.uniforms.uFx.value as THREE.Vector2).set(speed01, flash);
  }

  render(): void {
    this.composer.render();
  }

  dispose(): void {
    this.composer.dispose();
  }
}
