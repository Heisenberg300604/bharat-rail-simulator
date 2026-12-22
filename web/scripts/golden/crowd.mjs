#!/usr/bin/env node
// crowd.mjs — golden data for the mobile port of the crowds (mobile World/CrowdPlan.cs): who stands, sits and walks
// on every platform of some network routes, the village children beside the line, and their hair and clothing.
// Usage: cd web && node scripts/golden/crowd.mjs   → ../shared/golden-tests/crowd.json
//
// Crowds.jsx cannot be imported in Node (JSX, React), so the placement functions are cut out of its SOURCE (from
// `const zOf` to the near crowd, and tracksidePeople) and run with the web's real modules: nothing is re-typed.
import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', '..', '..', 'shared', 'golden-tests');
mkdirSync(outDir, { recursive: true });
const ctxStub = new Proxy({ measureText: () => ({ width: 0 }) }, { get: (t, k) => (k in t ? t[k] : () => {}), set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctxStub }) };

const active = await import('../../src/game/routes/activeRoute.js');
const cfg = await import('../../src/game/config/gameConfig.js');
const layout = await import('../../src/game/world/trackLayout.js');
const ground = await import('../../src/game/world/terrain.js');
const { seededRandom } = await import('../../src/game/world/geometry.js');
const people = await import('../../src/game/world/models/people.js');
const { amenitiesFor } = await import('../../src/game/routes/stationRules.js');
const { platformSpan } = await import('../../src/game/routes/stationLayouts.js');
const { buildRealStation, PLATFORM_TOP } = await import('../../src/game/world/stationBuild.js');
const { buildSignAtlas } = await import('../../src/game/world/stationSigns.js');

const src = readFileSync(join(here, '..', '..', 'src', 'game', 'components', 'People', 'Crowds.jsx'), 'utf8');
const cut = (from, to) => {
  const a = src.indexOf(from), b = src.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error(`Crowds.jsx: "${from}" … "${to}" not found`);
  return src.slice(a, b);
};
const code = `${cut('const zOf =', '// --- near crowd')}\nconst KID_SPOTS = [];\n${cut('function tracksidePeople', 'const TRACKSIDE_CELL')}\nreturn { stationPeopleV2, tracksidePeople, KID_SPOTS };`;

const ROUTES = ['net-ndls-agc', 'net-csmt-pune', 'net-adra-gmo', 'net-mas-gdr', 'net-bza-vskp'];
const DENSITIES = [0.45, 1];
const hexInt = (h) => parseInt(h.slice(1), 16);
const row = (p, script) => {
  const st = people.styleFor(p.person, p.phase, script);
  return {
    x: p.x, y: p.y, z: p.z, yaw: p.yaw, anim: p.anim, phase: p.phase, speed: p.speed ?? 0, range: p.range ?? 0, light: p.light ?? 0,
    top: hexInt(p.person.top), bottom: hexInt(p.person.bottom), skin: hexInt(p.person.skin), scale: p.person.scale,
    sari: p.person.sari, headLoad: p.person.headLoad, bag: p.person.bag, hair: st.hair, beard: st.beard, garment: st.garment,
  };
};
const out = { platformTop: PLATFORM_TOP, stations: [], trackside: [] };
for (const id of ROUTES) {
  active.setActiveRoute(id);
  const S = active.STATIONS;
  const deps = {
    ...people, seededRandom, amenitiesFor, platformSpan, PLATFORM_TOP, mainLine: layout.mainLine, terrain: ground.terrain,
    STATIONS: S, DOWN_LINE_OFFSET: cfg.DOWN_LINE_OFFSET, DOUBLE_LINE: active.DOUBLE_LINE, LEVEL_CROSSINGS: active.LEVEL_CROSSINGS, TUNNELS: active.TUNNELS, BRIDGES: active.BRIDGES,
  };
  const { stationPeopleV2, tracksidePeople, KID_SPOTS } = new Function(...Object.keys(deps), code)(...Object.values(deps));
  S.forEach((st, i) => {
    const floor = buildRealStation(st, buildSignAtlas(st), { modelBuilding: false }).floor;
    for (const density of DENSITIES) {
      const list = stationPeopleV2(st, density, 100 + i, floor, true);
      out.stations.push({ route: id, station: st.id, index: i, density, people: list.map((p) => row(p, st.regionalScript)) });
    }
  });
  for (const density of DENSITIES) {
    const list = tracksidePeople(density);
    out.trackside.push({ route: id, density, kidSpots: [...KID_SPOTS], people: list.map((p) => row(p, S[0]?.regionalScript)) });
  }
}
writeFileSync(join(outDir, 'crowd.json'), JSON.stringify(out));
console.log(`crowd.json: ${out.stations.length} station crowds (${out.stations.map((s) => s.people.length).join(' ')}), ${out.trackside.map((t) => t.people.length).join(' ')} beside the line`);
