// Track machines parked in station loops (A5, docs/WORLD_AND_FLEET_PLAN.md §6), Rich scenery only:
// a yellow tamping machine on the first free loop of the route and an OHE tower car on the second.
// "Free" = a T3/T4 loop with no parked train on it; the machine stands on its straight stretch just
// beyond the platform end (or before the platform start). Both models are original Blender models
// (public/assets/models/lineside/). Which machines and where they park are game assumptions.
// Cost: one draw call per machine in view; each loads only once the player is near (CDN budget).
import { useEffect, useMemo, useState } from 'react';
import { STATIONS, PARKED_TRAINS, TRACK, MODEL_LOAD_RADIUS_M } from '../../config/gameConfig.js';
import { lines } from '../../world/trackLayout.js';
import { game, useQuality, useGameValue } from '../../state/gameStore.js';
import { loadMergedModel } from '../../world/models/loadGlbModel.js';
import { trackLoad } from '../../state/loadSettle.js';
import { assetUrl } from '../../assetUrl.js';
import { useStickyKeys } from '../../state/useStickyKeys.js';
import { modelLoadRadius } from '../../state/modelNeeds.js';

const MACHINES = [
  { key: 'tamper', url: () => assetUrl('models/lineside/tamping-machine.glb'), length: 24.8 },
  { key: 'tower', url: () => assetUrl('models/lineside/tower-car.glb'), length: 18.9 },
];

/** Where each machine parks: { key, s, x, y, z, yaw } (at most one of each per route). */
export function planMachines() {
  const taken = new Set(PARKED_TRAINS.map((p) => p.line));
  const spots = [];
  for (const st of STATIONS) {
    for (const t of st.layout?.tracks ?? []) {
      if (!/^T[34]$/.test(t.id)) continue;
      const id = `${st.id}-${t.id}`;
      if (taken.has(id)) continue;
      const line = lines.find((l) => l.id === id);
      if (line) spots.push({ st, t, line });
    }
  }
  const out = [];
  for (const m of MACHINES) {
    for (let i = 0; i < spots.length; i++) {
      const { st, t, line } = spots[i];
      const half = m.length / 2 + 2;
      const parallel = (s) => s - half > line.from && s + half < line.to && [-half, 0, half].every((d) => Math.abs(line.offsetAt(s + d) - t.offset) < 0.02);
      const s = [st.platformEnd + 15 + half, st.platformStart - 15 - half].find(parallel);
      if (s === undefined) continue;
      const p = {};
      line.sample(s, p);
      out.push({ key: m.key, url: m.url, s, x: p.x, y: p.y + TRACK.railTop, z: p.z, yaw: -p.heading });
      spots.splice(i, 1);
      break;
    }
  }
  return out;
}

function Machine({ spot }) {
  const [model, setModel] = useState(null);
  useEffect(() => {
    let alive = true;
    trackLoad(
      loadMergedModel(spot.url(), { forwardAxis: 'x' })
        .then((m) => alive && setModel(m))
        .catch(() => {}),
    );
    return () => {
      alive = false;
    };
  }, [spot]);
  if (!model) return null;
  return (
    <group position={[spot.x, spot.y, spot.z]} rotation={[0, spot.yaw, 0]}>
      {model.parts.map((part) => (
        <mesh key={part.name} geometry={part.geometry} material={part.material} castShadow receiveShadow />
      ))}
    </group>
  );
}

export default function TrackMachines() {
  const quality = useQuality();
  const rich = useGameValue((s) => s.settings.scenery) !== 'classic' && !quality.forceClassic;
  const spots = useMemo(() => (rich ? planMachines() : []), [rich]);
  // a machine's model is fetched once the player comes within the model load radius of it
  const near = useStickyKeys(
    () => spots.filter((sp) => Math.abs(game.train.routeDistance - sp.s) <= modelLoadRadius(game.screen, MODEL_LOAD_RADIUS_M)).map((sp) => sp.key),
    [spots],
  );
  const wanted = near.split(',');
  return spots.filter((sp) => wanted.includes(sp.key)).map((sp) => <Machine key={sp.key} spot={sp} />);
}
