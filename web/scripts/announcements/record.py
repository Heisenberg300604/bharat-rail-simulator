# Records the Hindi station announcements of lines.mjs with Kokoro-82M (Apache-2.0) and gives them the sound of a
# platform loudspeaker (narrow band, slap echo). Not part of the build: run it only when a line changes.
#   uv venv --python 3.12 v && uv pip install --python v/bin/python kokoro soundfile
#   node scripts/announcements/lines.mjs > lines.json
#   v/bin/python scripts/announcements/record.py lines.json public/assets/audio/announcements [part parts]
# Files that already exist are kept: delete one to record it again.
import json, os, subprocess, sys
import numpy as np
from kokoro import KPipeline

lines, out = json.load(open(sys.argv[1])), sys.argv[2]
part, parts = (int(sys.argv[3]), int(sys.argv[4])) if len(sys.argv) > 4 else (0, 1)
os.makedirs(out, exist_ok=True)
SR = 24000
PA = ('highpass=f=300,highpass=f=300,lowpass=f=4300,lowpass=f=5200,acompressor=threshold=0.1:ratio=4:attack=5:release=80,'
      'aecho=0.85:0.7:70|145|260:0.28|0.17|0.09,loudnorm=I=-17:TP=-1.5:LRA=7')

def save(x, name, flt):
    tmp = os.path.join(out, name + '.part')  # renamed when complete, so a stopped run leaves no broken file
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-af', flt,
                    '-ar', str(SR), '-c:a', 'libmp3lame', '-b:a', '40k', '-f', 'mp3', tmp],
                   input=np.asarray(x, dtype=np.float32).tobytes(), check=True)
    os.replace(tmp, os.path.join(out, name + '.mp3'))

if part == 0:  # the chime: an original three-note bell, not a copy of a real station's
    t = np.arange(int(2.2 * SR)) / SR
    x = np.zeros_like(t)
    for start, f in ((0.05, 659.3), (0.5, 523.3), (0.95, 784.0)):
        u = np.clip(t - start, 0, None)
        env = np.where(t >= start, np.minimum(1, u / 0.006) * np.exp(-u * 3.4), 0)
        x += env * (np.sin(2 * np.pi * f * u) + 0.35 * np.sin(4 * np.pi * f * u) + 0.12 * np.sin(2 * np.pi * 3.01 * f * u))
    save(0.3 * x, 'chime', PA)

todo = [l for l in lines[part::parts] if not os.path.exists(os.path.join(out, l['id'] + '.mp3'))]
pipe = KPipeline(lang_code='h', repo_id='hexgrad/Kokoro-82M')
for l in todo:
    a = np.concatenate([np.asarray(r.audio) for r in pipe(l['text'], voice=l['voice'], speed=0.92)])
    save(np.concatenate([a, np.zeros(int(0.35 * SR))]), l['id'], PA)
