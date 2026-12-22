// The realistic sleeper saloon for the coach view (docs/CAMERAS_INTERIORS_PLAN.md, round 2, steps R1 and R2).
// The model (incoming-models/icf-interior/) holds one bay ("Bay") and one partition ("Part"), each also in a light version for the bays
// you are not sitting in ("BayLite", "PartLite"), both ends ("EndA" front, "EndB" rear, "EndDoor*" the inner faces of the shut coach doors), the berth numbers of all nine bays ("Labels") and
// two sets of fan blades ("Fan0", "Fan1", which know their own axle). Everything is in the coach's own frame, with a baked light picture on its second UV set: top half = daylight coming in through the windows, bottom half = the ceiling lamp.
// The scene's sky light is multiplied by the first, the lamps add the second, and the sun shines in only through the windows.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fetchGltf, toFloat32, ensureIndexed } from './loadGlbModel.js';

/** Half the length of a bay (m): the owner's ICF model, 1.904 m × 0.98834. */
export const BAY_HALF = 0.941;

/** Shared by every bay material: lamp 0..1, day = how strongly the eye adapts to the dim inside, door = 1 when the front-left door is open. */
export const bayUniforms = { uBayLamp: { value: 0 }, uBayDay: { value: 24 }, uBayNight: { value: 1.6 }, uBayDoor: { value: 0 }, uBayFan: { value: 0 }, uBayTurn: { value: 0 } };

/** Hinge line of the door that opens (front-left): x and z in the coach's frame. */
export const LEAF_HINGE = [8.593, -1.532];

/** Fan speed (turns a second). A real one is several times faster, but that only flickers at 60 pictures a second. */
const FAN_TURNS = 2.7;
/** Per frame while you are in the coach. */
export function spinFans(seconds) {
  bayUniforms.uBayFan.value = (seconds * FAN_TURNS * Math.PI * 2) % (Math.PI * 2);
}

const SUN_GLSL = /* glsl */ `
varying vec3 vBay;
varying vec3 vBayX; varying vec3 vBayY; varying vec3 vBayZ;
uniform float uBayLamp; uniform float uBayDay; uniform float uBayNight; uniform float uBayDoor;
// 1 where the sun reaches this point through one of its own bay's two windows on that side (bars and shutters cast shadows)
float bayOpen( const in vec3 dirView ) {
  vec3 d = vec3( dot( vBayX, dirView ), dot( vBayY, dirView ), dot( vBayZ, dirView ) );
  if ( abs( vBay.z ) > 1.585 ) return step( 0.0, d.z * vBay.z ); // handrails and the door's outside: in the open
  if ( abs( d.z ) < 0.02 || d.y < 0.0 ) return 0.0;
  float s = sign( d.z );
  float t = ( 1.585 * s - vBay.z ) / d.z;
  if ( t < 0.0 ) return 0.0;
  vec3 h = vBay + d * t;
  if ( abs( vBay.x ) > ${(9 * BAY_HALF).toFixed(3)} ) { // the doorway: sun through the door windows and the open front-left door
    float pane = step( abs( abs( h.x ) - 8.964 ), 0.2 ) * step( 2.33, h.y ) * step( h.y, 2.86 ); // the window in a shut door
    return max( pane, uBayDoor * step( s, 0.0 ) * step( 8.589, h.x ) * step( h.x, 9.340 ) * step( h.y, 3.238 ) );
  }
  float bay = floor( ( vBay.x + ${BAY_HALF} ) / ${2 * BAY_HALF} );
  float x = h.x - bay * ${2 * BAY_HALF};
  float drop = ( s > 0.0 && x > 0.0 ) ? 0.235 : 0.055;
  float e = 0.004 + 0.006 * t;
  float m = 1.0 - smoothstep( 0.352 - e, 0.352 + e, abs( abs( x ) - 0.470 ) );
  m *= smoothstep( 2.118 - e, 2.118 + e, h.y ) * ( 1.0 - smoothstep( 2.723 - drop - e, 2.723 - drop + e, h.y ) );
  float b = abs( mod( h.y - 2.174, 0.122 ) - 0.061 );
  m *= mix( 1.0, smoothstep( 0.007 - e, 0.007 + e, b ), 0.007 / ( 0.007 + 0.5 * e ) );
  if ( vBay.y < 1.67 ) { // under the berths
    vec3 q = vBay + d * ( ( 1.70 - vBay.y ) / max( d.y, 0.02 ) );
    float qx = abs( q.x - bay * ${2 * BAY_HALF} );
    if ( ( q.z > -0.29 && qx > 0.333 ) || q.z < -0.99 ) return 0.0;
  }
  return m;
}`;

function bayMaterial(src, light, kind = '') {
  const fan = kind === 'fan';
  const m = src.clone();
  m.aoMap = light;
  m.aoMapIntensity = 1;
  m.envMapIntensity = 0.9;
  if (m.alphaTest > 0) m.side = THREE.DoubleSide;
  m.userData.bay = bayUniforms; // live tuning from the console: sceneRefs.soloCoach → material.userData.bay
  m.customProgramCacheKey = () => `brs-bay-3${kind}`;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, bayUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBay; varying vec3 vBayX; varying vec3 vBayY; varying vec3 vBayZ;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvBay = transformed; vBayX = normalize( modelViewMatrix[0].xyz ); vBayY = normalize( modelViewMatrix[1].xyz ); vBayZ = normalize( modelViewMatrix[2].xyz );');
    if (kind === 'leaf') {
      // the door leaf turns about its hinge: work out the sun where it stands now, not where it was modelled
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uBayTurn;')
        .replace('vBay = transformed;', /* glsl */ `
        float lc = cos( uBayTurn ), ls = sin( uBayTurn ); vec2 lh = vec2( ${LEAF_HINGE[0]}, ${LEAF_HINGE[1].toFixed(3)} ); vec2 lq = transformed.xz - lh;
        vBay = vec3( lh.x + lq.x * lc + lq.y * ls, transformed.y, lh.y - lq.x * ls + lq.y * lc );`)
        .replace('vBayX = normalize( modelViewMatrix[0].xyz );', 'vBayX = normalize( modelViewMatrix[0].xyz * lc + modelViewMatrix[2].xyz * ls );')
        .replace('vBayZ = normalize( modelViewMatrix[2].xyz );', 'vBayZ = normalize( modelViewMatrix[2].xyz * lc - modelViewMatrix[0].xyz * ls );');
    }
    if (fan) {
      // each blade turns about its own axle (aPivot.xyz, aAxis; aPivot.w = where it started)
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
attribute vec4 aPivot; attribute vec3 aAxis; uniform float uBayFan;
vec3 fanTurn( const in vec3 v ) { float a = uBayFan + aPivot.w; float c = cos( a ); return v * c + cross( aAxis, v ) * sin( a ) + aAxis * dot( aAxis, v ) * ( 1.0 - c ); }`)
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = fanTurn( objectNormal );')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed = aPivot.xyz + fanTurn( transformed - aPivot.xyz );');
    }
    const begin = THREE.ShaderChunk.lights_fragment_begin.replace(
      'getDirectionalLightInfo( directionalLight, directLight );',
      'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= bayOpen( directLight.direction );',
    );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${SUN_GLSL}`)
      .replace(
        '#include <alphatest_fragment>',
        // wire mesh: far away its holes are smaller than a pixel, so thin it out evenly instead of letting it turn into a maze
        /* glsl */ `
        #ifdef USE_ALPHATEST
          vec2 bayPx = fwidth( vMapUv ) * 2048.0;
          vec2 q = floor( mod( gl_FragCoord.xy, 4.0 ) ); vec2 q2 = floor( q * 0.5 ); vec2 q1 = q - 2.0 * q2;
          float bayer = ( 4.0 * ( 2.0 * q1.x + 3.0 * q1.y - 4.0 * q1.x * q1.y ) + ( 2.0 * q2.x + 3.0 * q2.y - 4.0 * q2.x * q2.y ) + 0.5 ) / 16.0;
          if ( diffuseColor.a < mix( alphaTest, bayer, smoothstep( 1.5, 5.0, max( bayPx.x, bayPx.y ) ) ) ) discard;
        #endif`,
      )
      .replace('#include <lights_fragment_begin>', begin)
      .replace(
        '#include <lights_fragment_end>',
        /* glsl */ `
        vec3 bayDay = texture2D( aoMap, vec2( vAoMapUv.x, vAoMapUv.y * 0.5 ) ).rgb;
        vec3 bayNight = texture2D( aoMap, vec2( vAoMapUv.x, 0.5 + vAoMapUv.y * 0.5 ) ).rgb;
        bayDay = 1.0 - exp( - ( bayDay * bayDay * uBayDay + 0.07 ) );
        #if NUM_HEMI_LIGHTS > 0
          irradiance = hemisphereLights[ 0 ].skyColor; // the baked picture already knows which way a surface faces
        #endif
        irradiance *= bayDay;
        irradiance += bayNight * bayNight * ( PI * uBayNight * uBayLamp );
        #if defined( USE_ENVMAP ) && defined( STANDARD )
          iblIrradiance *= bayDay;
          radiance *= bayDay;
        #endif
        #include <lights_fragment_end>
        // the lamp's own diffuser: the plain square at the bottom left of the surface picture
        if ( vMapUv.x < 0.125 && vMapUv.y > 0.875 ) totalEmissiveRadiance += vec3( 1.0, 0.96, 0.88 ) * ( 0.05 + 1.5 * uBayLamp );`,
      )
      .replace('#include <aomap_fragment>', ''); // its place is taken by the two pictures above
  };
  return m;
}

const cache = new Map();
/** Load the model once: { Bay, BayLite, Part, PartLite, EndA, EndB, Labels, fans, leaf }, each a list of { geometry, material }. */
export function loadCoachBay(url) {
  if (!cache.has(url)) {
    cache.set(
      url,
      fetchGltf(url)
        .then((gltf) => {
          gltf.scene.updateMatrixWorld(true);
          const mats = new Map();
          const out = { fans: [], leaf: [] };
          let fanMaterial = null;
          gltf.scene.traverse((o) => {
            if (!o.isMesh) return;
            const g = o.geometry.clone();
            for (const n of Object.keys(g.attributes)) {
              if (['position', 'normal', 'uv', 'uv1'].includes(n)) g.setAttribute(n, toFloat32(g.attributes[n]));
              else g.deleteAttribute(n);
            }
            g.applyMatrix4(o.matrixWorld);
            if (!mats.has(o.material)) mats.set(o.material, bayMaterial(o.material, o.material.aoMap));
            let top = o;
            while (top.parent && top.parent !== gltf.scene) top = top.parent;
            if (top.userData.pivot) {
              fanMaterial ??= bayMaterial(o.material, o.material.aoMap, 'fan');
              out.fans.push({ geometry: ensureIndexed(g), material: fanMaterial, pivot: top.userData.pivot, axis: top.userData.axis });
            } else if (top.name === 'Leaf') out.leaf.push({ geometry: ensureIndexed(g), material: bayMaterial(o.material, o.material.aoMap, 'leaf') });
            else (out[top.name] ??= []).push({ geometry: ensureIndexed(g), material: mats.get(o.material) });
          });
          return out;
        })
        .catch((err) => {
          cache.delete(url);
          throw err;
        }),
    );
  }
  return cache.get(url);
}

/** The bays of the coach, front to rear (x of each centre). */
export const BAY_XS = Array.from({ length: 9 }, (_, k) => 2 * BAY_HALF * (4 - k));

/** The whole saloon, one mesh per material (+1 for the fan blades): the bay you sit in (x = 0) in full, the others in the light version. */
export function assembleSaloon(model) {
  const by = new Map();
  const add = (list, xs) => {
    for (const p of list ?? []) for (const x of xs) by.set(p.material, [...(by.get(p.material) ?? []), p.geometry.clone().translate(x, 0, 0)]);
  };
  const own = (x) => Math.abs(x) < BAY_HALF * 1.1; // your bay and its two partitions
  const walls = BAY_XS.slice(1).map((x) => x + BAY_HALF); // the eight partitions between bays; the end walls belong to the ends
  add(model.Bay, BAY_XS.filter(own));
  add(model.BayLite, BAY_XS.filter((x) => !own(x)));
  add(model.Part, walls.filter(own));
  add(model.PartLite, walls.filter((x) => !own(x)));
  for (const [name, list] of Object.entries(model)) if (/^(End|Labels)/.test(name)) add(list, [0]);
  (model.fans ?? []).forEach((f, i) => {
    BAY_XS.forEach((x, k) => {
      const g = f.geometry.clone().translate(x, 0, 0);
      const n = g.attributes.position.count;
      const [px, py, pz] = f.pivot;
      const start = (k * 1.7 + i * 0.9) % (Math.PI * 2); // so they do not all turn in step
      g.setAttribute('aPivot', new THREE.BufferAttribute(new Float32Array(n * 4).map((_, q) => [px + x, py, pz, start][q % 4]), 4));
      g.setAttribute('aAxis', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, q) => f.axis[q % 3]), 3));
      by.set(f.material, [...(by.get(f.material) ?? []), g]);
    });
  });
  return [...by].map(([material, geos]) => {
    const geometry = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    geometry.computeBoundingSphere();
    return { geometry, material };
  });
}

/** Where the owner's model has its door handrails (|x|). */
const RAIL_X = [8.52, 9.407];

/**
 * The coach without its own fittings between the two end walls (berths, partitions, fans, shutters, toilets); the outer skin, window
 * frames and bars, coach doors and gangway doors stay. Attributes are shared with the original, only the index is new.
 * @param {{ geometry: THREE.BufferGeometry, material: THREE.Material }[]} parts
 */
export function clearSaloon(parts) {
  return parts.map((p) => {
    const pos = p.geometry.attributes.position;
    const idx = p.geometry.index;
    const keep = [];
    for (let t = 0; t < idx.count; t += 3) {
      const v = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
      // the model's own plain door handrails: icf-bay.glb brings its own
      const rail = v.every((i) => Math.abs(pos.getZ(i)) > 1.6165 && pos.getY(i) > 1.54 && pos.getY(i) < 2.79 && RAIL_X.some((x) => Math.abs(Math.abs(pos.getX(i)) - x) < 0.03));
      const inside = v.every((i) => Math.abs(pos.getZ(i)) < 1.606 && pos.getY(i) > 1.3 && pos.getY(i) < 3.95 && Math.abs(pos.getX(i)) < 10.5);
      // and its own shut doors, whose windows are solid
      const door = v.every((i) => Math.abs(pos.getX(i)) > 8.59 && Math.abs(pos.getX(i)) < 9.336 && Math.abs(pos.getZ(i)) > 1.5 && Math.abs(pos.getZ(i)) < 1.6165 && pos.getY(i) > 1.316 && pos.getY(i) < 3.2385);
      if (!inside && !rail && !door) keep.push(...v);
    }
    const geometry = new THREE.BufferGeometry();
    for (const [n, a] of Object.entries(p.geometry.attributes)) geometry.setAttribute(n, a);
    geometry.setIndex(keep);
    geometry.boundingSphere = p.geometry.boundingSphere;
    return { ...p, geometry };
  });
}
