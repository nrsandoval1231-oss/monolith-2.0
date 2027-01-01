import {
  BufferAttribute,
  CustomBlending,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  Vector2,
  Vector3,
} from "three";

export const NoteState = {
  normal: 0,
  dimmed: 1,
  neighbour: 2,
  focal: 3,
  hidden: 4,
} as const;

/** How much larger than its radius a note is drawn in a given state. */
export function emphasis(state: number) {
  return state === NoteState.focal
    ? 1.75
    : state === NoteState.neighbour
      ? 1.3
      : 1;
}
/** Smallest drawn radius in CSS pixels, for a given `uMinPx`. */
export function leastPixels(minimum: number, state: number) {
  return (
    minimum *
    (state === NoteState.neighbour || state === NoteState.focal ? 2.2 : 1)
  );
}
const glsl = (v: number) => v.toFixed(3);

/** Uniforms shared by notes and filaments so both move and fade together. */
/** Largest radius a note is drawn at, in CSS pixels, however near it is. */
export const MAX_RADIUS = 24;
/** The drawn radius in CSS pixels; the vertex shader applies the same limits. */
export function drawnRadius(projected: number, least: number) {
  return Math.min(MAX_RADIUS, Math.max(projected, least));
}

export function sharedUniforms() {
  return {
    uViewport: { value: new Vector2(1, 1) },
    uDpr: { value: 1 },
    uSway: { value: 0 },
    uFocus: { value: 40 },
    uExtent: { value: 20 },
    uNight: { value: 1 },
    uHdr: { value: 0 },
    uCanvas: { value: new Vector3() },
  };
}
export type SharedUniforms = ReturnType<typeof sharedUniforms>;

export const premultiplied = {
  transparent: true,
  blending: CustomBlending,
  blendSrc: OneFactor,
  blendDst: OneMinusSrcAlphaFactor,
} as const;

const vertexShader = `
  uniform vec2 uViewport;
  uniform float uDpr, uSway, uFocus, uExtent, uScale, uMinPx, uHalo, uRecede, uDof, uNight, uHdr, uEnergy, uFloor, uPass;
  attribute vec3 iPosition, iColor, iDrift;
  attribute float iRadius, iState, iHub;
  varying vec2 vUv;
  varying vec3 vColor, vSurface;
  varying float vState, vPx, vBlur, vMist, vAlpha, vExtent, vHub, vZ, vWorld, vSolid, vEnergy;
  void main() {
    vec4 view = modelViewMatrix * vec4(iPosition + iDrift * uSway, 1.);
    float d = -view.z;
    if (d < .2 || iState > 3.5) {
      gl_Position = vec4(2., 2., 2., 1.);
      return;
    }
    float emphasis = iState > 2.5 ? ${glsl(emphasis(NoteState.focal))} : iState > 1.5 ? ${glsl(emphasis(NoteState.neighbour))} : 1.;
    float world = iRadius * uScale * emphasis;
    float px = world * projectionMatrix[1][1] * uViewport.y * .5 / d;
    float least = uMinPx * uDpr * (iState > 1.5 ? ${glsl(leastPixels(1, NoteState.focal))} : 1.);
    vPx = min(max(px, least), ${MAX_RADIUS.toFixed(1)} * uDpr);
    // Below the minimum size, trade opacity for area so that a distant note
    // keeps its energy instead of flickering between pixels.
    float minor = uRecede * (1. - smoothstep(.12, .5, iHub)) * (1. - step(1.5, iState));
    vAlpha = clamp(pow(px / least, 1.5), .34, 1.) * (1. - minor * mix(.85, .6, uNight));
    float depth = d / uFocus;
    float active_ = step(1.5, iState);
    float far = smoothstep(1.1, 1.6, depth);
    float near = 1. - smoothstep(.45, .86, depth);
    vBlur = uDof * (1. - active_) * max(far * .85, near);
    vMist = (1. - active_) * clamp((d - uFocus + uExtent * .2) / (uExtent * 1.15), 0., 1.) * uDof;
    vExtent = 1. + .7 * vBlur + uHalo * (1. - minor) * (.55 + .45 * iHub) * (iState > .5 && iState < 1.5 ? 0. : 1.);
    // Small notes are points of light; as they near they become solid bodies.
    vSolid = smoothstep(36., 90., px / uDpr);
    if (iState > 1.5) vSolid = max(vSolid, .92);
    vEnergy = 0.;
    if (uNight > .5) {
      float dim = iState > .5 && iState < 1.5 ? .12 : 1.;
      vEnergy = uEnergy * (mix(uFloor, 3.4, iHub * iHub) + 4. * smoothstep(.7, 1., iHub)) * vAlpha * (1. - .8 * vMist) * (1. - .4 * vBlur) * dim;
      vExtent = 1.9 + .9 * vBlur + 2.8 * iHub * iHub * (1. - vSolid * .5);
    }
    if (iState > .5 && iState < 1.5) vExtent = max(vExtent, 1.55);
    // The solid pass only needs the body, and no note too faint to have one.
    float opacity = uNight > .5 ? vSolid : vAlpha;
    if (uPass < .5 && opacity <= .55) {
      gl_Position = vec4(2., 2., 2., 1.);
      return;
    }
    float softEdge = max(vBlur * .75, iState > .5 && iState < 1.5 ? .5 : 0.);
    float quad = vPx * (uPass < .5 ? min(vExtent, 1. + softEdge) : vExtent) + 1.5;
    vUv = position.xy * quad / vPx;
    float major = min(1., uRecede * mix(1.6, 1., uNight)) * smoothstep(.22, .6, iHub);
    vColor = mix(iColor, mix(iColor * .45, vec3(1.), uNight), major * .8);
    vState = iState;
    vHub = iHub;
    vZ = view.z;
    vWorld = world * vPx / px;
    vSurface = iPosition * 31.;
    gl_Position = projectionMatrix * view;
    gl_Position.xy += position.xy * quad * 2. / uViewport * gl_Position.w;
  }
`;

const fragmentShader = `
  uniform float uNight, uGlow, uHdr, uPass;
  uniform vec3 uCanvas, uPaper, uOutline;
  uniform mat4 projectionMatrix;
  varying vec2 vUv;
  varying vec3 vColor, vSurface;
  varying float vState, vPx, vBlur, vMist, vAlpha, vExtent, vHub, vZ, vWorld, vSolid, vEnergy;
  vec3 linear(vec3 c) { return pow(max(c, 0.), vec3(2.2)); }
  float hashAt(vec3 p) {
    p = fract(p * vec3(.1031, .1030, .0973));
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  // Interpolated, so a large sphere mottles like paper instead of banding.
  float noiseAt(vec3 p) {
    vec3 i = floor(p);
    vec3 f = p - i;
    f = f * f * (3. - 2. * f);
    vec2 e = vec2(1., 0.);
    return mix(
      mix(mix(hashAt(i), hashAt(i + e.xyy), f.x), mix(hashAt(i + e.yxy), hashAt(i + e.xxy), f.x), f.y),
      mix(mix(hashAt(i + e.yyx), hashAt(i + e.xyx), f.x), mix(hashAt(i + e.yxx), hashAt(i + e.xxx), f.x), f.y),
      f.z) - .5;
  }
  void main() {
    float r = length(vUv);
    float aa = .7 / vPx;
    // Out-of-focus and dimmed notes melt away rather than sit as hard discs.
    float soft = max(aa, max(vBlur * .75, vState > .5 && vState < 1.5 ? .5 : 0.));
    float cover = 1. - smoothstep(1. - soft, 1. + soft, r);
    float z = sqrt(max(0., 1. - r * r));
    vec3 normal = vec3(vUv * min(1., 1. / max(r, .001)) * min(r, 1.), z);
    float resolved = smoothstep(3., 11., vPx) * (1. - vBlur * .7);
    vec3 key = normalize(vec3(-.5, .68, .52));
    float diffuse = dot(normal, key);
    float light = smoothstep(-.5, 1., diffuse);
    float glint = pow(max(0., diffuse), 6.);
    float rim = (1. - z) * (1. - z);
    vec3 lit;
    if (uNight > .5) {
      // A luminous body: bright pigment, warmer shadow side, small glint.
      lit = mix(vColor * vec3(.46, .44, .38), vColor * 1.02, light);
      lit = mix(lit, uPaper, glint * .6);
      lit += vColor * rim * .22;
    } else {
      lit = mix(vColor * vec3(.72, .69, .62), mix(vColor, uPaper, .2), light);
      lit = mix(lit, uPaper, glint * .55 + rim * .1);
    }
    vec3 color = mix(uNight > .5 ? vColor * .93 : vColor, lit, resolved);
    if (resolved > 0. && vPx > 16.) {
      float grain = noiseAt(normal * 14. + vSurface) + .7 * noiseAt(normal * 5. + vSurface);
      color += grain * .085 * smoothstep(16., 40., vPx) * (1. - vBlur);
    }
    if (uNight > .5) {
      // Premultiplied over: alpha 0 adds light, alpha 1 is an occluding body.
      float dimmed = vState > .5 && vState < 1.5 ? 1. : 0.;
      float a = vSolid * cover * (1. - dimmed * .6) * (1. - vBlur * .55);
      float spread = 1. + vBlur * 1.6;
      float core = exp(-r * r * 2.4 / (spread * spread)) / spread;
      float wide = exp(-r / (vExtent * .24)) * vHub * vHub * .2 * max(uHdr, uGlow);
      float edgeFade = 1. - smoothstep(.6, 1., r / vExtent);
      // A steeper curve keeps sand and sage distinct once they glow.
      vec3 tone = pow(max(vColor, 0.), vec3(2.9)) * 1.35;
      vec3 body = linear(mix(color, uCanvas, max(vMist * .72, dimmed * .78)));
      vec3 light = tone * (core + wide) * edgeFade * vEnergy * (1. - vSolid);
      light += tone * wide * edgeFade * vSolid * (1. - dimmed) * (vState > 1.5 ? 2.2 : .9) * (1. - cover);
      float ring_ = vState > 2.5 ? 1. - smoothstep(.4, 1.4, abs(r - 1.42) * vPx) : 0.;
      float eye = min(vZ + z * vWorld, -.1);
      float d01 = -.5 * (projectionMatrix[2][2] + projectionMatrix[3][2] / eye) + .5;
      float solidDepth = vState > 2.5 ? d01 * .4 : vState > 1.5 ? d01 * .5 : d01;
      if (uHdr < .5) {
        // Without HDR, bright points laid over one another approach their
        // own hue: density still reads as brightness and never turns white.
        float glint = clamp((core + wide) * edgeFade * vEnergy * .9, 0., .95) * (1. - vSolid);
        vec3 hot = mix(vColor, uPaper, vHub * .45);
        float total = a + glint * (1. - a);
        vec4 direct = vec4(mix(color, uCanvas, max(vMist * .72, dimmed * .78)) * a + hot * glint * (1. - a), total);
        direct = direct * (1. - ring_) + vec4(uOutline, 1.) * ring_;
        if (direct.a < .004 || (a > .55) != (uPass < .5)) discard;
        gl_FragDepth = solidDepth;
        gl_FragColor = direct;
        return;
      }
      vec3 rgb = body * a + light * (1. - a) + linear(uOutline) * ring_;
      if (max(a, max(rgb.r, rgb.g)) < .002 || (a > .55) != (uPass < .5)) discard;
      gl_FragDepth = solidDepth;
      gl_FragColor = vec4(rgb, max(a, ring_));
      return;
    }
    float mist = vMist * .74;
    float dim = vState > .5 && vState < 1.5 ? 1. : 0.;
    color = mix(color, uCanvas, max(mist, dim * .6));
    float alpha = cover * vAlpha * (1. - vBlur * .35) * (1. - dim * .55);

    float halo = 0.;
    if (vExtent > 1.01) {
      float edge = max(r - .8, 0.) / max(vExtent - .8, .001);
      halo = exp(-edge * 4.2) * (1. - smoothstep(.65, 1., edge)) * (1. - cover);
      halo *= uGlow * (.4 + .6 * vHub) * vAlpha * (1. - mist) * (1. - dim);
      if (vState > 1.5) halo *= 1.9;
    }
    float ring = 0.;
    if (vState > 2.5) ring = 1. - smoothstep(.4, 1.4, abs(r - 1.42) * vPx);

    vec4 result = vec4(color * alpha, alpha);
    // Halos stain the paper with pigment.
    result += vec4(vColor, 1.) * halo * .34 * (1. - alpha);
    result = result * (1. - ring) + vec4(uOutline, 1.) * ring;
    if (max(result.a, max(result.r, result.g)) < .004) discard;
    if ((alpha > .55) != (uPass < .5)) discard;

    float eyeZ = min(vZ + z * vWorld, -.1);
    float depth = -.5 * (projectionMatrix[2][2] + projectionMatrix[3][2] / eyeZ) + .5;
    gl_FragDepth = vState > 2.5 ? depth * .4 : vState > 1.5 ? depth * .5 : depth;
    gl_FragColor = result;
  }
`;

const corners = new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]);

export function createNotes(shared: SharedUniforms) {
  const material = new ShaderMaterial({
    ...premultiplied,
    uniforms: {
      ...shared,
      uScale: { value: 1 },
      uMinPx: { value: 1.2 },
      uHalo: { value: 1.8 },
      uRecede: { value: 0 },
      uDof: { value: 1 },
      uEnergy: { value: 1 },
      uFloor: { value: 0.6 },
      uGlow: { value: 1 },
      uPass: { value: 0 },
      uPaper: { value: new Vector3() },
      uOutline: { value: new Vector3() },
    },
    vertexShader,
    fragmentShader,
  });
  let geometry = new InstancedBufferGeometry();
  // Solid bodies write depth first. Halos, soft edges and rings then draw at
  // their true depth without writing it, so they show over bodies behind them
  // and never hide a link.
  const softMaterial = new ShaderMaterial({
    ...premultiplied,
    depthWrite: false,
    uniforms: { ...material.uniforms, uPass: { value: 1 } },
    vertexShader,
    fragmentShader,
  });
  const mesh = new Mesh(geometry, material);
  const soft = new Mesh(geometry, softMaterial);
  mesh.frustumCulled = soft.frustumCulled = false;
  soft.renderOrder = 0.5;

  function setData(
    position: Float32Array,
    drift: Float32Array,
    radius: Float32Array,
    hub: Uint8Array,
  ) {
    geometry.dispose();
    geometry = new InstancedBufferGeometry();
    const count = radius.length;
    geometry.setAttribute("position", new BufferAttribute(corners, 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const add = (name: string, data: Float32Array | Uint8Array, size: number) =>
      geometry.setAttribute(
        name,
        new InstancedBufferAttribute(data, size, data instanceof Uint8Array),
      );
    add("iPosition", position, 3);
    add("iDrift", drift, 3);
    add("iRadius", radius, 1);
    add("iHub", hub, 1);
    add("iColor", new Uint8Array(count * 3), 3);
    geometry.setAttribute(
      "iState",
      new InstancedBufferAttribute(new Uint8Array(count), 1),
    );
    const moving = geometry.getAttribute("iPosition") as BufferAttribute;
    moving.setUsage(DynamicDrawUsage);
    geometry.instanceCount = count;
    mesh.geometry = soft.geometry = geometry;
  }

  return {
    meshes: [mesh, soft],
    material,
    setData,
    attribute: (name: string) =>
      geometry.getAttribute(name) as InstancedBufferAttribute,
    get geometry() {
      return geometry;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      softMaterial.dispose();
    },
  };
}
