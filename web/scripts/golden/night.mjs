#!/usr/bin/env node
// night.mjs — golden data for the realistic night (docs/NIGHT_PLAN.md): mobile World/EnvironmentModel.cs (nightFx, city glow),
// World/StationLamps.cs (lamp light per corner), World/StationMeshBuilder.cs (long boxes cut along the track) and
// World/NightLight.cs (light pool level).
//
// Usage: cd web && node scripts/golden/night.mjs
//
// Imports the REAL web modules (world/environment.js, stationLight.js, placement.js, glow.js, modelBuilder.js, stationBuild.js)
// and writes ../shared/golden-tests/night.json. Every expected value is COMPUTED here, never typed.
// Copy it to mobile/Assets/Tests/EditMode/TestData/ (Tests/EditMode/NightTests.cs reads it there).
// JsonUtility rules: no nulls, no dictionaries, no nested arrays (tables are flat parallel arrays).
import { writeFileSync, mkdirSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const sharedOut = join(__dirname, '..', '..', '..', 'shared', 'golden-tests');
mkdirSync(sharedOut, { recursive: true });

// 2D canvas stub, as in stations.mjs (nothing recorded here depends on pixels)
const ctxStub = new Proxy({ measureText: () => ({ width: 0 }) }, { get: (t, k) => (k in t ? t[k] : () => {}), set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctxStub }) };

const ENV = await import('../../src/game/world/environment.js');
const { lampLightAt, addLampLight } = await import('../../src/game/world/stationLight.js');
const { cityGlowAt } = await import('../../src/game/world/placement.js');
const { createPoolMaterial, createGlowMaterial } = await import('../../src/game/world/glow.js');
const { ModelBuilder } = await import('../../src/game/world/modelBuilder.js');
const { buildRealStation } = await import('../../src/game/world/stationBuild.js');
const { buildSignAtlas } = await import('../../src/game/world/stationSigns.js');
const { getRouteDef } = await import('../../src/game/routes/index.js');
const { buildRoute } = await import('../../src/game/routes/buildRoute.js');

const r6 = (x) => Math.round(x * 1e6) / 1e6;

// ---------------------------------------------------------------- strength of the night, glows and pools per time and weather
const pool = createPoolMaterial({ strength: 0.75, fxStrength: 0.4 });
const signal = createGlowMaterial({ day: 0.45, night: 1.5, minPx: 9, facing: true });
const environment = [];
const LIVE = [{ fog: 0, rain: 0, cloud: 0 }, { fog: 1, rain: 1, cloud: 1 }, { fog: 0.4, rain: 0, cloud: 0.6 }, { fog: 0, rain: 0.7, cloud: 0.9 }];
for (const time of Object.keys(ENV.TIME_OF_DAY)) {
  for (const weather of Object.keys(ENV.WEATHER)) {
    for (const live of weather === 'changing' ? LIVE : LIVE.slice(0, 1)) {
      const env = ENV.computeEnvironment(time, weather, 1500, live);
      ENV.snapEnvironment(env);
      ENV.notifyEnvironment();
      environment.push({
        time, weather, fog: live.fog, rain: live.rain, cloud: live.cloud, nightFx: env.nightFx,
        pool: pool.uniforms.uIntensity.value, wet: pool.uniforms.uWet.value, signal: signal.uniforms.uIntensity.value, minPx: signal.uniforms.uMinPx.value,
      });
    }
  }
}

// ---------------------------------------------------------------- the two lamps of night.test.js, sampled all round
const light = { roofs: [{ x0: -50, x1: 50, z0: -10, z1: -2, y: 5.4 }], posts: [{ x: 100, y: 5.8, z: -6 }, { x: 60, y: 4, z: -9.5, small: true }] };
const grid = { x: [], y: [], z: [], nx: [], ny: [], nz: [], v: [] };
const NORMALS = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0.6, 0.8, 0]];
for (const x of [-70, -58, -50.1, 0, 49, 54, 61, 92, 100, 108, 125])
  for (const y of [0, 0.84, 3, 5.4, 5.58, 7])
    for (const z of [-40, -17, -13, -10.2, -6, -1.9, 2, 9])
      for (const n of NORMALS) {
        [x, y, z].forEach((v, i) => grid['xyz'[i]].push(v));
        grid.nx.push(n[0]); grid.ny.push(n[1]); grid.nz.push(n[2]);
        grid.v.push(r6(lampLightAt(light, x, y, z, ...n)));
      }

// ---------------------------------------------------------------- a long box cut along x, with lamp light per corner
const box = (segX) => new ModelBuilder().box([-60, 60], [0, 1], [-10, -2], '#ffffff', { uvScale: 6, segX }).build().body;
const cut = addLampLight(box(12), light);
const plain = box(1);
const boxOut = {
  position: Array.from(cut.attributes.position.array, r6), normal: Array.from(cut.attributes.normal.array, r6),
  uv: Array.from(cut.attributes.uv.array, r6), lamp: Array.from(cut.attributes.aLamp.array), plainVertices: plain.attributes.position.count,
};

// ---------------------------------------------------------------- real stations: roofs, lamp posts and the light on their geometry
const ROUTES = ['net-ndls-agc', 'net-csmt-pune', 'net-mas-gdr', 'net-igp-kyn'];
const stations = [];
const city = [];
for (const id of ROUTES) {
  const route = buildRoute(getRouteDef(id));
  const L = route.length ?? route.ROUTE_LENGTH ?? Math.max(...route.stations.map((s) => s.platformEnd));
  const s = [];
  const glow = [];
  for (let d = 0; d <= L; d += L / 60) {
    s.push(r6(d));
    glow.push(r6(cityGlowAt(d, route.stations)));
  }
  city.push({ route: id, s, glow });
  for (const st of route.stations.slice(0, 5)) {
    const { geos, lights } = buildRealStation(st, buildSignAtlas(st), { modelBuilding: false });
    const groups = [];
    for (const key of ['body', 'platform', 'facade', 'roof']) {
      if (!geos[key]) continue;
      const a = addLampLight(geos[key], lights).attributes.aLamp.array;
      groups.push({ key, count: a.length, sum: a.reduce((n, v) => n + v, 0), lit: a.reduce((n, v) => n + (v > 0 ? 1 : 0), 0), max: a.reduce((n, v) => Math.max(n, v), 0) });
    }
    stations.push({
      route: id, id: st.id, code: st.code, posts: lights.posts.length,
      roofX0: lights.roofs.map((r) => r6(r.x0)), roofX1: lights.roofs.map((r) => r6(r.x1)),
      roofZ0: lights.roofs.map((r) => r6(r.z0)), roofZ1: lights.roofs.map((r) => r6(r.z1)), roofY: lights.roofs.map((r) => r6(r.y)),
      groups,
    });
  }
}

const out = { _generated: 'web/scripts/golden/night.mjs — computed by the web modules; do not edit', environment, light: grid, box: boxOut, city, stations };
const json = JSON.stringify(out);
writeFileSync(join(sharedOut, 'night.json'), json);
console.log(`night.json: ${environment.length} environments, ${grid.v.length} light samples, ${stations.length} stations, ${(json.length / 1e6).toFixed(2)} MB`);
