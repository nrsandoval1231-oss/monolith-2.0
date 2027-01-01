import {
  BufferAttribute,
  BufferGeometry,
  HalfFloatType,
  Mesh,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type Camera,
  type WebGLRenderer,
} from "three";

// The night path: notes and links accumulate linear light in half float, a
// small blur chain spreads it, and one pass tone maps it onto the canvas.

/** Caps keep memory flat on very dense displays. */
const SCENE_PIXELS = 2_300_000;
const BLOOM_PIXELS = 200_000;

const vertexShader = `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * .5 + .5;
    gl_Position = vec4(position.xy, 0., 1.);
  }
`;
const extractShader = `
  uniform sampler2D map;
  uniform vec2 texel;
  varying vec2 vUv;
  void main() {
    vec3 c = vec3(0.);
    for (int x = -1; x <= 1; x += 2)
      for (int y = -1; y <= 1; y += 2)
        c += texture2D(map, vUv + vec2(x, y) * texel).rgb;
    c *= .25;
    float peak = max(c.r, max(c.g, c.b));
    // Only bright cores spill; faint links stay sharp.
    gl_FragColor = vec4(c * smoothstep(.04, .6, peak), 1.);
  }
`;
const blurShader = `
  uniform sampler2D map;
  uniform vec2 step_;
  varying vec2 vUv;
  void main() {
    vec3 c = texture2D(map, vUv).rgb * .227;
    c += (texture2D(map, vUv + step_ * 1.385).rgb + texture2D(map, vUv - step_ * 1.385).rgb) * .316;
    c += (texture2D(map, vUv + step_ * 3.231).rgb + texture2D(map, vUv - step_ * 3.231).rgb) * .07;
    gl_FragColor = vec4(c, 1.);
  }
`;
const compositeShader = `
  uniform sampler2D map, near, wide;
  uniform vec3 uCanvas, uCore;
  uniform float uExposure, uSeeThrough;
  varying vec2 vUv;
  vec3 encode(vec3 c) {
    return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c));
  }
  void main() {
    vec4 s = texture2D(map, vUv);
    vec3 light = s.rgb + (texture2D(near, vUv).rgb * .55 + texture2D(wide, vUv).rgb * .8) * (1. - s.a * .85);
    float peak = max(light.r, max(light.g, light.b));
    vec3 hue = light / max(peak, 1e-5);
    float m = 1. - exp(-peak * uExposure);
    // Map brightness only, so hue survives; the hottest cores lean to ivory.
    vec3 tint = mix(hue, uCore, smoothstep(.8, 1., m) * .5);
    vec3 emitted = uCanvas * (1. - m) + tint * m * .86;
    vec3 color = mix(emitted, min(s.rgb, 1.), s.a);
    float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - .5;
    vec3 shown = encode(color) + grain / 255.;
    gl_FragColor = vec4(shown, 1.);
    if (uSeeThrough > .5) {
      // The least coverage that reproduces this colour over the page canvas.
      vec3 base = encode(uCanvas);
      vec3 delta = shown - base;
      vec3 need = mix(-delta / max(base, 1e-3), delta / max(1. - base, 1e-3), step(0., delta));
      float a = clamp(max(need.r, max(need.g, need.b)), 0., 1.);
      gl_FragColor = vec4(shown - base * (1. - a), a);
    }
  }
`;

export function supportsLight(renderer: WebGLRenderer) {
  return (
    renderer.extensions.has("EXT_color_buffer_float") ||
    renderer.extensions.has("EXT_color_buffer_half_float")
  );
}

export function createLight(renderer: WebGLRenderer) {
  const camera = new OrthographicCamera();
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
  );
  const pass = (fragmentShader: string, uniforms: ShaderMaterial["uniforms"]) =>
    new ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
    });
  const extract = pass(extractShader, {
    map: { value: null },
    texel: { value: new Vector2() },
  });
  const blur = pass(blurShader, {
    map: { value: null },
    step_: { value: new Vector2() },
  });
  const composite = pass(compositeShader, {
    map: { value: null },
    near: { value: null },
    wide: { value: null },
    uCanvas: { value: new Vector3() },
    uCore: { value: new Vector3() },
    uExposure: { value: 1.35 },
    uSeeThrough: { value: 0 },
  });
  const quad = new Mesh(geometry, extract);
  quad.frustumCulled = false;
  const screen = new Scene();
  screen.add(quad);
  const target = (depthBuffer = false) =>
    new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer });
  const scene = target(true);
  const half = [target(), target()];
  const quarter = [target(), target()];
  const full = new Vector2();
  const size = new Vector2();
  const small = new Vector2();

  function draw(material: ShaderMaterial, to: WebGLRenderTarget | null) {
    quad.material = material;
    renderer.setRenderTarget(to);
    renderer.render(screen, camera);
  }
  function soften(
    source: WebGLRenderTarget,
    pair: WebGLRenderTarget[],
    w: number,
    h: number,
  ) {
    blur.uniforms.map.value = source.texture;
    blur.uniforms.step_.value.set(1 / w, 0);
    draw(blur, pair[1]);
    blur.uniforms.map.value = pair[1].texture;
    blur.uniforms.step_.value.set(0, 1 / h);
    draw(blur, pair[0]);
  }

  return {
    /** Size the targets for a drawing buffer; returns the size notes see. */
    resize(drawing: Vector2) {
      if (drawing.equals(full)) return size;
      full.copy(drawing);
      const k = Math.min(1, Math.sqrt(SCENE_PIXELS / (full.x * full.y || 1)));
      size.set(Math.round(full.x * k) || 1, Math.round(full.y * k) || 1);
      const j = Math.min(
        0.25,
        Math.sqrt(BLOOM_PIXELS / (size.x * size.y || 1)),
      );
      small.set(Math.round(size.x * j) || 1, Math.round(size.y * j) || 1);
      scene.setSize(size.x, size.y);
      for (const t of half) t.setSize(small.x, small.y);
      for (const t of quarter) t.setSize(small.x >> 1 || 1, small.y >> 1 || 1);
      return size;
    },
    /** canvas and core are linear colours. */
    render(
      source: Scene,
      view: Camera,
      canvas: Vector3,
      core: Vector3,
      seeThrough: boolean,
    ) {
      composite.uniforms.uSeeThrough.value = +seeThrough;
      const output = renderer.getRenderTarget();
      // These targets are reused, so they must be cleared whatever the host
      // has chosen for its own canvas.
      const autoClear = renderer.autoClear;
      renderer.autoClear = true;
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(scene);
      renderer.render(source, view);
      extract.uniforms.map.value = scene.texture;
      extract.uniforms.texel.value.set(1 / size.x, 1 / size.y);
      draw(extract, half[0]);
      soften(half[0], half, small.x, small.y);
      soften(half[0], quarter, small.x >> 1 || 1, small.y >> 1 || 1);
      renderer.autoClear = autoClear;
      composite.uniforms.map.value = scene.texture;
      composite.uniforms.near.value = half[0].texture;
      composite.uniforms.wide.value = quarter[0].texture;
      composite.uniforms.uCanvas.value.copy(canvas);
      composite.uniforms.uCore.value.copy(core);
      draw(composite, output);
    },
    bytes() {
      const area = small.x * small.y;
      // Half float colour plus depth, then two small ping-pong pairs.
      return size.x * size.y * 12 + area * 16 + (area / 4) * 16;
    },
    dispose() {
      for (const t of [scene, ...half, ...quarter]) t.dispose();
      for (const m of [extract, blur, composite]) m.dispose();
      geometry.dispose();
      full.set(0, 0);
    },
  };
}
