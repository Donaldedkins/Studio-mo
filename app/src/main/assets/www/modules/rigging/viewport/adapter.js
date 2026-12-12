import { createControllerGeometry } from '../controllers/geometry.js';

/** Live armature overlays, Blender-style octahedral bones, controller picking and TRS. */
const vec=(T,a)=>new T.Vector3(a[0],a[1],a[2]), arr=v=>[v.x,v.y,v.z];
export function blendSkinVertex(THREE, position, weights, boneMatrices) {
 const source=new THREE.Vector3(position[0],position[1],position[2]),out=new THREE.Vector3(),result=new THREE.Vector3();
 let total=0;
 for(const [boneId,weight] of weights){const matrix=boneMatrices.get(boneId);if(weight>0&&matrix){out.copy(source).applyMatrix4(matrix);result.addScaledVector(out,weight);total+=weight;}}
 if(total<1e-8)return position.slice();
 if(total<.9999)result.addScaledVector(source,1-total);
 return [result.x,result.y,result.z];
}

export function transformBoneEndpoints(T,head,tail,mode,before,after){
 const h=vec(T,head),t=vec(T,tail);
 if(mode==='translate'){const d=after.position.clone().sub(before.position);h.add(d);t.add(d);}
 else if(mode==='rotate'){const q=after.quaternion.clone().multiply(before.quaternion.clone().invert());t.sub(h).applyQuaternion(q).add(h);}
 else if(mode==='scale'){t.sub(h).multiply(after.scale.clone().divide(before.scale)).add(h);}
 return {head:arr(h),tail:arr(t)};
}
function octahedronGeometry(THREE,length,radius){
 const mid=length*.5;
 const p=[
  0,0,0, 0,length,0,
  radius,mid,0, 0,mid,radius,
  -radius,mid,0, 0,mid,-radius
 ];
 const index=[
  0,2,3, 0,3,4, 0,4,5, 0,5,2,
  1,3,2, 1,4,3, 1,5,4, 1,2,5
 ];
 const g=new THREE.BufferGeometry();
 g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));
 g.setIndex(index);g.computeVertexNormals();return g;
}
function rotateEuler(THREE,v,e){
 const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0]||0,e[1]||0,e[2]||0,'XYZ'));
 return v.applyQuaternion(q);
}
export function createRigViewportAdapter({THREE,camera,canvas,gizmo,getRig,getRiggingModule,onChange,onCommit}){
 const ray=new THREE.Raycaster(),pointer=new THREE.Vector2();
 let owner=null,group=null,pivot=null,selected=null,selectedKind=null,drag=null;
 const skinMeshes=new Map();
 const mat=c=>new THREE.MeshStandardMaterial({color:c,roughness:.7,metalness:0,side:THREE.DoubleSide,depthTest:false,depthWrite:false});
 const normal=mat(0xcbd2dc),active=mat(0xffa329),control=mat(0x69c8ff);
 const controllerMaterials=new Map();
 const controllerMaterial=c=>{if(!controllerMaterials.has(c))controllerMaterials.set(c,new THREE.LineBasicMaterial({color:c,depthTest:false,depthWrite:false,transparent:true}));return controllerMaterials.get(c);};
 function clear(){if(group){group.traverse(n=>{if(n.geometry)n.geometry.dispose();});group.removeFromParent();}group=null;pivot=null;}
 function setOwner(o){
  if(owner===o){sync();return;}
  if(gizmo.object===pivot)gizmo.detach();clear();owner=o||null;selected=null;selectedKind=null;
  if(owner){group=new THREE.Group();group.name='Anora Rigging Viewport Overlays';group.userData.helper=true;owner.root.add(group);}
  sync();
 }
 function transformedBone(b,rig){
  const c=[...rig.controllers.values()].find(x=>x.boneId===b.id);
  const rh=b.restHead||b.head,rt=b.restTail||b.tail;
  const head=vec(THREE,rh),direction=vec(THREE,rt).sub(head);
  if(c){
   head.add(vec(THREE,c.offset||[0,0,0]));
   rotateEuler(THREE,direction,c.rotation||[0,0,0]);
  }
  return {head,tail:head.clone().add(direction)};
 }
 function makeBoneMesh(b,rig){
  const {head,tail}=transformedBone(b,rig),d=tail.clone().sub(head),length=Math.max(d.length(),.001);
  const radius=Math.max(.012,Math.min(.09,length*.12));
  const geometry=octahedronGeometry(THREE,length,radius);
  const material=b.id===selected&&selectedKind==='bone'?active:(b.role==='control'?control:normal);
  const mesh=new THREE.Mesh(geometry,material);
  mesh.position.copy(head);mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize());
  mesh.userData.boneId=b.id;mesh.userData.helper=true;mesh.renderOrder=10000;
  return mesh;
 }
 function makeController(c,rig){
  const b=rig.bones.get(c.boneId);if(!b||c.visible===false)return null;
  const {head}=transformedBone(b,rig);
  const root=new THREE.Group();root.name='Rig controller '+(c.name||c.id);
  root.position.copy(vec(THREE,b.restHead||b.head)).add(vec(THREE,c.offset||[0,0,0]));
  root.rotation.set(...(c.rotation||[0,0,0]));
  const s=Number(c.size)||1;root.scale.setScalar(s);
  root.userData.controllerId=c.id;root.userData.helper=true;
  const paths=createControllerGeometry(c.shape,{size:1,offset:[0,0,0],points:c.customCurve});
  for(const path of paths){
   const points=path.map(p=>vec(THREE,p));
   const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),controllerMaterial(c.id===selected&&selectedKind==='controller'?'#ff9f43':(c.color||'#69c8ff')));
   line.userData.controllerId=c.id;line.userData.helper=true;line.renderOrder=10002;root.add(line);
  }
  return root;
 }
 function draw(){
  if(!group)return;
  for(const n of [...group.children])if(n!==pivot){n.traverse(x=>{if(x.geometry)x.geometry.dispose();});group.remove(n);}
  const rig=getRig();if(!rig)return;
  for(const b of rig.bones.values())group.add(makeBoneMesh(b,rig));
  for(const c of rig.controllers.values()){const widget=makeController(c,rig);if(widget)group.add(widget);}
 }

 function bindMeshes(){
  if(!owner)throw new Error('Select a mesh object before binding');
  const rig=getRig(),api=getRiggingModule?.();
  if(!rig||!api)throw new Error('Create a rig before binding the mesh');
  owner.root.updateMatrixWorld(true);
  const meshes=[];
  owner.root.traverse(node=>{if(node.isMesh&&node.geometry?.attributes?.position)meshes.push(node);});
  if(!meshes.length)throw new Error('The selected object contains no deformable mesh geometry');
  let total=0;
  for(const mesh of meshes){
   const position=mesh.geometry.attributes.position;
   if(position.count>150000)throw new Error('This mesh exceeds the 150,000 vertex mobile skinning limit');
   mesh.updateWorldMatrix(true,false);
   const bind=[];
   for(let i=0;i<position.count;i++){
    const p=new THREE.Vector3().fromBufferAttribute(position,i);
    mesh.localToWorld(p);owner.root.worldToLocal(p);
    bind.push(p.x,p.y,p.z);
   }
   const meshId=String(owner.id)+':'+mesh.uuid;
   api.bindMeshWeights(rig.id,meshId,bind,{maxInfluences:4,falloff:2});
   const binding=api.getSkinBinding(rig.id,meshId),weights=api.getMeshWeights(rig.id,meshId);
   const influences=Array.from({length:position.count},(_,i)=>[...weights].filter(([,values])=>values[i]>0).map(([boneId,values])=>[boneId,values[i]]));
   skinMeshes.set(meshId,{mesh,owner,binding,influences});
   total+=position.count;
  }
  sync();return {meshCount:meshes.length,vertexCount:total};
 }

 function restoreBindings(){
  const rig=getRig(),api=getRiggingModule?.();
  if(!owner||!rig||!api)return 0;
  owner.root.updateMatrixWorld(true);
  let restored=0;
  owner.root.traverse(mesh=>{
   if(!mesh.isMesh||!mesh.geometry?.attributes?.position)return;
   const meshId=String(owner.id)+':'+mesh.uuid;
   const binding=api.getSkinBinding(rig.id,meshId),weights=api.getMeshWeights(rig.id,meshId);
   if(!binding||!weights)return;
   const influences=Array.from({length:binding.vertexCount},(_,i)=>[...weights].filter(([,values])=>values[i]>0).map(([boneId,values])=>[boneId,values[i]]));
   skinMeshes.set(meshId,{mesh,owner,binding,influences});restored++;
  });
  updateSkinning();return restored;
 }

 function updateSkinning(){
  const rig=getRig(),api=getRiggingModule?.();
  if(!owner||!rig||!api||!skinMeshes.size)return 0;
  owner.root.updateMatrixWorld(true);
  const yAxis=new THREE.Vector3(0,1,0);
  const transforms=new Map();
  for(const bone of rig.bones.values()){
   const restHead=bone.restHead||bone.head,restTail=bone.restTail||bone.tail;
   const posed=transformedBone(bone,rig);
   const restDir=vec(THREE,restTail).sub(vec(THREE,restHead));
   const poseDir=posed.tail.clone().sub(posed.head);
   if(restDir.lengthSq()<1e-12||poseDir.lengthSq()<1e-12)continue;
   const restQ=new THREE.Quaternion().setFromUnitVectors(yAxis,restDir.clone().normalize());
   const poseQ=new THREE.Quaternion().setFromUnitVectors(yAxis,poseDir.clone().normalize());
   const deltaQ=poseQ.multiply(restQ.invert());
   const matrix=new THREE.Matrix4().compose(posed.head,deltaQ,new THREE.Vector3(1,1,1));
   const inverseRest=new THREE.Matrix4().makeTranslation(-restHead[0],-restHead[1],-restHead[2]);
   matrix.multiply(inverseRest);
   transforms.set(bone.id,matrix);
  }
  let changed=0;
  for(const [meshId,entry] of skinMeshes){
   if(entry.owner!==owner||!entry.mesh.parent)continue;
   const binding=entry.binding,influences=entry.influences;
   if(!binding||!influences)continue;
   const mesh=entry.mesh,attr=mesh.geometry.attributes.position;
   mesh.updateWorldMatrix(true,false);
   const toOwner=mesh.matrixWorld.clone().premultiply(owner.root.matrixWorld.clone().invert());
   const fromOwner=toOwner.clone().invert();
   for(let i=0;i<binding.vertexCount;i++){
    const deformed=blendSkinVertex(THREE,[binding.positions[i*3],binding.positions[i*3+1],binding.positions[i*3+2]],influences[i],transforms);
    const local=new THREE.Vector3(deformed[0],deformed[1],deformed[2]).applyMatrix4(fromOwner);
    attr.setXYZ(i,local.x,local.y,local.z);
   }
   attr.needsUpdate=true;mesh.geometry.computeVertexNormals();mesh.geometry.computeBoundingSphere();changed+=binding.vertexCount;
  }
  return changed;
 }


 function solveIK(rootBoneId,midBoneId,target,pole=[0,0,1]){
  const rig=getRig(),api=getRiggingModule?.();
  if(!rig||!api)throw new Error('Create a rig before solving IK');
  const upper=rig.bones.get(rootBoneId),lower=rig.bones.get(midBoneId);
  if(!upper||!lower||lower.parentId!==upper.id)throw new Error('Choose two directly connected parent/child bones');
  const a=transformedBone(upper,rig),b=transformedBone(lower,rig);
  const solved=api.solveTwoBoneIK(arr(a.head),arr(a.tail),arr(b.tail),target,pole);
  const apply=(bone,head,tail)=>{
   let controller=[...rig.controllers.values()].find(item=>item.boneId===bone.id);
   if(!controller)controller=api.addController(rig.id,{boneId:bone.id,shape:'circle'});
   bone.restHead=bone.restHead||bone.head.slice();bone.restTail=bone.restTail||bone.tail.slice();
   const restHead=vec(THREE,bone.restHead),restDir=vec(THREE,bone.restTail).sub(restHead);
   const posedHead=vec(THREE,head),posedDir=vec(THREE,tail).sub(posedHead);
   const q=new THREE.Quaternion().setFromUnitVectors(restDir.normalize(),posedDir.normalize());
   const euler=new THREE.Euler().setFromQuaternion(q,'XYZ');
   controller.offset=arr(posedHead.sub(restHead));
   controller.rotation=[euler.x,euler.y,euler.z];
   controller.baseOffset=controller.offset.slice();
   controller.baseRotation=controller.rotation.slice();
   controller.baseSize=controller.size;
  };
  apply(upper,arr(a.head),solved.joint);
  apply(lower,solved.joint,solved.end);
  sync();updateSkinning();
  return solved;
 }

 function attachPivot(){
  if(gizmo.object===pivot)gizmo.detach();
  if(!selected||!selectedKind)return;
  const rig=getRig();if(!rig)return;
  if(!pivot){pivot=new THREE.Object3D();pivot.name='Anora Rig TRS Pivot';pivot.userData.helper=true;group.add(pivot);}
  if(selectedKind==='bone'){
   const b=rig.bones.get(selected);if(!b)return;
   const {head}=transformedBone(b,rig);pivot.position.copy(head);pivot.rotation.set(0,0,0);pivot.scale.set(1,1,1);
  }else{
   const c=rig.controllers.get(selected),b=c&&rig.bones.get(c.boneId);if(!c||!b)return;
   pivot.position.copy(vec(THREE,b.restHead||b.head)).add(vec(THREE,c.offset||[0,0,0]));
   pivot.rotation.set(...(c.rotation||[0,0,0]));pivot.scale.setScalar(Number(c.size)||1);
  }
  gizmo.attach(pivot);
 }
 function sync(){if(!group)return;draw();attachPivot();}
 function pick(x,y){
  if(!group||!group.visible)return null;
  const r=canvas.getBoundingClientRect();
  pointer.set((x-r.left)/r.width*2-1,-((y-r.top)/r.height)*2+1);
  ray.setFromCamera(pointer,camera);
  const hits=ray.intersectObject(group,true).filter(h=>h.object.userData.boneId||h.object.userData.controllerId);
  if(!hits.length)return null;
  const hit=hits[0];
  return hit.object.userData.controllerId?{type:'controller',controllerId:hit.object.userData.controllerId,distance:hit.distance}:{type:'bone',boneId:hit.object.userData.boneId,distance:hit.distance};
 }
 function selectBone(id){if(!getRig()?.bones.has(id))return false;selected=id;selectedKind='bone';sync();return true;}
 function selectController(id){if(!getRig()?.controllers.has(id))return false;selected=id;selectedKind='controller';sync();return true;}
 gizmo.addEventListener('dragging-changed',e=>{
  if(e.value&&pivot&&gizmo.object===pivot&&selected){
   const rig=getRig(),item=selectedKind==='bone'?rig?.bones.get(selected):rig?.controllers.get(selected);
   if(item)drag={kind:selectedKind,id:selected,head:item.head?.slice(),tail:item.tail?.slice(),offset:item.offset?.slice(),rotation:item.rotation?.slice(),size:item.size,position:pivot.position.clone(),quaternion:pivot.quaternion.clone(),scale:pivot.scale.clone()};
  }else if(!e.value&&drag){
   const d=drag,rig=getRig(),item=d.kind==='bone'?rig?.bones.get(d.id):rig?.controllers.get(d.id);
   if(item){
    const before=d.kind==='bone'?{head:d.head.slice(),tail:d.tail.slice()}:{offset:d.offset.slice(),rotation:d.rotation.slice(),size:d.size};
    const after=d.kind==='bone'?{head:item.head.slice(),tail:item.tail.slice()}:{offset:item.offset.slice(),rotation:item.rotation.slice(),size:item.size};
    onCommit?.({kind:d.kind,id:d.id,before,after});
   }
   drag=null;sync();
  }
 });
 gizmo.addEventListener('objectChange',()=>{
  if(!drag||!pivot||gizmo.object!==pivot)return;
  const rig=getRig();if(!rig)return;
  if(drag.kind==='bone'){
   const b=rig.bones.get(drag.id);if(!b)return;
   const n=transformBoneEndpoints(THREE,drag.head,drag.tail,gizmo.getMode?gizmo.getMode():gizmo.mode,drag,{position:pivot.position.clone(),quaternion:pivot.quaternion.clone(),scale:pivot.scale.clone()});
   b.head=n.head;b.tail=n.tail;if(b.restHead){b.restHead=n.head.slice();b.restTail=n.tail.slice();}onChange?.({type:'bone',item:b});
  }else{
   const c=rig.controllers.get(drag.id);if(!c)return;
   const b=rig.bones.get(c.boneId);if(!b)return;
   b.restHead=b.restHead||b.head.slice();b.restTail=b.restTail||b.tail.slice();
   const base=vec(THREE,b.restHead);
   c.offset=arr(pivot.position.clone().sub(base));
   c.rotation=[pivot.rotation.x,pivot.rotation.y,pivot.rotation.z];
   c.size=Math.max(.02,pivot.scale.x);
   c.baseOffset=c.offset.slice();c.baseRotation=c.rotation.slice();c.baseSize=c.size;
   const dir=vec(THREE,b.restTail).sub(base);
   rotateEuler(THREE,dir,c.rotation);
   b.head=arr(base.clone().add(vec(THREE,c.offset)));
   b.tail=arr(vec(THREE,b.head).add(dir));
   onChange?.({type:'controller',item:c,bone:b});
  }
  draw();updateSkinning();
 });
 return Object.freeze({
  setOwner,sync,pick,selectBone,selectController,bindMeshes,restoreBindings,updateSkinning,solveIK,
  getSelectedBone:()=>selectedKind==='bone'?getRig()?.bones.get(selected)||null:null,
  getSelectedController:()=>selectedKind==='controller'?getRig()?.controllers.get(selected)||null:null,
  getSelectedType:()=>selectedKind,
  setVisible(v){if(group)group.visible=!!v;},
  getOwner:()=>owner,
 });
}
