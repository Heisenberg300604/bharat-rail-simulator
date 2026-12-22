// AudioEngine (part 3): the world — web audioEngine.js requestOnDemand / roadNear / aiTrainNear /
// updateAiPass / updateAmbience / episode / playPassby / playAiHorn / playThump / playAnnouncement, plus
// the per-frame triggers the web keeps in SimulationDriver.jsx (AI horn + thump, pass-by flag, kids,
// spoken arrival announcement, station / road proximity at the LISTENER, level-crossing bell).

using System.Collections.Generic;
using BharatRailSim.Audio;
using BharatRailSim.Audio.Runtime;
using BharatRailSim.Cameras;
using BharatRailSim.Simulation;
using BharatRailSim.World;
using UnityEngine;

namespace BharatRailSim.Core
{
    public partial class AudioEngine
    {
        // episodes: background beds come and go (web episode)
        private sealed class Episode { public bool on; public float timer; }
        private readonly Dictionary<string, Episode> episodes = new Dictionary<string, Episode>();

        private double lastAnnouncementTime = -100, lastPassbyTime = -100, lastAiHornTime = -100, aiHornQuietUntil;
        private float nextHonk = 4f;
        private double roadScanAt = -10;
        private float aiHornRate = 1f;
        private Shot aiHornShot;
        private double[] aiLastRel = new double[0];
        private readonly HashSet<string> announced = new HashSet<string>();
        private readonly HashSet<float> kidsPlayed = new HashSet<float>();
        private RunState stopsFor;
        private JourneyStop[] stops; // the run's stops (cached: StopsOf builds one when the leg lists none)

        // env (web envState): night 0…1, rain 0…1
        private float envNight, envRain;
        private string envTimeKey = "noon";

        private void ReadEnvironment()
        {
            var atm = scene != null ? scene.atmosphere : null;
            if (atm != null && atm.Env != null)
            {
                envNight = (float)atm.Env.night;
                envRain = (float)atm.Env.rain;
                envTimeKey = atm.Env.timeKey ?? "noon";
            }
        }

        private void WorldUpdate(float v, int dir, double frontD, float encl, Perspective P)
        {
            float front = (float)frontD;
            ReadEnvironment();
            // measured where the listener is (L.s), so station and road sounds fade as you leave them
            float station = StationProximity(L.s);
            float road = RoadProximity(L.s);
            bool lcBell = false;
            float lcDistance = float.PositiveInfinity;
            if (crossings != null)
                for (int i = 0; i < crossings.Count; i++)
                {
                    float d = Mathf.Abs(front - (float)crossings.PositionOf(i));
                    if (d < lcDistance) { lcDistance = d; lcBell = crossings.IsShut(i); }
                }
            // water beside the line (web waterProximity, every 0.5 s)
            waterT -= dt;
            if (waterT <= 0f)
            {
                waterT = 0.5f;
                water = WaterProximity(front);
            }

            RequestOnDemand(v, front, lcBell, lcDistance, road);
            bool passing = AiTriggers(front, (float)run.train.speedMpsD);
            UpdateAiPass(v * dir, encl);
            KidsAndAnnouncements(front, v);
            UpdateAmbience(v, station, road, lcBell, lcDistance, passing);
        }

        /// <summary>1 on a platform, fading to 0 about 400 m away (web stationProximity).</summary>
        private float StationProximity(float s)
        {
            float best = 0f;
            var st = rd != null ? rd.stations : null;
            if (st == null) return 0f;
            for (int i = 0; i < st.Length; i++)
            {
                float d = Mathf.Max(0f, Mathf.Max(st[i].platformStart - s, s - st[i].platformEnd));
                float k = 1f - Mathf.Min(1f, d / StationFadeM);
                best = Mathf.Max(best, k * k);
            }
            return best;
        }

        private SrRoad roadSpan;
        private bool roadLooked;

        /// <summary>0…0.75: how close the highway is (web roadProximity). No network leg has one yet.</summary>
        private float RoadProximity(float s)
        {
            if (!roadLooked)
            {
                roadLooked = true;
                var sb = scene != null ? scene.scenery : null;
                roadSpan = sb != null && sb.World != null && sb.World.R != null ? sb.World.R.Road : null;
            }
            if (roadSpan == null) return 0f;
            float outM = Mathf.Max(0f, Mathf.Max((float)roadSpan.from - s, s - (float)roadSpan.to));
            return 0.75f * (1f - Mathf.Min(1f, outM / 250f));
        }

        private float WaterProximity(float s)
        {
            float sea = rd != null && rd.ambience != null ? rd.ambience.sea : 0f;
            var terrain = scene != null ? scene.terrain : null;
            if (sea <= 0f || terrain == null || terrain.Field == null || !terrain.Field.hasWater) return 0f;
            float wet = 0f;
            if (terrain.Underwater(s, -160f)) wet += 0.25f;
            if (terrain.Underwater(s, -70f)) wet += 0.25f;
            if (terrain.Underwater(s, 70f)) wet += 0.25f;
            if (terrain.Underwater(s, 160f)) wet += 0.25f;
            return wet * sea;
        }

        /// <summary>web requestOnDemand: fetch each group shortly before it can first be heard.</summary>
        private void RequestOnDemand(float v, float front, bool lcBell, float lcDistance, float road)
        {
            var asked = bank.demandRequested;
            bool quiet = AmbienceMode == "off";
            if (!asked.Contains("rain") && envRain > 0.005f) bank.RequestGroup("rain");
            if (!asked.Contains("night") && !quiet && envNight > 0.005f) bank.RequestGroup("night");
            if (!asked.Contains("day") && !quiet && envNight < 0.995f && envTimeKey != "night") bank.RequestGroup("day");
            if (!asked.Contains("wind") && v >= 0.5f) bank.RequestGroup("wind");
            if (!asked.Contains("road") && (lcBell || lcDistance < 2000f || RoadNear(road, L.s))) bank.RequestGroup("road");
            if (!asked.Contains("aiPass") && (AiTrainNear(run.aiTrains, front, L.s, 4000f) || AiTrainNear(run.extraAi, front, L.s, 4000f))) bank.RequestGroup("aiPass");
        }

        private bool RoadNear(float roadHere, float s)
        {
            if (roadHere > 0f) return true;
            if (roadSpan == null || now - roadScanAt < 0.5) return false;
            roadScanAt = now;
            for (float d = -1600f; d <= 1600f; d += 400f) if (RoadProximity(s + d) > 0f) return true;
            return false;
        }

        private bool AiTrainNear(System.Collections.Generic.List<AiTrain> list, float front, float s, float range)
        {
            if (list == null) return false;
            for (int i = 0; i < list.Count; i++)
            {
                var tr = list[i];
                if (tr.state != "running") continue;
                float a = (float)(tr.dir == 1 ? tr.front - tr.length : tr.front), b = a + (float)tr.length;
                if (Mathf.Abs(s - Mathf.Clamp(s, a, b)) < range || Mathf.Abs(front - Mathf.Clamp(front, a, b)) < range) return true;
            }
            return false;
        }

        /// <summary>
        /// web SimulationDriver: an opposing train's nose going by the cab (pressure thump), its horn once as it
        /// comes alongside, and whether one is passing now (the pass-by recording).
        /// </summary>
        private bool AiTriggers(float front, float speed)
        {
            var list = run.aiTrains;
            if (list == null) return false;
            if (aiLastRel.Length != list.Count) { aiLastRel = new double[list.Count]; for (int i = 0; i < aiLastRel.Length; i++) aiLastRel[i] = double.NaN; }
            bool passing = false;
            bool interiorView = rig != null && rig.mode == CameraMode.Coach;
            for (int i = 0; i < list.Count; i++)
            {
                var tr = list[i];
                if (tr.state != "running") continue;
                double rel = tr.front - front;
                if (!double.IsNaN(aiLastRel[i]) && aiLastRel[i] > 0 && rel <= 0)
                {
                    double closing = tr.speed + speed;
                    if (closing > 8)
                    {
                        float kk = Mathf.Min(1f, (float)closing / 45f);
                        PlayThump(interiorView ? 0.45f * kk : kk);
                    }
                }
                aiLastRel[i] = rel;
                if (rel > -tr.length - 30 && rel < 70)
                {
                    passing = true;
                    if (!tr.hornSounded && rel > -10 && rel < 40)
                    {
                        tr.hornSounded = true;
                        PlayAiHorn();
                    }
                }
            }
            return passing;
        }

        /// <summary>web playThump: the air-pressure thump of a close pass.</summary>
        private void PlayThump(float level)
        {
            OneShot(thumpClip, level, ambBus);
        }

        /// <summary>web playAiHorn: another train's horn, a distant recording when available (Doppler unless baked).</summary>
        private void PlayAiHorn(float level = 0.65f)
        {
            if (now - lastAiHornTime < 10) return;
            if (now < aiHornQuietUntil) return; // the pass-by recording already has a horn
            lastAiHornTime = now;
            LoadedHorn pick = null;
            int n = 0;
            foreach (var h in bank.horns) if (h.Distant && h.clip != null) n++;
            if (n > 0)
            {
                int k = Random.Range(0, n);
                foreach (var h in bank.horns) if (h.Distant && h.clip != null && k-- == 0) { pick = h; break; }
                var s = OneShot(pick.clip, level * 1.2f * pick.gain, ambBus, 0, pick.bakedDoppler ? 1f : aiHornRate);
                aiHornShot = pick.bakedDoppler ? null : s;
                return;
            }
            // no distant horn: a player horn (or the original), played short (web: 0.08 s in, held to 1.2 s, out by 1.8 s)
            AudioClip buf = null;
            foreach (var h in bank.horns) if (!h.Distant && h.clip != null) { buf = h.clip; break; }
            if (buf == null) buf = Clip("horn");
            if (buf == null) return;
            var shot = OneShot(buf, level, ambBus, 0, aiHornRate);
            if (shot != null)
            {
                shot.attack = 0.08f;
                shot.holdEnd = 1.2f;
                shot.releaseEnd = 1.8f;
                shot.endDsp = shot.startDsp + 1.9;
                shot.src.SetScheduledEndTime(shot.endDsp);
            }
            aiHornShot = shot;
        }

        /// <summary>web playPassby: a recorded pass-by (at most every 12 s); one with a horn silences the AI horn.</summary>
        private void PlayPassby(float level)
        {
            var list = bank.rail.passby;
            Passby pick = list.Count > 0 ? list[Random.Range(0, list.Count)] : null;
            var clip = pick != null ? pick.clip : Clip("passby");
            if (clip == null) return;
            if (now - lastPassbyTime < 12) return;
            lastPassbyTime = now;
            if (pick != null && pick.containsHorn) aiHornQuietUntil = now + clip.length;
            OneShot(clip, MIX.passby * level, ambBus);
        }

        /// <summary>
        /// D4 (web updateAiPass): the nearest running opposing train's rolling noise as a moving source with
        /// Doppler; the horn's Doppler comes from its locomotive.
        /// </summary>
        private void UpdateAiPass(float vSigned, float encl)
        {
            AiTrain best = null;
            float bLat = AiLat, bestS = 0f, bestD = float.PositiveInfinity;
            // the down-line trains, then those on the extra lines: each at its own lateral, either direction
            for (int k = 0; k < 2; k++)
            {
                var list = k == 0 ? run.aiTrains : run.extraAi;
                if (list == null) continue;
                for (int i = 0; i < list.Count; i++)
                {
                    var tr = list[i];
                    if (tr.state != "running" || tr.speed < 1) continue;
                    double lo = tr.dir == 1 ? tr.front - tr.length : tr.front;
                    float sN = Mathf.Clamp(L.s, (float)lo, (float)(lo + tr.length));
                    float d = Mathf.Sqrt(Sq(L.s - sN) + Sq(L.lat - (k == 0 ? AiLat : (float)tr.lat)) + Sq(L.h - 1f));
                    if (d < bestD) { bestD = d; best = tr; bestS = sN; bLat = k == 0 ? AiLat : (float)tr.lat; }
                }
            }
            // synthesized noise until the rail recordings are in, then a recorded rolling bed
            var beds = bank.rail.rollExt;
            if (aiRoll != null && aiRoll.synthetic && beds.Count > 0) { aiRoll.Sleep(); loops.Remove(aiRoll); Destroy(aiRoll.src.gameObject); aiRoll = null; }
            if (aiRoll == null)
            {
                var bed = beds.Count > 0 ? beds[beds.Count / 2] : null;
                aiRoll = Loop("aiRoll", bed != null ? bed.clip : brownClip, ambBus, 120);
                aiRoll.ownLp = bed != null ? 3000f : 380f;
                aiRoll.recordedKmh = bed != null ? bed.speed : 80f;
                aiRoll.synthetic = bed == null;
            }
            if (best == null || bestD > 700f)
            {
                aiRoll.Fade(0f, 0.4f, now);
                aiHornRate = 1f;
                return;
            }
            bool still = rig != null && rig.mode == CameraMode.Trackside;
            WorldAt(L.s, L.lat, out var lx, out var lz, out var lfx, out var lfz);
            var lisVel = still ? Vector2.zero : new Vector2(lfx * vSigned, lfz * vSigned);
            float bDir = best.dir == 1 ? 1f : -1f;
            WorldAt(bestS, bLat, out var sx, out var sz, out var sfx, out var sfz);
            float spd = (float)best.speed;
            float doppler = RailAcoustics.DopplerFactor(new Vector2(sx, sz), new Vector2(bDir * sfx * spd, bDir * sfz * spd), new Vector2(lx, lz), lisVel);
            WorldAt((float)best.front, bLat, out var hx, out var hz, out var hfx, out var hfz);
            aiHornRate = RailAcoustics.DopplerFactor(new Vector2(hx, hz), new Vector2(bDir * hfx * spd, bDir * hfz * spd), new Vector2(lx, lz), lisVel);
            if (aiHornShot != null && aiHornShot.Busy(now)) aiHornShot.SetPitch(aiHornRate);
            float rate = Mathf.Clamp(spd * 3.6f / aiRoll.recordedKmh, 0.6f, 1.4f) * doppler;
            float level = MIX.aiRoll * Mathf.Clamp(spd / 25f, 0f, 1.2f) / (1f + bestD / 30f) * (L.ext ? 1f : 0.55f) * (1f - encl * 0.7f);
            aiRoll.Fade(level, 0.08f, now, rate);
            aiRoll.rateTarget = rate;
            aiRoll.rateTau = 0.05f;
        }

        /// <summary>Route point at s, `lat` to the left, with the forward vector per metre (web worldAt).</summary>
        private void WorldAt(float s, float lat, out float x, out float z, out float fx, out float fz)
        {
            var p = route.Sample(s);
            var q = route.Sample(s + 1f);
            x = p.x + p.lx * lat;
            z = p.z + p.lz * lat;
            fx = q.x - p.x;
            fz = q.z - p.z;
        }

        /// <summary>web episode: 0/1 per bed, switching after random on/off spells ("occasional").</summary>
        private float EpisodeOn(string key, string mode, float on0, float on1, float off0, float off1)
        {
            if (mode == "always") return 1f;
            if (mode == "off") return 0f;
            if (!episodes.TryGetValue(key, out var st))
                episodes[key] = st = new Episode { on = Random.value < 0.4f, timer = 6f + Random.value * 20f };
            st.timer -= dt;
            if (st.timer <= 0f)
            {
                st.on = !st.on;
                st.timer = st.on ? on0 + Random.value * (on1 - on0) : off0 + Random.value * (off1 - off0);
            }
            return st.on ? 1f : 0f;
        }

        private LoopVoice Amb(string key) => amb.TryGetValue(key, out var v) ? v : null;

        private void FadeAmb(string key, float level, float tau)
        {
            var v = Amb(key);
            if (v != null) v.Fade(level, tau, now);
        }

        /// <summary>web updateAmbience.</summary>
        private void UpdateAmbience(float v, float station, float road, bool lcBell, float lcD, bool passingAiTrain)
        {
            string mode = AmbienceMode;
            if (passingAiTrain) PlayPassby(L.ext ? 1f : 0.8f);
            if (station > 0.65f && v < 12f) PlayAnnouncement();
            float annLevel = station > 0.04f ? MIX.announcement * Mathf.Pow(station, 1.8f) * announcementDuck : 0f;
            annGain = AudioMath.Approach(annGain, annLevel, dt, 0.25f);
            if (announceSrc.src.isPlaying) announceSrc.Apply(annGain);
            if (station <= 0.02f && announceSrc.src.isPlaying) announceSrc.src.Stop();

            float rural = 1f - station;
            float birdsEp = EpisodeOn("birds", mode, 20, 45, 50, 120);
            float insectsEp = EpisodeOn("insects", mode, 25, 55, 40, 100);
            float trafficEp = EpisodeOn("traffic", mode, 25, 50, 30, 80);
            FadeAmb("birds", MIX.birds * birdsEp * (1 - envNight) * (1 - envRain * 0.85f) * (0.3f + 0.7f * rural) * (1 - road * 0.4f), 3f);
            FadeAmb("insects", MIX.insects * insectsEp * envNight * (1 - envRain * 0.7f) * (0.35f + 0.65f * rural), 3f);
            FadeAmb("rain", MIX.rain * envRain, 1.2f);
            FadeAmb("rainRoof", MIX.rainRoof * envRain * (pKey == PKey.Exterior ? 0f : 1f), 1.2f);
            FadeAmb("traffic", MIX.traffic * trafficEp * road * (1 - envNight * 0.5f), 3f);
            // stations: the origin (and big city termini on the web) get the busy concourse, others the quieter platform
            bool atOrigin = NearestStationIsOrigin();
            // the sea: surf comes and goes like the other beds
            float seaEp = EpisodeOn("sea", mode, 35, 75, 25, 60);
            sea.Fade(MixSea * water * seaEp * (1 - envRain * 0.4f), 2.5f, now);
            FadeAmb("station", MIX.station * station * (atOrigin ? 1f : 0.35f), 1.2f);
            FadeAmb("stationBusy1", MIX.station * 0.8f * station * (atOrigin ? 0.7f : 0.2f), 1.2f);
            FadeAmb("stationBusy2", MIX.station * 0.9f * station * (atOrigin ? 0.15f : 1f), 1.2f);
            // level-crossing bell while the gates close / are closed, by distance
            FadeAmb("lcBell", lcBell ? MIX.lcBell / (1f + lcD / 60f) : 0f, 0.15f);
            // horns on the road: casual honks while the traffic bed is audible; queues at closed gates always honk
            nextHonk -= dt;
            float honkRate = (mode == "off" ? 0f : road * trafficEp * (1 - envNight * 0.6f)) + (lcBell ? 1f / (1f + lcD / 120f) : 0f);
            if (nextHonk <= 0f)
            {
                nextHonk = 2f + Random.value * 7f;
                if (honkRate > 0.08f && Random.value < Mathf.Min(1f, honkRate * 1.4f)) PlayHonk(Mathf.Min(1f, honkRate), (Random.value - 0.5f) * 1.2f);
            }
        }

        private float annGain;

        /// <summary>web stationBusy: the station nearest the front is the origin (no network station has `sound: 'city'`).</summary>
        private bool NearestStationIsOrigin()
        {
            var st = rd != null ? rd.stations : null;
            if (st == null || st.Length == 0) return false;
            float front = (float)run.train.routeDistanceD;
            int best = 0;
            float bestD = float.PositiveInfinity;
            for (int i = 0; i < st.Length; i++)
            {
                float d = Mathf.Abs(front - (st[i].platformStart + st[i].platformEnd) * 0.5f);
                if (d < bestD) { bestD = d; best = i; }
            }
            return best == 0;
        }

        /// <summary>web playAnnouncement: the recorded platform announcement, at most every 45 s.</summary>
        private void PlayAnnouncement()
        {
            var clip = Clip("announcement");
            if (clip == null || now - lastAnnouncementTime < 45) return;
            lastAnnouncementTime = now;
            announceSrc.src.Stop();
            announceSrc.src.clip = clip;
            announceSrc.ForgetSent();
            announceSrc.Apply(annGain);
            announceSrc.src.Play();
            CountEvent("announcement");
        }

        /// <summary>
        /// web SimulationDriver: the spoken arrival announcement as the train runs in to each halt (only with
        /// settings.spokenAnnouncements and a TTS hook), and village children as the train passes their spot.
        /// </summary>
        private void KidsAndAnnouncements(float front, float v)
        {
            // D1 arrival announcement
            if (stopsFor != run) { stopsFor = run; stops = run.routeJourney != null ? Journey.StopsOf(run.routeJourney) : null; }
            int idx = run.journey != null ? run.journey.stopIndex : 0;
            if (stops != null && idx < stops.Length && rd != null && rd.stations != null)
            {
                string id = stops[idx].stationId;
                StationJson stn = null;
                foreach (var s in rd.stations) if (s.id == id) { stn = s; break; }
                if (stn != null && !announced.Contains(stn.id) && v > 1f && front > stn.platformStart - 300f && front < stn.platformEnd)
                {
                    announced.Add(stn.id);
                    AnnounceArrival(stn);
                }
            }
            // kids by the line
            for (int i = 0; i < kidSpots.Count; i++)
            {
                float ks = kidSpots[i];
                if (kidsPlayed.Contains(ks)) continue;
                if (Mathf.Abs(front - ks) < 1500f) LoadOnDemand("kids");
                if (v > 4f && Mathf.Abs(front - 30f - ks) < 25f)
                {
                    kidsPlayed.Add(ks);
                    PlayKids(CoachView && coachType != "icf" ? 0.25f : 0.8f);
                }
            }
        }

        private void AnnounceArrival(StationJson station)
        {
            var st = G.settings;
            CountEvent("arrival", station.id);
            if (!st.spokenAnnouncements || st.muted || SpeakAnnouncement == null || rd == null || rd.stations == null) return;
            StationJson origin = null, dest = null;
            string oId = rd.journey != null ? rd.journey.originId : null, dId = rd.journey != null ? rd.journey.destinationId : null;
            foreach (var s in rd.stations)
            {
                if (s.id == oId) origin = s;
                if (s.id == dId) dest = s;
            }
            if (origin == null) origin = rd.stations[0];
            if (dest == null) dest = rd.stations[rd.stations.Length - 1];
            var text = Announcements.ArrivalAnnouncement(AnnouncementStation.From(origin), AnnouncementStation.From(dest), AnnouncementStation.From(station));
            bool onTrain = pKey != PKey.Exterior;
            SpeakAnnouncement(text, st.volume * (onTrain ? 0.55f : 0.95f));
        }
    }
}
