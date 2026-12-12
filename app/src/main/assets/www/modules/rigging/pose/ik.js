const vector = (value, label) => {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite)) {
    throw new TypeError(label + ' must be a finite [x, y, z] vector');
  }
  return value.slice();
};
const add = (a,b) => a.map((v,i)=>v+b[i]);
const sub = (a,b) => a.map((v,i)=>v-b[i]);
const scale = (a,s) => a.map(v=>v*s);
const dot = (a,b) => a.reduce((sum,v,i)=>sum+v*b[i],0);
const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const length = a => Math.sqrt(dot(a,a));
const unit = (a,fallback) => {
  const n=length(a);
  return n>1e-10?scale(a,1/n):fallback.slice();
};

/**
 * Solve a two-segment limb in world space using a target and pole.
 * Returns joint positions; the host adapter is responsible for converting these
 * positions into bone-local rotations and applying them to the live scene.
 */
export function solveTwoBoneIK(rootValue, jointValue, endValue, targetValue, poleValue) {
  const root=vector(rootValue,'Root'), joint=vector(jointValue,'Joint');
  const end=vector(endValue,'End'), target=vector(targetValue,'Target'), pole=vector(poleValue,'Pole');
  const upper=length(sub(joint,root)), lower=length(sub(end,joint));
  if (!(upper>1e-8) || !(lower>1e-8)) throw new RangeError('IK segment lengths must be greater than zero');
  const delta=sub(target,root), requested=length(delta);
  const epsilon=Math.min(1e-5,(upper+lower)*1e-5);
  const minReach=Math.abs(upper-lower)+epsilon, maxReach=upper+lower-epsilon;
  const distance=Math.max(minReach,Math.min(maxReach,requested));
  const direction=unit(delta,[0,1,0]);
  let poleDirection=sub(pole,root);
  poleDirection=sub(poleDirection,scale(direction,dot(poleDirection,direction)));
  if(length(poleDirection)<1e-8){
    const fallback=Math.abs(direction[1])<.9?[0,1,0]:[1,0,0];
    poleDirection=cross(direction,fallback);
  }
  poleDirection=unit(poleDirection,[1,0,0]);
  const along=(upper*upper-lower*lower+distance*distance)/(2*distance);
  const height=Math.sqrt(Math.max(0,upper*upper-along*along));
  const solvedJoint=add(add(root,scale(direction,along)),scale(poleDirection,height));
  const solvedEnd=add(root,scale(direction,distance));
  return Object.freeze({
    joint: solvedJoint,
    end: solvedEnd,
    requestedTarget: target,
    reachable: requested>=minReach && requested<=maxReach,
    requestedDistance: requested,
    solvedDistance: distance,
    upperLength: upper,
    lowerLength: lower,
  });
}
