/** Live armature overlays, bone picking and bone-only TRS. */
const vec=(T,a)=>new T.Vector3(a[0],a[1],a[2]), arr=v=>[v.x,v.y,v.z];
export function transformBoneEndpoints(T,head,tail,mode,before,after){
 const h=vec(T,head),t=vec(T,tail);
 if(mode==='translate'){const d=after.position.clone().sub(before.position);h.add(d);t.add(d);}
 else if(mode==='rotate'){const q=after.quaternion.clone().multiply(before.quaternion.clone().invert());t.sub(h).applyQuaternion(q).add(h);}
 else if(mode==='scale'){t.sub(h).multiply(after.scale.clone().divide(before.scale)).add(h);}
 return {head:arr(h),tail:arr(t)};
}
export function createRigViewportAdapter({THREE,camera,canvas,gizmo,getRig,onChange}){
 const ray=new THREE.Raycaster(),pointer=new THREE.Vector2();let owner=null,group=null,pivot=null,selected=null,drag=null;
 const mat=c=>new THREE.MeshBasicMaterial({color:c,depthTest:false,depthWrite:false});
 const normal=mat(0xd5d9e2),control=mat(0x65c9ff),active=mat(0xffa329);
 function clear(){if(group){group.traverse(n=>n.geometry?.dispose());group.removeFromParent();}group=null;pivot=null;}
 function setOwner(o){if(owner===o){sync();return;}if(gizmo.object===pivot)gizmo.detach();clear();owner=o||null;selected=null;if(owner){group=new THREE.Group();group.name='Anora Rigging Overlay';group.userData.helper=true;owner.root.add(group);}sync();}
 function draw(){
  if(!group)return;for(const n of [...group.children])if(n!==pivot){n.traverse(x=>x.geometry?.dispose());group.remove(n);}
  const rig=getRig();if(!rig)return;
  for(const b of rig.bones.values()){
   const h=vec(THREE,b.head),t=vec(THREE,b.tail),d=t.clone().sub(h),len=Math.max(d.length(),.001),r=Math.max(.018,Math.min(.06,len*.07)),m=b.id===selected?active:(b.role==='control'?control:normal);
   const g=new THREE.Group();g.userData.boneId=b.id;g.userData.helper=true;
   const body=new THREE.Mesh(new THREE.CylinderGeometry(r*.55,r,len*.82,6),m);body.position.copy(h).add(t).multiplyScalar(.5);body.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize());body.userData.boneId=b.id;body.userData.helper=true;body.renderOrder=10000;g.add(body);
   const sphere=new THREE.SphereGeometry(r*1.25,8,6);for(const p of [h,t]){const j=new THREE.Mesh(sphere,m);j.position.copy(p);j.userData.boneId=b.id;j.userData.helper=true;j.renderOrder=10001;g.add(j);}group.add(g);
  }
  if(pivot&&selected){const b=rig.bones.get(selected);if(b)pivot.position.copy(vec(THREE,b.head));}
 }
 function sync(){if(!group)return;const rig=getRig();if(pivot&&gizmo.object===pivot)gizmo.detach();draw();if(selected&&rig?.bones.has(selected)){if(!pivot){pivot=new THREE.Object3D();pivot.name='Anora Bone TRS Pivot';pivot.userData.helper=true;group.add(pivot);}const b=rig.bones.get(selected);pivot.position.copy(vec(THREE,b.head));pivot.quaternion.identity();pivot.scale.set(1,1,1);gizmo.attach(pivot);}}
 function pick(x,y){if(!group||!group.visible)return null;const r=canvas.getBoundingClientRect();pointer.set((x-r.left)/r.width*2-1,-((y-r.top)/r.height)*2+1);ray.setFromCamera(pointer,camera);const hits=ray.intersectObject(group,true).filter(h=>h.object.userData.boneId);return hits.length?{boneId:hits[0].object.userData.boneId,distance:hits[0].distance}:null;}
 function selectBone(id){if(!getRig()?.bones.has(id))return false;selected=id;sync();return true;}
 gizmo.addEventListener('dragging-changed',e=>{if(e.value&&pivot&&gizmo.object===pivot&&selected){const b=getRig()?.bones.get(selected);if(b)drag={head:b.head.slice(),tail:b.tail.slice(),position:pivot.position.clone(),quaternion:pivot.quaternion.clone(),scale:pivot.scale.clone()};}else if(!e.value&&drag){drag=null;sync();}});
 gizmo.addEventListener('objectChange',()=>{if(!drag||!pivot||!selected||gizmo.object!==pivot)return;const b=getRig()?.bones.get(selected);if(!b)return;const n=transformBoneEndpoints(THREE,drag.head,drag.tail,gizmo.getMode?gizmo.getMode():gizmo.mode,drag,{position:pivot.position.clone(),quaternion:pivot.quaternion.clone(),scale:pivot.scale.clone()});b.head=n.head;b.tail=n.tail;draw();pivot.position.copy(vec(THREE,b.head));pivot.quaternion.identity();pivot.scale.set(1,1,1);onChange?.(b);});
 return Object.freeze({setOwner,sync,pick,selectBone,getSelectedBone:()=>getRig()?.bones.get(selected)||null,setVisible(v){if(group)group.visible=!!v;},getOwner:()=>owner});
}
