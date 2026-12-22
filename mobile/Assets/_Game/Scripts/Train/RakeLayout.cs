// RakeLayout — which rail vehicles exist on a route and where each one sits in its train.
// C# port of web/src/game/components/Train/Train.jsx buildVehicleList (line 203), line for line; the JS is
// the truth. Pure data: no UnityEngine. Checked against the web by Tests/EditMode/RakeGoldenTests.cs
// (TestData/rake.json, written by web/scripts/golden/rake.mjs).
//
// Every number comes from Core/ConfigLoader (game-config.json = web gameConfig.js LOCOMOTIVES / CONSISTS /
// COACH_TYPES / FORMATION) and the route JSON (parkedTrains, aiTrains). Distances are double, like the JS:
// a 40-wagon goods train sums 80 lengths and gaps, and float would drift past the test's 1e-6 m.
//
// The list order is the web's: the player's train (loco, coaches, brake van), then every parked train, then
// every AI train. TrainController draws the first group, OtherTrains the other two.

using System.Collections.Generic;
using BharatRailSim.Core;
using BharatRailSim.Simulation;

namespace BharatRailSim.Train
{
    public enum RakeOwner { Player, Parked, Ai, Extra }

    /// <summary>One web buildVehicleList item: what to draw (spec) and where it sits in its train.</summary>
    public struct RakeVehicle
    {
        public VehicleSpec spec;
        public RakeOwner owner;
        public string line;            // TrackLine id: "player" (the main line, or a loop), a yard line such as "ndls-T3" (parked), "down" (AI)
        public bool dynamic;           // web `dynamic`: it moves (player and AI); parked trains never do
        public bool reverseHeading;    // AI trains run towards s = 0: the body faces the other way
        public bool rearCab;           // the second driving car of a trainset (web isRearCab): faces back, red lamps, no X / LV board
        public int trainIndex;         // parked: index in route.parkedTrains; AI: index in route.aiTrains (web aiIndex); player 0
        public double offset;          // player: body centre, metres behind the loco front (web `offset`)
        public double centerS;         // parked: body centre, route distance (web `centerS`)
        public double offsetFromFront; // AI: body centre, metres behind (= higher s than) the train's front
        public string variantKey;      // coaches: web coachVariantKey(type, livery, van), the COACH_MODELS key; else null
        public float lodM;             // coaches: COACH_MODELS[variantKey].lodM ?? COACH_MODEL_LOD_M; else 0
    }

    public static class RakeLayout
    {
        private static double W(float f) => RunGeometry.Widen(f);

        // ── web gameConfig.js helpers, in double ──

        /// <summary>Web locoLength(id): LOCOMOTIVES[id]?.length ?? FORMATION.locomotive.length.</summary>
        public static double LocoLength(string locoId)
        {
            var l = ConfigLoader.GetLocomotive(locoId ?? "");
            if (l != null && l.length > 0f) return W(l.length);
            var f = ConfigLoader.Formation;
            return f != null && f.locomotive != null ? W(f.locomotive.length) : 20.56;
        }

        private static double CouplingGap => ConfigLoader.Formation != null ? W(ConfigLoader.Formation.couplingGap) : 0.5;

        /// <summary>Web firstCoachGap(locoId, type): the couplers of the loco and the first coach meet.</summary>
        public static double FirstCoachGap(string locoId, string type)
        {
            var ct = ConfigLoader.CoachTypeFor(type);
            double gap = ct != null ? W(ct.gap) : CouplingGap;
            var loco = ConfigLoader.GetLocomotive(locoId ?? "");
            double slack = gap - (ct != null ? W(ct.couplerReach) : 0.0) - (loco != null ? W(loco.couplerReach) : 0.0);
            return slack > 0 ? gap - slack : gap;
        }

        /// <summary>
        /// Web vanAt: the luggage/brake/generator van at place i (0 = behind the loco) of a passenger rake: "eog", "slr" or
        /// null. It takes the place of the end coach, so train length, mass and platforms do not change. ICF: an SLR at each
        /// end. Red-grey LHB: generator car (EOG) behind the loco, LSLRD last. Other LHB trains: an EOG at each end.
        /// </summary>
        public static string VanAt(string type, string livery, int i, int count)
        {
            if (type != "icf" && type != "lhb" || count < 4 || i != 0 && i != count - 1) return null;
            if (type == "icf") return "slr";
            return i > 0 && livery == "lhb" ? "slr" : "eog";
        }

        /// <summary>Web vanTurned. Van frame: guard's end forward. SLRs have the guard outermost, the EOG its luggage end.</summary>
        public static bool VanTurned(string van, int i) => van == "eog" ? i == 0 : van == "slr" && i > 0;

        /// <summary>The vehicle the Coach camera (and its listener) sits in: the first PASSENGER coach; the Door camera has the next.</summary>
        public static int ViewCoachIndex(string type, string livery, int count) => VanAt(type, livery, 0, count) != null ? 2 : 1;

        /// <summary>Web coachVariantKey(type, livery, van) (world/models/coaches.js).</summary>
        public static string CoachVariantKey(string type, string livery, string van)
        {
            bool slr = van == "slr";
            if (type == "boxn" || livery == "boxn") return "boxn";
            if (type == "icf" || livery == "icfBlue" || livery == "icfBrick" || livery == "icfUtkrisht")
            {
                string key = livery == "icfBrick" ? "icf-brick" : livery == "icfUtkrisht" ? "icf-utkrisht" : "icf-blue";
                return slr ? key + "-slr" : key;
            }
            if (type == "vb" || livery == "vandeBharat") return "vb-white";
            if (slr) return "lhb-slr";
            if (van == "eog") return livery == "humsafar" || livery == "tejas" || livery == "duronto" ? "lhb-eog-" + livery : "lhb-eog";
            if (livery == "humsafar" || livery == "tejas" || livery == "duronto") return "lhb-" + livery;
            return livery == "lhbBlue" || livery == "blue" ? "lhb-blue" : "lhb-red";
        }

        // ── specs ──

        /// <summary>Web locoSpec(model): FORMATION.locomotive with the bogie spacing scaled to the model's length.</summary>
        private static VehicleSpec LocoSpec(string locoId, RakeOwner owner)
        {
            var f = ConfigLoader.Formation;
            var b = f != null ? f.locomotive : null;
            double length = LocoLength(locoId);
            double baseLen = b != null ? W(b.length) : 20.56;
            double baseSpacing = b != null ? W(b.bogieSpacing) : 12.0;
            var lj = ConfigLoader.GetLocomotive(locoId ?? "");
            // a loco may state its real bogie centres (VB: 14.9 m); otherwise scaled from the WAP-7's by length
            double spacing = lj != null && lj.bogieSpacing > 0f ? W(lj.bogieSpacing) : baseSpacing * (length / baseLen);
            return new VehicleSpec
            {
                kind = VehicleKind.Locomotive, type = "locomotive", locoId = locoId,
                livery = "wap7", // the web list says 'wap7' for every loco; the class livery is LOCOMOTIVES[locoId].livery
                isPlayer = owner == RakeOwner.Player, isAi = owner == RakeOwner.Ai || owner == RakeOwner.Extra, parked = owner == RakeOwner.Parked,
                length = (float)length,
                bogieSpacing = (float)spacing,
                wheelRadius = b != null ? b.wheelRadius : 0.546f,
                axleOffsets = b != null ? b.axleOffsets : new[] { -1.85f, 0f, 1.85f },
            };
        }

        /// <summary>A coach, wagon or van: COACH_TYPES[type] || COACH_TYPES.lhb (web buildTargets v.spec).</summary>
        private static VehicleSpec StockSpec(VehicleKind kind, string type, string livery, RakeOwner owner, CoachTypeJson ct)
        {
            return new VehicleSpec
            {
                kind = kind, type = type, livery = livery,
                isPlayer = owner == RakeOwner.Player, isAi = owner == RakeOwner.Ai || owner == RakeOwner.Extra, parked = owner == RakeOwner.Parked,
                length = ct.length, bogieSpacing = ct.bogieSpacing, wheelRadius = ct.wheelRadius, axleOffsets = ct.axleOffsets,
            };
        }

        private static void Add(List<RakeVehicle> list, RakeVehicle v)
        {
            if (v.spec.kind == VehicleKind.Coach)
            {
                v.variantKey = CoachVariantKey(v.spec.type, v.spec.livery, v.spec.van);
                var m = ConfigLoader.CoachModelFor(v.variantKey);
                v.lodM = m != null && m.lodM > 0f ? m.lodM : ConfigLoader.CoachModelLodM;
            }
            list.Add(v);
        }

        /// <summary>Web endVan: coach i of a rake of `count` may be an end van, which faces outwards.</summary>
        private static RakeVehicle EndVan(RakeVehicle v, int i, int count)
        {
            v.spec.van = VanAt(v.spec.type, v.spec.livery, i, count);
            if (VanTurned(v.spec.van, i)) { v.reverseHeading = !v.reverseHeading; v.spec.turned = true; }
            return v;
        }

        /// <summary>The last item added is the rear of its train (tail lamp, end-of-train indicators).</summary>
        private static void MarkLast(List<RakeVehicle> list)
        {
            var v = list[list.Count - 1];
            v.spec.lastVehicle = true;
            list[list.Count - 1] = v;
        }

        // ── web buildVehicleList, in its three parts ──

        /// <summary>1. The player's train on the main line: loco + consist.count coaches (+ the goods brake van).</summary>
        /// count &lt;= 0 = the consist's own number of coaches; a trainset ends with its rear driving car.
        public static void AddPlayer(List<RakeVehicle> list, string consistId, string playerLoco, int count = 0)
        {
            if (string.IsNullOrEmpty(playerLoco)) playerLoco = "wap7";
            var consist = ConfigLoader.ConsistFor(consistId);
            string playerType = consist.type;
            string playerLivery = consist.livery;
            if (count <= 0) count = consist.count;

            double L = LocoLength(playerLoco);
            Add(list, new RakeVehicle
            {
                spec = LocoSpec(playerLoco, RakeOwner.Player), owner = RakeOwner.Player, line = "player",
                offset = L / 2, dynamic = true,
            });

            var playerSpec = ConfigLoader.CoachTypeFor(playerType);
            double playerGap = W(playerSpec.gap);
            double playerLen = W(playerSpec.length);
            double playerBack = L;
            for (int i = 0; i < count; i++)
            {
                playerBack += i == 0 ? FirstCoachGap(playerLoco, playerType) : playerGap; // couplers meet the loco's
                // wagons with a licensed model (e.g. BCNA) are drawn from it
                var spec = StockSpec(string.IsNullOrEmpty(playerSpec.model) ? VehicleKind.Coach : VehicleKind.Glb,
                    playerType, playerLivery, RakeOwner.Player, playerSpec);
                Add(list, EndVan(new RakeVehicle
                {
                    spec = spec, owner = RakeOwner.Player, line = "player",
                    offset = playerBack + playerLen / 2, dynamic = true,
                }, i, count)); // luggage/generator vans at both ends
                playerBack += playerLen;
            }
            // a trainset (Vande Bharat) ends with a second driving car, turned round
            if (!string.IsNullOrEmpty(consist.rearCab))
            {
                double RL = LocoLength(consist.rearCab);
                playerBack += FirstCoachGap(consist.rearCab, playerType);
                var spec = LocoSpec(consist.rearCab, RakeOwner.Player);
                var rl = ConfigLoader.GetLocomotive(consist.rearCab);
                spec.livery = rl != null && !string.IsNullOrEmpty(rl.livery) ? rl.livery : "wap7";
                spec.rearCab = true;
                Add(list, new RakeVehicle
                {
                    spec = spec, owner = RakeOwner.Player, line = "player", rearCab = true,
                    offset = playerBack + RL / 2, dynamic = true, reverseHeading = true,
                });
                playerBack += RL;
            }
            // goods trains end with the guard's brake van
            if (!string.IsNullOrEmpty(consist.brakeVan))
            {
                var van = ConfigLoader.CoachTypeFor(consist.brakeVan);
                var spec = StockSpec(VehicleKind.Glb, consist.brakeVan, null, RakeOwner.Player, van);
                spec.isVan = true;
                Add(list, new RakeVehicle
                {
                    spec = spec, owner = RakeOwner.Player, line = "player",
                    offset = playerBack + playerGap + W(van.length) / 2, dynamic = true,
                });
            }
            MarkLast(list);
        }

        /// <summary>2. Parked trains at station yards. A train whose line is not in <paramref name="lineIds"/> is
        /// skipped, as on the web (`lines.find` fails); null = every line exists.</summary>
        public static void AddParked(List<RakeVehicle> list, RouteParkedTrainJson[] parked, string playerConsistId,
            ICollection<string> lineIds = null)
        {
            if (parked == null) return;
            string playerLivery = ConfigLoader.ConsistFor(playerConsistId).livery;
            for (int p = 0; p < parked.Length; p++)
            {
                var pt = parked[p];
                if (lineIds != null && !lineIds.Contains(pt.line)) continue;
                string loco = string.IsNullOrEmpty(pt.loco) ? "wap7" : pt.loco;
                double frontS = W(pt.frontS);
                double L = LocoLength(loco);
                Add(list, new RakeVehicle
                {
                    spec = LocoSpec(loco, RakeOwner.Parked), owner = RakeOwner.Parked, line = pt.line, trainIndex = p,
                    centerS = frontS - L / 2,
                });
                double back = L;
                string ptType = string.IsNullOrEmpty(pt.type) ? "lhb" : pt.type;
                var ct = ConfigLoader.CoachTypeFor(ptType);
                double gap = W(ct.gap);
                double len = W(ct.length);
                for (int i = 0; i < pt.coaches; i++)
                {
                    back += i == 0 ? FirstCoachGap(loco, ptType) : gap;
                    string livery = pt.livery;
                    if (livery == "contrast") livery = playerLivery == "lhb" ? "lhbBlue" : "lhb";
                    Add(list, EndVan(new RakeVehicle
                    {
                        spec = StockSpec(VehicleKind.Coach, ptType, livery, RakeOwner.Parked, ct),
                        owner = RakeOwner.Parked, line = pt.line, trainIndex = p,
                        centerS = frontS - back - len / 2,
                    }, i, pt.coaches));
                    back += len;
                }
                if (ptType == "boxn")
                {
                    var van = ConfigLoader.CoachTypeFor("bvzi");
                    var spec = StockSpec(VehicleKind.Glb, "bvzi", null, RakeOwner.Parked, van);
                    spec.isVan = true;
                    Add(list, new RakeVehicle
                    {
                        spec = spec, owner = RakeOwner.Parked, line = pt.line, trainIndex = p,
                        centerS = frontS - back - gap - W(van.length) / 2,
                    });
                }
                MarkLast(list);
            }
        }

        /// <summary>3. AI trains on the DOWN main line (running towards the route start). None on a single line.</summary>
        public static void AddAi(List<RakeVehicle> list, AiTrainJson[] ai, bool doubleLine)
        {
            if (!doubleLine || ai == null) return; // web: `if (!downLine) return list`
            for (int aiIdx = 0; aiIdx < ai.Length; aiIdx++)
            {
                var def = ai[aiIdx];
                var ct = ConfigLoader.CoachTypeFor(def.type);
                double gap = W(ct.gap);
                double len = W(ct.length);
                string loco = string.IsNullOrEmpty(def.loco) ? "wap7" : def.loco;
                double L = LocoLength(loco);

                // AI locomotive (leading end)
                Add(list, new RakeVehicle
                {
                    spec = LocoSpec(loco, RakeOwner.Ai), owner = RakeOwner.Ai, line = "down", trainIndex = aiIdx,
                    dynamic = true, reverseHeading = true, offsetFromFront = L / 2,
                });

                double back = L;
                for (int i = 0; i < def.coaches; i++)
                {
                    back += i == 0 ? FirstCoachGap(loco, def.type) : gap;
                    Add(list, EndVan(new RakeVehicle
                    {
                        spec = StockSpec(VehicleKind.Coach, def.type, def.livery, RakeOwner.Ai, ct),
                        owner = RakeOwner.Ai, line = "down", trainIndex = aiIdx,
                        dynamic = true, reverseHeading = true, offsetFromFront = back + len / 2,
                    }, i, def.coaches));
                    back += len;
                }
                if (def.type == "boxn")
                {
                    var van = ConfigLoader.CoachTypeFor("bvzi");
                    var spec = StockSpec(VehicleKind.Glb, "bvzi", null, RakeOwner.Ai, van);
                    spec.isVan = true;
                    Add(list, new RakeVehicle
                    {
                        spec = spec, owner = RakeOwner.Ai, line = "down", trainIndex = aiIdx,
                        dynamic = true, reverseHeading = true, offsetFromFront = back + gap + W(van.length) / 2,
                    });
                }
                MarkLast(list);
            }
        }

        /// <summary>4. MT2: AI trains on the extra running lines, either direction ("xup-i" / "xdn-i"). Rich scenery only.</summary>
        public static void AddExtra(List<RakeVehicle> list, RouteExtraTrainJson[] extra, RouteExtraLineJson[] lines, bool doubleLine)
        {
            if (!doubleLine || extra == null || lines == null) return;
            for (int xi = 0; xi < extra.Length; xi++)
            {
                var def = extra[xi];
                if (def.line < 0 || def.line >= lines.Length) continue;
                string line = (lines[def.line].side == "up" ? "xup-" : "xdn-") + def.line;
                var ct = ConfigLoader.CoachTypeFor(def.type);
                double gap = W(ct.gap), len = W(ct.length);
                string loco = string.IsNullOrEmpty(def.loco) ? "wap7" : def.loco;
                double L = LocoLength(loco);
                RakeVehicle At(VehicleSpec spec, double back) => new RakeVehicle
                {
                    spec = spec, owner = RakeOwner.Extra, line = line, trainIndex = xi, dynamic = true,
                    reverseHeading = def.dir != 1, centerS = W(def.startFront), offsetFromFront = back,
                };
                Add(list, At(LocoSpec(loco, RakeOwner.Extra), L / 2));
                double b = L;
                for (int i = 0; i < def.coaches; i++)
                {
                    b += i == 0 ? FirstCoachGap(loco, def.type) : gap;
                    Add(list, EndVan(At(StockSpec(VehicleKind.Coach, def.type, def.livery, RakeOwner.Extra, ct), b + len / 2), i, def.coaches));
                    b += len;
                }
                if (def.type == "boxn")
                {
                    var van = ConfigLoader.CoachTypeFor("bvzi");
                    var spec = StockSpec(VehicleKind.Glb, "bvzi", null, RakeOwner.Extra, van);
                    spec.isVan = true;
                    Add(list, At(spec, b + gap + W(van.length) / 2));
                }
                MarkLast(list);
            }
        }

        /// <summary>Web buildVehicleList(coachSetting, playerLoco) on route r: player, parked, AI, extra, in that order.</summary>
        public static List<RakeVehicle> Build(string consistId, string playerLoco, RouteJson r, ICollection<string> lineIds = null)
        {
            var list = new List<RakeVehicle>();
            AddPlayer(list, consistId, playerLoco);
            if (r != null)
            {
                AddParked(list, r.parkedTrains, consistId, lineIds);
                AddAi(list, r.aiTrains, r.@double);
                AddExtra(list, r.extraTraffic, r.extraLines, r.@double);
            }
            return list;
        }
    }
}
