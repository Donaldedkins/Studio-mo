// Detects that two moments of the scene look identical, so a motion-blur sample of a still moment is drawn once and
// counted several times instead of being rendered again.

/** A string that changes whenever anything that affects the picture changes. `extra` carries anything else (camera). */
export function sceneSignature(scene, extra = '') {
  const parts = [extra];
  scene.traverse(node => {
    if (!node.visible && !node.isLight) { parts.push('h'); return; }
    parts.push(node.matrixWorld.elements.join(','));
    if (node.morphTargetInfluences) parts.push(node.morphTargetInfluences.join(','));
    if (node.isLight) parts.push(node.intensity, node.color.getHex(), node.visible ? 1 : 0);
    const m = node.material;
    if (m) for (const mat of Array.isArray(m) ? m : [m]) {
      parts.push(mat.opacity, mat.roughness, mat.metalness, mat.emissiveIntensity, mat.color?.getHex?.());
      const t = mat.map; if (t) parts.push(t.offset?.x, t.offset?.y);
    }
  });
  return parts.join('|');
}

/** Groups consecutive samples with the same signature: [{ index, weight }], where index is the first sample of each run. */
export function groupRuns(signatures) {
  const runs = [];
  signatures.forEach((s, i) => { const last = runs[runs.length - 1]; if (last && last.sig === s) last.weight++; else runs.push({ index: i, weight: 1, sig: s }); });
  return runs.map(({ index, weight }) => ({ index, weight }));
}
