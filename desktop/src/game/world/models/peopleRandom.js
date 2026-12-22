// Pure person appearance and animation pose metadata (zero three.js).
export const ANIM = { stand: 0, walk: 1, sit: 2, wave: 3 };
export const ANIM2 = { ...ANIM, phone: 4, hips: 5, chat: 6, watch: 7 };
/**
 * Seated variants (v2 only; ANIM.sit = hands on the lap). Coach passengers use them:
 * reading a phone, looking out of the window to their left (−z) or right (+z), dozing, arms folded.
 */
export const SEATED = { phone: 8, lookLeft: 9, lookRight: 10, doze: 11, fold: 12 };
/** v2 only: walking legs and arms without travel; the instance matrix moves the person (boarding, B3). */
export const WALK_IN_PLACE = 13;

const SKIN = ['#8d5524', '#a0662f', '#c68642', '#7a4a26', '#b5835a', '#6b4226', '#9a6a44'];
const MEN_TOP = ['#f4f1ea', '#bcd3e6', '#e8e1d0', '#3c5a8a', '#7a2e2e', '#2f6b4f', '#d9a441', '#9aa3ad', '#f2f2f2', '#c8b28a', '#5b4e7a'];
const MEN_BOTTOM = ['#2b2f3a', '#4a4f5a', '#7d6a50', '#efe9dc', '#1f2a44', '#2a2a2a', '#5e5545'];
const SARI = ['#c2185b', '#e65100', '#2e7d32', '#6a1b9a', '#f9a825', '#00838f', '#d84315', '#ad1457', '#1565c0', '#ef6c00'];
const KAMEEZ = ['#e91e63', '#ff7043', '#26a69a', '#7e57c2', '#ffca28', '#ec407a', '#42a5f5', '#8d6e63'];

/**
 * Pick a random person. kind: 'man' | 'woman' | 'porter' | 'child' | undefined (random).
 * Returns { top, bottom, skin, sari, headLoad, bag, scale }.
 */
export function randomPerson(rand, kind) {
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const k = kind ?? (rand() < 0.08 ? 'porter' : rand() < 0.12 ? 'child' : rand() < 0.5 ? 'woman' : 'man');
  const skin = pick(SKIN);
  if (k === 'porter') return { kind: k, top: '#c4161c', bottom: '#efe9dc', skin, sari: 0, headLoad: 1, bag: 0, scale: 0.97 + rand() * 0.06 };
  if (k === 'woman') {
    const sari = rand() < 0.6;
    const c = sari ? pick(SARI) : pick(KAMEEZ);
    return { kind: k, top: sari ? c : c, bottom: sari ? c : rand() < 0.5 ? '#f3efe6' : pick(KAMEEZ), skin, sari: sari ? 1 : 0, headLoad: 0, bag: rand() < 0.15 ? 1 : 0, scale: 0.92 + rand() * 0.07 };
  }
  if (k === 'child') return { kind: k, top: pick([...KAMEEZ, ...MEN_TOP]), bottom: pick(MEN_BOTTOM), skin, sari: 0, headLoad: 0, bag: 0, scale: 0.58 + rand() * 0.12 };
  return { kind: 'man', top: pick(MEN_TOP), bottom: pick(MEN_BOTTOM), skin, sari: 0, headLoad: 0, bag: rand() < 0.25 ? 1 : 0, scale: 0.97 + rand() * 0.08 };
}
