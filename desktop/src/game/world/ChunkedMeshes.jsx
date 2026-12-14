// Draw pre-merged scenery patches (one Kit per 600 m cell, see kit.js): ONE
// draw call per visible cell, frustum-culled by Three.js and hidden beyond
// `maxDistance` (fog hides them anyway). Supports both static `kits` maps
// and streamed geometry registries (`createMeshCells()` + `stream` prop).
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';

/** Imperative geometry registry for streamed cell meshes (zero React re-renders). */
export function createMeshCells() {
  const meshes = new Map();
  const api = {
    version: 0,
    meshes,
    setCell(cellIndex, geometry) {
      const prev = meshes.get(cellIndex);
      if (prev && prev !== geometry) prev.dispose();
      if (geometry) meshes.set(cellIndex, geometry);
      else meshes.delete(cellIndex);
      api.version++;
    },
    deleteCell(cellIndex) {
      const prev = meshes.get(cellIndex);
      if (!prev) return;
      prev.dispose();
      meshes.delete(cellIndex);
      api.version++;
    },
    clear() {
      if (meshes.size === 0) return;
      for (const geo of meshes.values()) geo?.dispose();
      meshes.clear();
      api.version++;
    },
  };
  return api;
}

export default function ChunkedMeshes({ kits = null, stream = null, material, maxDistance = 1500, castShadow = false, receiveShadow = false }) {
  if (stream) {
    return (
      <StreamedChunkedMeshes
        stream={stream}
        material={material}
        maxDistance={maxDistance}
        castShadow={castShadow}
        receiveShadow={receiveShadow}
      />
    );
  }
  return (
    <StaticChunkedMeshes
      kits={kits}
      material={material}
      maxDistance={maxDistance}
      castShadow={castShadow}
      receiveShadow={receiveShadow}
    />
  );
}

function StreamedChunkedMeshes({ stream, material, maxDistance, castShadow, receiveShadow }) {
  const group = useMemo(() => new THREE.Group(), []);
  const stRef = useRef({ version: -1, byCell: new Map(), frame: 0, lastCheck: new THREE.Vector3(1e9, 0, 0) });

  const maxDist = useRef(maxDistance);
  maxDist.current = maxDistance;
  const propsRef = useRef({ material, castShadow, receiveShadow });
  propsRef.current = { material, castShadow, receiveShadow };

  useEffect(() => {
    const st = stRef.current;
    for (const m of st.byCell.values()) {
      m.material = material;
      m.castShadow = !!castShadow;
      m.receiveShadow = !!receiveShadow;
    }
  }, [material, castShadow, receiveShadow]);

  useEffect(
    () => () => {
      const st = stRef.current;
      for (const m of st.byCell.values()) group.remove(m);
      st.byCell.clear();
      st.version = -1;
    },
    [group, stream],
  );

  useFrame(({ camera }) => {
    const st = stRef.current;
    let dirty = false;
    if (st.version !== stream.version) {
      st.version = stream.version;
      dirty = true;
      const { material: mat, castShadow: cs, receiveShadow: rs } = propsRef.current;
      // Remove evicted cells.
      for (const [cellIndex, mesh] of st.byCell) {
        const nextGeo = stream.meshes.get(cellIndex);
        if (!nextGeo) {
          group.remove(mesh);
          st.byCell.delete(cellIndex);
        } else if (mesh.geometry !== nextGeo) {
          mesh.geometry = nextGeo;
        }
      }
      // Add newly resident cells.
      for (const [cellIndex, geo] of stream.meshes) {
        if (!st.byCell.has(cellIndex)) {
          const mesh = new THREE.Mesh(geo, mat);
          mesh.matrixAutoUpdate = false;
          mesh.castShadow = !!cs;
          mesh.receiveShadow = !!rs;
          group.add(mesh);
          st.byCell.set(cellIndex, mesh);
        }
      }
    }

    const jumped = st.lastCheck.distanceToSquared(camera.position) > 150 * 150;
    if (!dirty && st.frame++ % 10 !== 0 && !jumped) return;
    st.lastCheck.copy(camera.position);
    const max = maxDist.current;
    for (const m of group.children) {
      const sphere = m.geometry.boundingSphere;
      m.visible = !sphere || sphere.center.distanceTo(camera.position) - sphere.radius < max;
    }
  });

  return <primitive object={group} />;
}

function StaticChunkedMeshes({ kits, material, maxDistance, castShadow, receiveShadow }) {
  const group = useMemo(() => {
    const g = new THREE.Group();
    if (!kits) return g;
    for (const kit of kits.values()) {
      // the kit's own finished geometry: built once (a second run of this memo
      // in StrictMode gets the same one), it is the only CPU copy of the patch
      const geo = kit.build();
      if (!geo) continue;
      const mesh = new THREE.Mesh(geo, material);
      mesh.matrixAutoUpdate = false; // static
      mesh.castShadow = !!castShadow;
      mesh.receiveShadow = !!receiveShadow;
      g.add(mesh);
    }
    return g;
  }, [kits, material, castShadow, receiveShadow]);

  useEffect(
    () => () => {
      // frees the GPU buffers; the arrays stay (a remount re-uploads from them)
      for (const m of group.children) m.geometry.dispose();
    },
    [group],
  );

  const maxDist = useRef(maxDistance);
  maxDist.current = maxDistance;
  const frame = useRef(0);
  const lastCheck = useRef(new THREE.Vector3(1e9, 0, 0));
  useFrame(({ camera }) => {
    const jumped = lastCheck.current.distanceToSquared(camera.position) > 150 * 150;
    if (frame.current++ % 10 !== 0 && !jumped) return;
    lastCheck.current.copy(camera.position);
    for (const m of group.children) {
      const sphere = m.geometry.boundingSphere;
      m.visible = sphere.center.distanceTo(camera.position) - sphere.radius < maxDist.current;
    }
  });

  return <primitive object={group} />;
}
