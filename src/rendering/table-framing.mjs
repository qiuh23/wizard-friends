import * as THREE from 'three';

// v6 dimensions are in world units. Stretch the bed, translate the joinery.
export const TABLE_DEPTH_SCALE = 1.22;
export const RAIL_EXTENSION = 4.4 * (TABLE_DEPTH_SCALE - 1);
export const TABLE_FELT = Object.freeze({ halfWidth:5.175, halfDepth:3.25 * TABLE_DEPTH_SCALE, y:.36 });
export const TABLE_CAMERA_ANGLE = 58;
const projected = new THREE.Vector3();

/** Keep the model's proportions fixed. Portrait crops the side rails, not the
 * central inlay; wide screens frame the physical timber rim. */
export function frameTableCamera(camera, width, height, {compact=false}={}) {
  const portrait=height>width;
  camera.aspect=width/height;camera.fov=compact?32:43;
  const angle=THREE.MathUtils.degToRad(TABLE_CAMERA_ANGLE);
  const halfFov=Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
  // Portrait reserves the lower part for the hand while retaining a circular
  // inlay in world space. Translation moves the framing, never the model.
  // Aim toward the near rail to compensate for perspective and the hand dock.
  const targetZ=portrait?.85:compact?.32:1.05;
  let distance=portrait?Math.max(9.66,5.98/(2*halfFov*camera.aspect)):compact?9.2:10;
  const update=()=>{
    camera.position.set(0,distance*Math.sin(angle),targetZ+distance*Math.cos(angle));
    camera.lookAt(0,0,targetZ);camera.updateProjectionMatrix();camera.updateMatrixWorld();
  };
  update();
  if(!portrait&&!compact) {
    // Include the chamfered ear wings, clasp tops and apron in the desktop crop.
    const end = 4.65 + RAIL_EXTENSION;
    for(let iteration=0;iteration<80;iteration++) {
      let fits=true;
      for(const x of [-6.75,6.75])for(const z of [-end,end])for(const y of [-.4,.405]) {
        const p=projected.set(x,y,z).project(camera);
        if(Math.abs(p.x)>.98||Math.abs(p.y)>.90)fits=false;
      }
      if(fits)break;
      distance*=1.025;update();
    }
  }
  return {distance,targetZ,angle:TABLE_CAMERA_ANGLE};
}

/** Conservative axis-aligned card area inside the projected felt trapezoid.
 * CSS-pixel coordinates, relative to the WebGL/table viewport. */
export function projectedFeltBounds(camera,width,height) {
  const {halfWidth,halfDepth,y}=TABLE_FELT;
  const project=(x,z)=>{
    const point=projected.set(x,y,z).project(camera);
    return {x:(point.x+1)*width/2,y:(1-point.y)*height/2};
  };
  const farLeft=project(-halfWidth,-halfDepth),farRight=project(halfWidth,-halfDepth);
  const nearLeft=project(-halfWidth,halfDepth),nearRight=project(halfWidth,halfDepth);
  return {left:Math.max(0,farLeft.x,nearLeft.x),right:Math.min(width,farRight.x,nearRight.x),
    top:Math.max(0,farLeft.y,farRight.y),bottom:Math.min(height,nearLeft.y,nearRight.y)};
}

// The clock is circular on the felt. Project its perimeter, including the
// perspective shift of the widest points toward the viewer.
export function projectedAstrolabeBounds(camera, width, height) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (let i = 0; i < 96; i++) {
    const angle = i * Math.PI / 48;
    const p = projected.set(.68 * Math.cos(angle), .358, .68 * Math.sin(angle)).project(camera);
    const x = (1 + p.x) * width / 2, y = (1 - p.y) * height / 2;
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
  }
  return { left:Math.floor(left), top:Math.floor(top), right:Math.ceil(right), bottom:Math.ceil(bottom) };
}

export function tableFrameBounds(width,height,{compact=false}={}) {
  const camera=new THREE.PerspectiveCamera(43,width/height,.1,80);
  frameTableCamera(camera,width,height,{compact});
  return projectedFeltBounds(camera,width,height);
}

// Horizontal breathing room for the fan and its two side bays. A smooth
// maximum avoids a jump at the crossover between width and height limits.
export function frameHomeCamera(camera, width, height) {
  camera.clearViewOffset();
  camera.aspect = width / height;
  camera.fov = 38;
  const span = 7.22 + .75 * THREE.MathUtils.smoothstep(camera.aspect, .25, 1);
  const fit = span / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
  // On very short hosts, reserve the lower corner for the 44px stage toggle.
  const short = (1 - THREE.MathUtils.smoothstep(height, 160, 300))
    * (1 - THREE.MathUtils.smoothstep(width, 310, 410));
  const tiny = short * (1 - THREE.MathUtils.smoothstep(width, 210, 270));
  const radius = (10.25 ** 12 + fit ** 12) ** (1 / 12) * (1 + .24 * short + .18 * tiny);
  const elevation = THREE.MathUtils.degToRad(36 + 4 * (1 - THREE.MathUtils.smoothstep(camera.aspect, .7, 1.8)));
  const pose = { radius, elevation, target: new THREE.Vector3(0, .36, .5 + .65 * short + .65 * tiny) };
  camera.far = Math.max(80, radius + 30);
  camera.updateProjectionMatrix();
  orbitHomeCamera(camera, pose, 0, 0);
  return pose;
}

export function orbitHomeCamera(camera, { radius, elevation, target }, yaw, pitch) {
  radius *= 1 + .14 * THREE.MathUtils.smoothstep(Math.abs(yaw), .054, .354);
  const horizontal = radius * Math.cos(elevation + pitch);
  camera.position.set(horizontal * Math.sin(yaw), radius * Math.sin(elevation + pitch),
    horizontal * Math.cos(yaw)).add(target);
  camera.lookAt(target);
  camera.updateMatrixWorld();
}
