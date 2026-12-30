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
      varying float radius, depth, state;
      void main(){
        center = (modelViewMatrix * instanceMatrix[3]).xyz;
        radius = instanceMatrix[0].x;
        state = emphasis;
        pigment = instanceColor;
        depth = -center.z / focusDistance;
        // Enclose the perspective silhouette even at oblique angles.
        float padding = (state > 0. || (depth > .81 && depth < 1.06)) ? 1.12 : 1.55;
        float extent = padding * max(1., length(center) / max(.1, -center.z - radius));
        vRay = center + vec3(position.xy * radius * extent,0.);
        gl_Position = projectionMatrix * vec4(vRay,1.);
        if (radius <= 0. || -center.z <= radius) gl_Position = vec4(2.,2.,2.,1.);
      }`,
    fragmentShader: `
      uniform vec3 paper, canvasColor;
      uniform mat4 projectionMatrix;
      varying vec3 center, vRay, pigment;
      varying float radius, depth, state;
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
        float farBlur = smoothstep(1.06,1.37,depth);
        float nearBlur = 1.-smoothstep(.45,.81,depth);
        float blur = state>0. ? 0. : max(farBlur,nearBlur);
        float aa = min(.11, .55*fwidth(r));
        float spread = aa + blur*min(.48,.13+aa*7.);
        float coverage = 1.-smoothstep(1.-spread,1.+spread,r);
        float ring = state>1. ? 1.-smoothstep(.006,.021,abs(r-1.085)):0.;
        if (coverage+ring < .01) discard;
        float z = sqrt(max(0.,1.-r*r));
        vec3 normal = normalize(offset-ray*z);
        vec4 clip = projectionMatrix * vec4(ray*(t-radius*z),1.);
        gl_FragDepth = state>1. ? .05 : state>0. ? .1 : .5+.5*clip.z/clip.w;
        vec3 key = normalize(vec3(-.51,.76,.38));
        float diffuse = dot(normal,key);
        float light = smoothstep(-.62,1.,diffuse);
        float rim = pow(1.-z,3.);
        vec3 shadow = pigment*vec3(.79,.76,.66);
        vec3 color = mix(shadow,pigment*vec3(1.11,1.06,.94),light);
        color = mix(color,paper,.68*pow(max(0.,diffuse),4.)+.14*rim);
        color += pigment * .12 * max(0.,-normal.y)*(1.-z);
        // Fine matte flecks anchored to the surface instead of screen pixels.
        vec3 surface = (normal * radius + center) * mat3(viewMatrix) + cameraPosition;
        float grain = noiseAt(floor(surface * 260.))+.6*noiseAt(floor(surface*95.));
        color += grain*.042*(1.-blur);
        float mist = state>0. ? 0. : .52*farBlur+.18*nearBlur;
        if(state<0.) mist = max(mist,.31);
        color = mix(color,canvasColor,mist);
        gl_FragColor = vec4(mix(color,pigment,ring),coverage+ring);
      }`,
  };
}
