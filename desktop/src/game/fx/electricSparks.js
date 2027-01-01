// Lightweight electric pantograph arc flashes + wheel-rail braking sparks.
// - 1 additive Points draw call for all sparks (drawRange=0 when idle = 0 GPU cost).
// - 1 additive Sprite flash at the raised pantograph contact wire during brief arcs.
// - Optional PointLight on `high`/`ultra` illuminating loco roof & OHE portal at night/rain.
// Zero external dependencies; keeps reversed/log depth chunks intact.
import * as THREE from 'three';

const DEFAULT_MAX_SPARKS = 180;

function makeFlashTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 1, 32, 32, 32);
  grad.addColorStop(0.0, 'rgba(235,248,255,1)');
  grad.addColorStop(0.18, 'rgba(105,200,255,0.95)');
  grad.addColorStop(0.45, 'rgba(30,130,255,0.62)');
  grad.addColorStop(1.0, 'rgba(15,80,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export function createElectricSparksSystem({ maxSparks = DEFAULT_MAX_SPARKS, enableLight = false } = {}) {
  const cap = Math.max(16, maxSparks | 0);
  const pos = new Float32Array(cap * 3);
  const vel = new Float32Array(cap * 3);
  const col = new Float32Array(cap * 3);
  const life = new Float32Array(cap).fill(1);
  const age = new Float32Array(cap).fill(1e9);
  const size = new Float32Array(cap);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aFade', new THREE.BufferAttribute(new Float32Array(cap), 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setDrawRange(0, 0);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      uScale: { value: 320 },
    },
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute float aFade;
      attribute float aSize;
      varying vec3 vColor;
      varying float vFade;
      uniform float uScale;
      #include <common>
      #include <logdepthbuf_pars_vertex>
      #include <fog_pars_vertex>
      void main() {
        vColor = aColor;
        vFade = aFade;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aFade > 0.001 ? clamp(uScale * aSize / max(-mvPosition.z, 0.5), 2.2, 16.0) : 0.0;
        gl_Position = projectionMatrix * mvPosition;
        #include <logdepthbuf_vertex>
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vFade;
      #include <logdepthbuf_pars_fragment>
      #include <fog_pars_fragment>
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r2 = dot(c, c) * 4.0;
        if (r2 > 1.0) discard;
        float core = pow(1.0 - r2, 2.2);
        float hot = pow(1.0 - r2, 6.0);
        vec3 sparkRgb = mix(vColor, vec3(1.0, 0.72, 0.45), hot * 0.65);
        #include <logdepthbuf_fragment>
        gl_FragColor = vec4(sparkRgb * (2.0 + core * 2.4), clamp(core * vFade * 1.5, 0.0, 1.0));
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.visible = false;
  points.renderOrder = 8;
  points.name = 'ElectricSparks';

  const flashTex = makeFlashTexture();
  const flashMat = new THREE.SpriteMaterial({
    map: flashTex,
    color: new THREE.Color('#6ec2ff'),
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  const flashSprite = new THREE.Sprite(flashMat);
  flashSprite.visible = false;
  flashSprite.renderOrder = 9;
  flashSprite.name = 'PantographArcFlash';

  const arcLight = enableLight ? new THREE.PointLight('#389aff', 0, 18, 2) : null;
  if (arcLight) arcLight.name = 'PantographArcLight';

  const group = new THREE.Group();
  group.add(points, flashSprite);
  if (arcLight) group.add(arcLight);

  let cursor = 0;
  let flashLife = 0;
  let flashMax = 0.08;
  let flashBaseScale = 1.6;

  const spawn = (x, y, z, vx, vy, vz, r, g, b, pSize, lifetime) => {
    const i = cursor;
    cursor = (cursor + 1) % cap;
    const k = i * 3;
    pos[k] = x;
    pos[k + 1] = y;
    pos[k + 2] = z;
    vel[k] = vx;
    vel[k + 1] = vy;
    vel[k + 2] = vz;
    col[k] = r;
    col[k + 1] = g;
    col[k + 2] = b;
    size[i] = pSize;
    age[i] = 0;
    life[i] = lifetime;
  };

  return {
    group,
    /** Trigger a brief electric blue-white arc flash + spark burst at the pantograph contact wire. */
    triggerArc(x, y, z, backDirX, backDirZ, speedMps, strength = 1) {
      flashSprite.position.set(x, y, z);
      flashMax = 0.055 + Math.random() * 0.055;
      flashLife = flashMax;
      flashBaseScale = 1.25 + strength * 1.0 + Math.random() * 0.6;
      if (arcLight) arcLight.position.set(x, y + 0.15, z);

      const n = Math.min(28, Math.max(8, Math.round(9 + strength * 12)));
      for (let i = 0; i < n; i++) {
        const drag = speedMps * (0.35 + Math.random() * 0.45);
        const spread = (Math.random() - 0.5) * 4.2;
        const perp = (Math.random() - 0.5) * 4.2;
        const vy = -0.8 + Math.random() * 3.4;
        const tone = Math.random();
        const r = tone < 0.3 ? 0.76 : tone < 0.72 ? 0.22 : 0.08;
        const g = tone < 0.3 ? 0.92 : tone < 0.72 ? 0.62 : 0.38;
        const b = 1.0;
        spawn(
          x + (Math.random() - 0.5) * 0.18,
          y + (Math.random() - 0.5) * 0.08,
          z + (Math.random() - 0.5) * 0.18,
          backDirX * drag + spread,
          vy,
          backDirZ * drag + perp,
          r,
          g,
          b,
          0.16 + Math.random() * 0.15,
          0.26 + Math.random() * 0.3,
        );
      }
    },
    /** Emit fine, sharp red-hot steel sparks fanning outward from the wheel/rail tread. */
    emitWheelSpark(x, y, z, outX, outZ, backDirX, backDirZ, speedMps, intensity = 1) {
      const outward = (3.2 + Math.random() * 4.6) * (0.75 + intensity * 0.4);
      const backDrift = speedMps * (0.04 + Math.random() * 0.14);
      const hot = Math.random(); // 0 = deep crimson-red, 1 = fiery red-orange
      spawn(
        x + outX * 0.08 + (Math.random() - 0.5) * 0.12,
        y + (Math.random() - 0.4) * 0.06,
        z + outZ * 0.08 + (Math.random() - 0.5) * 0.12,
        outX * outward + backDirX * backDrift,
        0.9 + Math.random() * (2.2 + intensity * 0.9),
        outZ * outward + backDirZ * backDrift,
        1.0,
        0.06 + hot * 0.16,
        0.01 + hot * 0.025,
        0.13 + Math.random() * 0.08 * (0.8 + intensity * 0.3),
        0.20 + Math.random() * 0.16,
      );
    },
    step(dt, viewportHeightPx, night = 0) {
      mat.uniforms.uScale.value = Math.max(120, viewportHeightPx * 0.5);

      if (flashLife > 0) {
        flashLife = Math.max(0, flashLife - dt);
        const f = flashLife / flashMax;
        flashSprite.visible = f > 0.01;
        flashMat.opacity = f * (0.82 + night * 0.18);
        const sc = flashBaseScale * (0.75 + 0.55 * (1 - f));
        flashSprite.scale.set(sc, sc, 1);
        if (arcLight) arcLight.intensity = f * (10 + night * 24);
      } else {
        flashSprite.visible = false;
        if (arcLight) arcLight.intensity = 0;
      }

      const fadeAttr = geo.attributes.aFade;
      const fadeArr = fadeAttr.array;
      let alive = 0;
      let maxAlive = 0;
      for (let i = 0; i < cap; i++) {
        if (age[i] >= life[i]) {
          fadeArr[i] = 0;
          continue;
        }
        age[i] += dt;
        const t = age[i] / life[i];
        if (t >= 1) {
          fadeArr[i] = 0;
          continue;
        }
        const k = i * 3;
        vel[k + 1] -= 9.8 * dt;
        pos[k] += vel[k] * dt;
        pos[k + 1] += vel[k + 1] * dt;
        pos[k + 2] += vel[k + 2] * dt;
        fadeArr[i] = (1 - t) * (1 - t);
        alive++;
        maxAlive = i + 1;
      }

      points.visible = alive > 0;
      if (alive > 0) {
        geo.setDrawRange(0, maxAlive);
        for (const attr of [geo.attributes.position, geo.attributes.aColor, fadeAttr, geo.attributes.aSize]) {
          attr.clearUpdateRanges();
          attr.addUpdateRange(0, maxAlive * attr.itemSize);
          attr.needsUpdate = true;
        }
      }
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      flashTex.dispose();
      flashMat.dispose();
    },
  };
}
