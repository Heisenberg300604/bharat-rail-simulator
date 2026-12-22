#!/usr/bin/env node
// convert-audio.mjs — the web game's sounds for Unity.
//
// Usage (from mobile/):  node scripts/convert-audio.mjs        (sync-shared.sh runs it after export-shared.mjs)
//
// Input:  ../shared/audio/audio.json (written by web/scripts/export-shared.mjs: every sound file the web can
//         load, its role, ON_DEMAND group and makeSeamless fade) and the files in ../web/public/assets/audio/.
// Output: Assets/_Game/Audio/Resources/Audio/{rail,horns,ambience,misc}/<web base name>.wav, so the runtime loads
//         Resources.Load<AudioClip>("Audio/rail/joint-ext-1"); the index JSONs as TextAssets (Audio/rail/sounds,
//         Audio/horns/horns, Audio/ambience/sounds, Audio/audio = the manifest), every CREDITS.md next to its files,
//         and Audio/clips.json (one row per clip: length, loop, import policy; read by
//         Assets/Editor/AudioImportSettings.cs, which turns it into Android import settings).
//
// Why WAV sources (16-bit PCM) and not Ogg/MP3 copies:
//  - Unity re-encodes every source at import to the format the importer asks for (Vorbis on Android here), so the
//    source format does not change the APK size, only the quality. WAV adds no lossy generation of its own: the web
//    MP3 is decoded once (ffmpeg honours the LAME gapless header, as the browser's decodeAudioData does) and Unity's
//    libvorbis encodes it once.
//  - MP3 sources carry encoder delay/padding (a gap in every loop, ~25 ms late joint impacts); the only Ogg Vorbis
//    encoder on this machine is ffmpeg's experimental native one (audibly worse than libvorbis).
//  - The web turns loops seamless at load time (audioEngine.js makeSeamless: trim the near-silent ends, equal-power
//    crossfade the tail into the head). That needs sample access, which Unity only gives for decompressed clips, so
//    it is BAKED here with the same code and the same fade per file: a looped clip just sets AudioSource.loop.
//  - Player horns are copied from the web's lossless WAV (or decoded from the FLAC): loopStart/loopEnd in
//    horns.json stay sample-accurate. They are imported as PCM (no codec at all).
// The cost is repository size (PCM), not APK size. The conversion is deterministic: re-running it writes identical
// bytes, so git sees no change unless the web's sounds change.
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, rmSync, copyFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { execFileSync } from 'child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MOBILE = join(__dirname, '..');
const REPO = join(MOBILE, '..');
const WEB_AUDIO = join(process.env.WEB_DIR ?? join(REPO, 'web'), 'public', 'assets', 'audio');
const MANIFEST = join(REPO, 'shared', 'audio', 'audio.json');
const OUT = join(MOBILE, 'Assets', '_Game', 'Audio', 'Resources', 'Audio');
const FFMPEG = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg'].find((p) => existsSync(p)) ?? 'ffmpeg';

// Import policy (Android). Decided here because only this script knows each clip's length.
//  pcm:        player horns (sample-accurate loop points, the signature sound; ~0.7 MB)
//  decompress: Vorbis on disk, PCM in RAM, ready at once: short clips (<= 3 s: joints, turnouts, clicks, honks,
//              whistle, buzzer, bell, brake release) and the rail/loco loops that play all the time (beds, loco
//              hum, blower, compressor, squeals): no per-voice Vorbis decoding on the phone's CPU, ~12 MB of RAM.
//  compressed: Vorbis kept compressed in RAM, decoded while playing: long ambience beds and long one-shots
//              (station, birds, insects, rain, traffic, wind, thunder, pass-bys, announcement): one voice each.
// preload: false for clips the web fetches only on demand (an ON_DEMAND group, a rail alternate, a fallback):
// the runtime calls clip.LoadAudioData() when the web's trigger fires (audioEngine.requestOnDemand).
const SHORT_S = 3;
const BACKGROUND_S = 8;
const QUALITY = { decompress: 0.7, compressed: 0.55 };
const FALLBACK_KEYS = new Set(['horn', 'passby']); // AUDIO_FILES fetched only if the libraries give nothing

/** makeSeamless (web audioEngine.js), the same arithmetic on Float32 channel data. Returns channel arrays. */
function makeSeamless(chans, sampleRate, fadeSeconds) {
  const src = chans[0];
  const thr = 0.0015;
  let a = 0;
  let b = src.length - 1;
  while (a < src.length && Math.abs(src[a]) < thr) a++;
  while (b > a && Math.abs(src[b]) < thr) b--;
  const n = b - a + 1;
  const X = Math.min(Math.floor(fadeSeconds * sampleRate), Math.floor(n / 3));
  if (n < 2048 || X < 64) return chans;
  const L = n - X;
  return chans.map((s) => {
    const o = new Float32Array(L);
    o.set(s.subarray(a + X, a + L));
    for (let j = L - X; j < L; j++) {
      const k = j - (L - X);
      const t = k / X;
      o[j] = s[a + j + X] * Math.cos(t * Math.PI * 0.5) + s[a + k] * Math.sin(t * Math.PI * 0.5);
    }
    return o;
  });
}

function probe(path) {
  const out = execFileSync(FFMPEG.replace(/ffmpeg$/, 'ffprobe'), ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=sample_rate,channels', '-of', 'csv=p=0', path]).toString().trim();
  const [rate, ch] = out.split(',').map(Number);
  return { rate, channels: ch };
}

/** Decode to Float32 planar channels at the file's own rate (ffmpeg trims MP3 encoder delay/padding). */
function decode(path) {
  const { rate, channels } = probe(path);
  const raw = execFileSync(FFMPEG, ['-v', 'error', '-i', path, '-f', 'f32le', '-acodec', 'pcm_f32le', '-ac', String(channels), '-ar', String(rate), '-'], { maxBuffer: 1 << 30 });
  const inter = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
  const frames = inter.length / channels;
  const chans = Array.from({ length: channels }, () => new Float32Array(frames));
  for (let i = 0; i < frames; i++) for (let c = 0; c < channels; c++) chans[c][i] = inter[i * channels + c];
  return { rate, chans };
}

function wav16(chans, rate) {
  const ch = chans.length;
  const frames = chans[0].length;
  const data = Buffer.alloc(frames * ch * 2);
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, chans[c][i]));
      data.writeInt16LE(Math.round(v < 0 ? v * 32768 : v * 32767), (i * ch + c) * 2);
    }
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(ch, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * ch * 2, 28);
  h.writeUInt16LE(ch * 2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

/** Frames and channels of a 16-bit PCM WAV (the web's horn WAVs). */
function wavInfo(buf) {
  let p = 12;
  let ch = 0;
  let rate = 0;
  let bits = 0;
  while (p + 8 <= buf.length) {
    const id = buf.toString('ascii', p, p + 4);
    const size = buf.readUInt32LE(p + 4);
    if (id === 'fmt ') {
      ch = buf.readUInt16LE(p + 10);
      rate = buf.readUInt32LE(p + 12);
      bits = buf.readUInt16LE(p + 22);
    } else if (id === 'data') return { channels: ch, rate, bits, frames: size / (ch * (bits / 8)) };
    p += 8 + size + (size & 1);
  }
  throw new Error('no data chunk');
}

/** The same PCM bytes under a canonical 44-byte header (drops LIST and other metadata chunks). */
function canonicalWav(buf) {
  const info = wavInfo(buf);
  let p = 12;
  while (buf.toString('ascii', p, p + 4) !== 'data') p += 8 + buf.readUInt32LE(p + 4) + (buf.readUInt32LE(p + 4) & 1);
  const data = buf.subarray(p + 8, p + 8 + buf.readUInt32LE(p + 4));
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(info.channels, 22);
  h.writeUInt32LE(info.rate, 24);
  h.writeUInt32LE(info.rate * info.channels * 2, 28);
  h.writeUInt16LE(info.channels * 2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

function writeIfChanged(path, bytes) {
  if (existsSync(path) && Buffer.compare(readFileSync(path), bytes) === 0) return false;
  writeFileSync(path, bytes);
  return true;
}

if (!existsSync(MANIFEST)) {
  console.error(`convert-audio: ${MANIFEST} missing — run "node scripts/export-shared.mjs" in web/ first`);
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'));
const groupKeys = new Set(manifest.onDemand.flatMap((g) => g.keys));
const clips = [];
const wanted = new Map(); // folder -> Set of file names written
let changed = 0;
let sourceBytes = 0;
let wavBytes = 0;

for (const f of manifest.files) {
  const src = join(WEB_AUDIO, f.web);
  const dir = join(OUT, f.folder);
  mkdirSync(dir, { recursive: true });
  const outName = `${f.name}.wav`;
  if (!wanted.has(f.folder)) wanted.set(f.folder, new Set());
  wanted.get(f.folder).add(outName);
  sourceBytes += readFileSync(src).length;

  let bytes;
  if (f.lossless) {
    // the web's own 16-bit WAV (fallbackFile, PCM-identical to the FLAC): its samples byte for byte under a plain
    // 44-byte header (metadata chunks dropped); else decode the FLAC
    const horns = JSON.parse(readFileSync(join(WEB_AUDIO, 'horns', 'horns.json'), 'utf8')).horns;
    const h = horns.find((x) => x.id === f.key);
    const wavSrc = h?.fallbackFile && /\.wav$/i.test(h.fallbackFile) ? join(WEB_AUDIO, 'horns', h.fallbackFile) : null;
    if (wavSrc && existsSync(wavSrc) && wavInfo(readFileSync(wavSrc)).bits === 16) bytes = canonicalWav(readFileSync(wavSrc));
    else {
      const { rate, chans } = decode(src);
      bytes = wav16(chans, rate);
    }
  } else {
    const { rate, chans } = decode(src);
    const out = f.seamlessFade > 0 ? makeSeamless(chans, rate, f.seamlessFade) : chans;
    bytes = wav16(out, rate);
  }
  const info = wavInfo(bytes);
  const seconds = info.frames / info.rate;
  if (writeIfChanged(join(dir, outName), bytes)) changed++;
  wavBytes += bytes.length;

  const format = f.lossless ? 'pcm' : 'vorbis';
  const load = f.lossless || seconds <= SHORT_S || (f.looped && f.folder === 'rail') ? 'decompress' : 'compressed';
  const onDemand = f.group !== '' || groupKeys.has(f.key) || f.role === 'railAlternate' || (f.role === 'fixed' && FALLBACK_KEYS.has(f.key));
  clips.push({
    resource: f.resource,
    key: f.key,
    role: f.role,
    slot: f.slot,
    group: f.group,
    seconds: Math.round(seconds * 1e6) / 1e6,
    samples: info.frames,
    sampleRate: info.rate,
    channels: info.channels,
    looped: f.looped,
    seamlessBaked: f.seamlessFade > 0,
    loopStartSample: f.loopEnd > f.loopStart ? Math.round(f.loopStart * info.rate) : 0,
    loopEndSample: f.loopEnd > f.loopStart ? Math.round(f.loopEnd * info.rate) : 0,
    format,
    load,
    quality: format === 'pcm' ? 1 : QUALITY[load],
    preload: !onDemand,
    loadInBackground: load === 'compressed' && seconds >= BACKGROUND_S,
  });
}

// index JSONs and credits next to their files (TextAssets: .json -> Audio/rail/sounds etc.)
const copies = [
  ['rail/sounds.json', 'rail/sounds.json'],
  ['rail/CREDITS.md', 'rail/CREDITS.md'],
  ['horns/horns.json', 'horns/horns.json'],
  ['horns/CREDITS.md', 'horns/CREDITS.md'],
  ['ambience/sounds.json', 'ambience/sounds.json'],
  ['ambience/CREDITS.md', 'ambience/CREDITS.md'],
];
for (const [from, to] of copies) {
  const target = join(OUT, to);
  mkdirSync(dirname(target), { recursive: true });
  if (writeIfChanged(target, readFileSync(join(WEB_AUDIO, from)))) changed++;
  const [folder, name] = to.split('/');
  wanted.get(folder)?.add(name) ?? wanted.set(folder, new Set([name]));
}
// the root files have no CREDITS.md of their own: they are credited in web/docs/ASSET_CREDITS.md
const miscNote =
  '# Credits\n\nThe files in this folder are the web game\'s root audio files (`web/public/assets/audio/*.mp3`),\n' +
  'converted by `mobile/scripts/convert-audio.mjs`. Their sources and licences are recorded in\n`web/docs/ASSET_CREDITS.md`.\n';
if (writeIfChanged(join(OUT, 'misc', 'CREDITS.md'), Buffer.from(miscNote))) changed++;
wanted.get('misc').add('CREDITS.md');

if (writeIfChanged(join(OUT, 'audio.json'), readFileSync(MANIFEST))) changed++;
const clipsOut = {
  _source: 'mobile/scripts/convert-audio.mjs (from shared/audio/audio.json); read by Assets/Editor/AudioImportSettings.cs',
  clips,
};
if (writeIfChanged(join(OUT, 'clips.json'), Buffer.from(JSON.stringify(clipsOut, null, 2) + '\n'))) changed++;

// remove files the web no longer has (and their .meta)
let removed = 0;
for (const folder of readdirSync(OUT, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)) {
  const keep = wanted.get(folder) ?? new Set();
  for (const name of readdirSync(join(OUT, folder))) {
    const base = name.endsWith('.meta') ? name.slice(0, -5) : name;
    if (!keep.has(base)) {
      rmSync(join(OUT, folder, name));
      removed++;
    }
  }
}

const mb = (n) => (n / 1048576).toFixed(2);
console.log(`convert-audio: ${clips.length} clips (${changed} files written, ${removed} stale removed)`);
console.log(`  web sources ${mb(sourceBytes)} MB -> WAV sources ${mb(wavBytes)} MB in ${OUT.replace(REPO + '/', '')}`);
const by = (k) => clips.filter((c) => c.load === k);
for (const k of ['pcm', 'decompress', 'compressed']) {
  const list = k === 'pcm' ? clips.filter((c) => c.format === 'pcm') : by(k).filter((c) => c.format !== 'pcm');
  console.log(`  ${k.padEnd(10)} ${String(list.length).padStart(3)} clips, ${list.reduce((s, c) => s + c.seconds, 0).toFixed(1)} s`);
}
