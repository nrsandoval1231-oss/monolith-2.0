import { Color, Sphere, Vector3, type InstancedMesh } from "three";
import palette from "../../../brand/family-tokens.json";

// Intersect the same spheres for input as for shading. In particular, empty
// corners of the bounding quads must let a user pick the note behind them.
export const pickSphere: InstancedMesh["raycast"] = function (
  this: InstancedMesh,
  raycaster,
  hits,
) {
  const sphere = new Sphere();
  const point = new Vector3();
  const matrices = this.instanceMatrix.array;
  let best = raycaster.far;
  let instanceId = -1;
  let priority = -1;
  const emphasis = this.geometry.getAttribute("emphasis");
  for (let i = 0; i < this.count; i++) {
    const offset = i * 16;
    sphere.radius = matrices[offset];
    if (!sphere.radius) continue;
    sphere.center.fromArray(matrices, offset + 12);
    if (!raycaster.ray.intersectSphere(sphere, point)) continue;
    const distance = point.distanceTo(raycaster.ray.origin);
    const state = Math.max(0, emphasis.getX(i));
    if (
      distance < raycaster.near ||
      distance > raycaster.far ||
      state < priority ||
      (state === priority && distance >= best)
    )
      continue;
    priority = state;
    best = distance;
    instanceId = i;
  }
  if (instanceId !== -1)
    hits.push({
      object: this,
      instanceId,
      distance: best,
      point: raycaster.ray.at(best, point),
    });
};

// Analytical spheres cost two triangles per note regardless of zoom. The
// fragment shader reconstructs the surface and writes its true depth, so
// lines disappear inside spheres and the silhouettes stay round up close.
export function sphereMaterial(dark: boolean) {
  return {
    transparent: true,
    uniforms: {
      focusDistance: { value: 18 },
      detail: { value: true },
      outline: {
        value: new Color(
          dark ? palette.sand : palette.olive,
        ).convertLinearToSRGB(),
      },
      paper: { value: new Color(palette.paper).convertLinearToSRGB() },
      canvasColor: {
        value: new Color(
          dark ? palette.night : palette.ivory,
        ).convertLinearToSRGB(),
      },
    },
    vertexShader: `
      uniform float focusDistance;
      attribute float emphasis;
      varying vec3 center, vRay, pigment;
      varying float radius, state, blur, mist;
      void main(){
        center = (modelViewMatrix * instanceMatrix[3]).xyz;
        radius = instanceMatrix[0].x;
        state = emphasis;
        pigment = instanceColor;
        float d = -center.z;
        if (radius <= 0. || d <= radius) {
          gl_Position = vec4(2.,2.,2.,1.);
          return;
        }

        // Defocus is constant over a note. Compute it once per vertex.
        float depth = d / focusDistance;
        float farBlur = smoothstep(1.06,1.37,depth);
        float nearBlur = 1.-smoothstep(.45,.81,depth);
        blur = state>0. ? 0. : max(farBlur,nearBlur);
        mist = state>0. ? 0. : .47*farBlur+.16*nearBlur;
        if (state<0.) mist = max(mist,.26);

        // Project the tangents of a sphere enlarged by its antialiasing and
        // blur footprint. Reject off-screen notes before expanding the quad:
        // a near miss at the eye plane can otherwise fill the entire buffer.
        float bound = radius * (1.12 + .48 * blur);
        vec2 scale = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
        if (any(greaterThan(abs(center.xy)*scale-d, bound*sqrt(1.+scale*scale)))) {
          gl_Position = vec4(2.,2.,2.,1.);
          return;
        }
        vec2 ndc = position.xy;
        if (d > bound) {
          float k = (d-bound)*(d+bound);
          vec2 span = bound * sqrt(k+center.xy*center.xy);
          ndc = clamp(scale*(d*center.xy+position.xy*span)/k,-1.,1.);
        }
        vRay = vec3(ndc / scale, -1.);
        gl_Position = vec4(ndc,0.,1.);
      }`,
    fragmentShader: `
      uniform vec3 paper, canvasColor, outline;
      uniform bool detail;
      uniform mat4 projectionMatrix;
      varying vec3 center, vRay, pigment;
      varying float radius, state, blur, mist;
      float noiseAt(vec3 p) {
        p = fract(p * vec3(.1031,.1030,.0973));
        p += dot(p,p.yzx+33.33);
        return fract((p.x+p.y)*p.z)-.5;
      }
      void main() {
        vec3 ray = normalize(vRay);
        float t = dot(ray, center);
        vec3 offset = (ray*t - center)/radius;
        float r = length(offset);
        float aa = min(.11, .55*fwidth(r));
        float spread = aa + blur*min(.48,.13+aa*7.);
        float coverage = 1.-smoothstep(1.-spread,1.+spread,r);
        float ring = state>1. ? 1.-smoothstep(.006,.021,abs(r-1.085)):0.;
        if (t <= 0. || coverage+ring < .01) discard;
        float z = sqrt(max(0.,1.-r*r));
        vec3 normal = normalize(offset-ray*z);
        float eyeZ = ray.z*(t-radius*z);
        float depth = -.5*(projectionMatrix[2][2]+projectionMatrix[3][2]/eyeZ)+.5;
        gl_FragDepth = state>1. ? .05 : state>0. ? .1 : depth;
        vec3 key = normalize(vec3(-.51,.76,.38));
        float diffuse = dot(normal,key);
        float light = smoothstep(-.62,1.,diffuse);
        float rim = (1.-z)*(1.-z)*(1.-z);
        vec3 shadow = pigment*vec3(.78,.73,.60);
        vec3 color = mix(shadow,pigment*vec3(1.11,1.06,.92),light);
        float highlight = max(0.,diffuse);
        highlight *= highlight;
        color = mix(color,paper,.64*highlight*highlight+.16*rim);
        color += pigment * .12 * max(0.,-normal.y)*(1.-z);
        // Subpixel grain shimmers at reduced navigation resolution.
        if (detail && blur < 1.) {
          vec3 surface = (normal * radius + center) * mat3(viewMatrix) + cameraPosition;
          float grain = noiseAt(floor(surface * 260.))+.6*noiseAt(floor(surface*95.));
          color += grain*.042*(1.-blur);
        }
        color = mix(color,canvasColor,mist);
        gl_FragColor = vec4(mix(color,outline,ring),coverage+ring);
      }`,
  };
}
