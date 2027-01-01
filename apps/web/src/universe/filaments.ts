import {
  BufferAttribute,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
} from "three";
import { premultiplied, type SharedUniforms } from "./notes";

export const LinkState = {
  normal: 0,
  dimmed: 1,
  highlight: 2,
  hidden: 3,
} as const;

const vertexShader = `
  uniform vec2 uViewport;
  uniform float uDpr, uSway, uFocus, uExtent, uAlpha, uWidth, uDensity, uHdr, uSegments, uCalm, uLeast;
  attribute vec3 iStart, iEnd, iBend, iDriftA, iDriftB, iColorA, iColorB;
  attribute float iSuggested, iState, iRank;
  varying vec3 vColor;
  varying float vAlpha, vSide, vHalf, vDash, vSuggested, vSolid;
  vec2 screen(vec4 view) {
    view.z = min(view.z, -.2);
    vec4 clip = projectionMatrix * view;
    return clip.xy / clip.w * uViewport * .5;
  }
  void main() {
    float highlight = step(1.5, iState);
    if (iState > 2.5 || (highlight < .5 && iRank > uDensity)) {
      gl_Position = vec4(2., 2., 2., 1.);
      return;
    }
    vec3 a = iStart + iDriftA * uSway;
    vec3 b = iEnd + iDriftB * uSway;
    vec3 c = (a + b) * .5 + iBend;
    float t = min(position.x / uSegments, 1.);
    float s = t < .99 ? t + .01 : t - .01;
    vec3 p = mix(mix(a, c, t), mix(c, b, t), t);
    vec3 q = mix(mix(a, c, s), mix(c, b, s), s);
    vec4 view = modelViewMatrix * vec4(p, 1.);
    vec2 along = (screen(modelViewMatrix * vec4(q, 1.)) - screen(view)) * sign(s - t);
    float len = length(along);
    vec2 normal = len > 1e-5 ? vec2(-along.y, along.x) / len : vec2(0., 1.);
    float d = max(-view.z, .2);
    float width = uWidth * uDpr * clamp(uFocus / d, .65, 1.7) * (highlight > .5 ? 2.1 : 1.);
    float drawn = max(width, 1.);
    vHalf = drawn * .5;
    vSide = position.y * (vHalf + 1.);
    float span = length(b - a);
    float mist = clamp((d - uFocus + uExtent * .25) / (uExtent * 1.6), 0., 1.);
    float alpha = highlight > .5 ? .92 : uAlpha * (1. - .78 * mist);
    // Long links thin out in the middle so they never curtain the clusters.
    float middle = 4. * t * (1. - t);
    if (highlight < .5) {
      float reach = clamp(span / (uExtent * .55), 0., 1.);
      // Under additive light long links must survive to join the clusters.
      alpha *= (1. - (uHdr > .5 ? .15 : .4) * reach) * (1. - middle * (.18 + (uHdr > .5 ? .22 : .42) * reach));
      // In a tangle, long links stay visible where they leave a note and go
      // quiet where they all cross, but never below the floor.
      alpha = max(alpha * (1. - middle * reach * (1. - uCalm) * .8), uLeast);
      // A link sweeping past the eye would otherwise fill the frame.
      alpha *= smoothstep(uFocus * .08, uFocus * .4, d);
    }
    if (iState > .5 && iState < 1.5) alpha = max(alpha * .12, uLeast * .6);
    vAlpha = alpha * width / drawn;
    vColor = mix(iColorA, iColorB, t);
    if (uHdr > .5) vColor = pow(vColor, vec3(2.9)) * 1.35;
    // Focused links stay opaque; in light mode all others only add.
    vSolid = uHdr > .5 && highlight < .5 ? 0. : 1.;
    vSuggested = iSuggested;
    float chord = length(screen(modelViewMatrix * vec4(b, 1.)) - screen(modelViewMatrix * vec4(a, 1.)));
    vDash = t * clamp(chord / (9. * uDpr), 2.5, 80.);
    gl_Position = projectionMatrix * view;
    gl_Position.xy += normal * vSide * 2. / uViewport * max(gl_Position.w, 0.);
  }
`;

const fragmentShader = `
  uniform float uNight, uDashBoost;
  uniform vec3 uCanvas;
  varying vec3 vColor;
  varying float vAlpha, vSide, vHalf, vDash, vSuggested, vSolid;
  void main() {
    float alpha = vAlpha * clamp(vHalf + .5 - abs(vSide), 0., 1.);
    if (vSuggested > .5) {
      // Suggested links are always broken, whatever their curve or weight.
      float phase = fract(vDash);
      float edge = max(fwidth(vDash), .02);
      alpha *= 1. - smoothstep(.5 - edge, .5 + edge, phase);
      alpha = min(1., alpha * uDashBoost);
    }
    if (alpha < .0015) discard;
    gl_FragColor = vec4(vColor * alpha, alpha * vSolid);
  }
`;

const MAX_SEGMENTS = 14;

// One ribbon long enough for the finest tier. Vertices carry their step number,
// so coarser tiers only shorten the draw range and upload nothing.
function template(geometry: InstancedBufferGeometry) {
  const vertices = new Float32Array((MAX_SEGMENTS + 1) * 6);
  const index: number[] = [];
  for (let i = 0; i <= MAX_SEGMENTS; i++) {
    vertices.set([i, -1, 0, i, 1, 0], i * 6);
    if (i < MAX_SEGMENTS) {
      const v = i * 2;
      index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
  }
  geometry.setAttribute("position", new BufferAttribute(vertices, 3));
  geometry.setIndex(index);
}

export function createFilaments(shared: SharedUniforms) {
  const material = new ShaderMaterial({
    ...premultiplied,
    depthWrite: false,
    side: DoubleSide,
    forceSinglePass: true,
    uniforms: {
      ...shared,
      uAlpha: { value: 0.4 },
      uCalm: { value: 1 },
      uLeast: { value: 0 },
      uWidth: { value: 1 },
      uDensity: { value: 1 },
      uDashBoost: { value: 1.6 },
      uSegments: { value: 12 },
    },
    vertexShader,
    fragmentShader,
  });
  let geometry = new InstancedBufferGeometry();
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;

  const attribute = (name: string) =>
    geometry.getAttribute(name) as InstancedBufferAttribute;

  function setData(
    edges: Uint32Array,
    suggested: Uint8Array,
    position: Float32Array,
    control: Float32Array | undefined,
    drift: Float32Array,
    rank: (link: number) => number,
  ) {
    geometry.dispose();
    geometry = new InstancedBufferGeometry();
    template(geometry);
    geometry.setDrawRange(0, material.uniforms.uSegments.value * 6);
    const count = edges.length / 2;
    const vectors = ["iStart", "iEnd", "iBend", "iDriftA", "iDriftB"] as const;
    const data = vectors.map(() => new Float32Array(count * 3));
    const flags = new Uint8Array(count);
    const ranks = new Uint8Array(count);
    for (let e = 0; e < count; e++) {
      const a = edges[e * 2] * 3;
      const b = edges[e * 2 + 1] * 3;
      for (let k = 0; k < 3; k++) {
        const o = e * 3 + k;
        data[0][o] = position[a + k];
        data[1][o] = position[b + k];
        data[2][o] = control
          ? control[o] - (position[a + k] + position[b + k]) / 2
          : 0;
        data[3][o] = drift[a + k];
        data[4][o] = drift[b + k];
      }
      flags[e] = suggested[e] ? 1 : 0;
      ranks[e] = Math.floor(rank(e) * 255);
    }
    vectors.forEach((name, i) => {
      const value = new InstancedBufferAttribute(data[i], 3);
      if (i < 2) value.setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, value);
    });
    const byte = (name: string, array: Uint8Array, size: number, norm = true) =>
      geometry.setAttribute(
        name,
        new InstancedBufferAttribute(array, size, norm),
      );
    byte("iColorA", new Uint8Array(count * 3), 3);
    byte("iColorB", new Uint8Array(count * 3), 3);
    byte("iSuggested", flags, 1, false);
    byte("iState", new Uint8Array(count), 1, false);
    byte("iRank", ranks, 1);
    geometry.instanceCount = count;
    mesh.geometry = geometry;
    mesh.visible = count > 0;
  }

  return {
    mesh,
    material,
    setData,
    attribute,
    get geometry() {
      return geometry;
    },
    setSegments(next: number) {
      const segments = Math.max(1, Math.min(MAX_SEGMENTS, Math.round(next)));
      material.uniforms.uSegments.value = segments;
      geometry.setDrawRange(0, segments * 6);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
