// Plays the diesel engine of the player's loco: four loops crossfaded by engine speed, a turbocharger whistle, cooling air.
// Made the first time a diesel is driven; the loops sleep when it is not (fadeVoice). `engine` = the AudioEngine, `setT` its param writer.
import { DIESEL_BANDS, dieselWeights, renderDieselLoop } from './dieselSynth.js';

const RATE = 22050;

export function createDieselVoice(engine, setT, dest) {
  const { ctx } = engine;
  const out = ctx.createGain();
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.Q.value = 0.4;
  tone.connect(out).connect(dest);
  const loops = [];
  const addLoop = () => {
    const data = renderDieselLoop(DIESEL_BANDS[loops.length], RATE);
    const buffer = ctx.createBuffer(1, data.length, RATE);
    buffer.copyToChannel(data, 0);
    loops.push(engine.loopVoice(buffer, tone));
  };
  const air = engine.loopVoice(engine.brown, out, { filter: 'bandpass', freq: 520, q: 0.5 });
  const whistle = engine.loopVoice(engine.white, out, { filter: 'bandpass', freq: 2000, q: 22 });
  const w = [];
  return {
    /** d = game.diesel, or null when the loco is not a diesel; `reach` lifts it with distance (an exhaust carries further than a fan) */
    update(d, level, reach, now) {
      if (d && loops.length < DIESEL_BANDS.length) addLoop(); // one a frame, idle first: no hitch at the start
      const on = d ? level : 0;
      setT(out.gain, on * reach, now, 0.15);
      dieselWeights(d?.rpm ?? 400, w);
      const force = d ? 0.62 + 0.38 * d.load : 0;
      for (let i = 0; i < loops.length; i++) {
        const rate = d ? d.rpm / DIESEL_BANDS[i].rpm : 1;
        engine.fadeVoice(loops[i], on ? w[i] * force : 0, now, 0.12, rate);
        if (loops[i].src) setT(loops[i].src.playbackRate, rate, now, 0.1, 0.0005);
      }
      if (d) {
        setT(tone.frequency, 1500 + 5500 * d.load, now, 0.3);
        setT(whistle.filter.frequency, 1500 + 1900 * d.turbo, now, 0.3);
        setT(air.filter.frequency, 380 + 0.35 * d.rpm, now, 0.3);
      }
      engine.fadeVoice(whistle, on ? 0.5 * d.turbo * d.turbo : 0, now, 0.3);
      engine.fadeVoice(air, on ? 0.1 + 0.25 * (d.rpm / 1050) : 0, now, 0.4);
    },
  };
}
