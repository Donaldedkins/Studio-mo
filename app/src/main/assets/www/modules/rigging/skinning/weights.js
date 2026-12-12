const vector = (value, label) => {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite)) {
    throw new TypeError(label + ' must be a finite [x, y, z] vector');
  }
  return value;
};
const clamp = (v,min,max)=>Math.max(min,Math.min(max,v));
const distanceToSegment = (p,a,b) => {
  const ab=b.map((v,i)=>v-a[i]), ap=p.map((v,i)=>v-a[i]);
  const denom=ab.reduce((s,v)=>s+v*v,0);
  const t=denom>1e-12?clamp(ap.reduce((s,v,i)=>s+v*ab[i],0)/denom,0,1):0;
  return Math.hypot(...p.map((v,i)=>v-(a[i]+ab[i]*t)));
};

/** Generate normalized inverse-distance weights from mesh vertices to bone segments. */
export function computeAutomaticWeights(positionValues,bones,{maxInfluences=4,falloff=2,epsilon=1e-8}={}) {
  const positions=Array.from(positionValues||[]);
  if(!positions.length||positions.length%3||!positions.every(Number.isFinite)) throw new TypeError('Positions must be a non-empty flat array of finite XYZ coordinates');
  if(!Array.isArray(bones)||!bones.length) throw new TypeError('At least one bone is required');
  if(!Number.isInteger(maxInfluences)||maxInfluences<1||maxInfluences>8) throw new RangeError('maxInfluences must be an integer from 1 to 8');
  if(!Number.isFinite(falloff)||falloff<=0||!Number.isFinite(epsilon)||epsilon<=0) throw new RangeError('Falloff and epsilon must be positive finite numbers');
  const prepared=bones.map(b=>{
    if(!b||typeof b.id!=='string'||!b.id) throw new TypeError('Every bone requires a stable string ID');
    return {id:b.id,head:vector(b.head,'Bone head'),tail:vector(b.tail,'Bone tail')};
  });
  const result=new Map(prepared.map(b=>[b.id,new Float32Array(positions.length/3)]));
  for(let i=0;i<positions.length/3;i++){
    const p=positions.slice(i*3,i*3+3);
    const nearest=prepared.map(b=>({id:b.id,score:1/Math.pow(distanceToSegment(p,b.head,b.tail)+epsilon,falloff)}))
      .sort((a,b)=>b.score-a.score).slice(0,maxInfluences);
    const total=nearest.reduce((s,item)=>s+item.score,0);
    for(const item of nearest) result.get(item.id)[i]=item.score/total;
  }
  return result;
}

/** Normalize a per-bone weight map in place, assigning zero-sum vertices to its first bone. */
export function normalizeWeightMap(weights,vertexCount) {
  if(!(weights instanceof Map)||weights.size===0) throw new TypeError('A non-empty Map of bone weights is required');
  if(!Number.isInteger(vertexCount)||vertexCount<1) throw new RangeError('vertexCount must be a positive integer');
  for(const [id,array] of weights){
    if(!(array instanceof Float32Array)||array.length!==vertexCount) throw new TypeError('Weight array length mismatch for bone '+id);
    for(let i=0;i<vertexCount;i++) array[i]=Number.isFinite(array[i])?Math.max(0,array[i]):0;
  }
  const first=weights.values().next().value;
  for(let i=0;i<vertexCount;i++){
    let total=0;for(const array of weights.values()) total+=array[i];
    if(total<=1e-12){first[i]=1;continue;}
    for(const array of weights.values()) array[i]/=total;
  }
  return weights;
}

/** Paint selected vertices while preserving a normalized sum across all bones. */
export function paintWeights(weights,boneId,vertexIndices,value,mode='replace') {
  if(!(weights instanceof Map)||!weights.has(boneId)) throw new Error('Weight group not found: '+boneId);
  if(!Number.isFinite(value)) throw new TypeError('Paint value must be finite');
  if(!['replace','add','subtract'].includes(mode)) throw new TypeError('Unknown weight paint mode: '+mode);
  const target=weights.get(boneId),count=target.length,others=[...weights].filter(([id])=>id!==boneId).map(([,array])=>array);
  const indices=[...new Set(vertexIndices)];
  for(const index of indices){
    if(!Number.isInteger(index)||index<0||index>=count) throw new RangeError('Vertex index out of range: '+index);
    const old=clamp(target[index],0,1),v=clamp(value,0,1);
    const next=mode==='add'?old+(1-old)*v:mode==='subtract'?old*(1-v):v;
    const otherTotal=others.reduce((s,array)=>s+Math.max(0,array[index]),0);
    if(!others.length){target[index]=1;continue;}
    target[index]=next;
    if(otherTotal>1e-12){for(const array of others) array[index]=Math.max(0,array[index])/otherTotal*(1-next);}
    else {target[index]=1;for(const array of others) array[index]=0;}
  }
  return weights;
}
