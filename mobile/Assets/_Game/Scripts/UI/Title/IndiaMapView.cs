// IndiaMapView — the schematic Bharat Network map (web NetworkMap.jsx), drawn with Painter2D: India's outline
// (the web's mapLayout path), every corridor leg in its corridor colour with a soft glow, hub dots, and names as
// labels. Positions are the web's (mapLayout hubXY, exported in india-network.json "map"); nothing is typed here.
//
// Touch: tap a city (HubTapped gets every hub within reach, nearest first, so a crowded spot can ask which one),
// drag to pan, pinch (or the mouse wheel) to zoom. Modes:
//   picking   From (green) and To (saffron) rings, the planned path lit white over its corridor colour
//   progress  a trip's legs: driven green, ridden grey, still to come white; a train marker glides along a leg
// Legs driven on earlier trips (NetworkPersistence) get a faint green underlay, like the web's "Driven" layer.

using System;
using System.Collections.Generic;
using System.Globalization;
using BharatRailSim.Network;
using BharatRailSim.UI.Hud;
using UnityEngine;
using UnityEngine.UIElements;

namespace BharatRailSim.UI.Title
{
    public class IndiaMapView : VisualElement
    {
        private struct MapLeg
        {
            public string from, to;
            public Vector2 a, b;
            public Color color;
        }

        public enum LegState { None, Driven, Ridden, Next, Later }

        private readonly Dictionary<string, Vector2> hubs = new Dictionary<string, Vector2>();
        private readonly Dictionary<string, bool> labelLeft = new Dictionary<string, bool>();
        private readonly HashSet<string> metros = new HashSet<string>();
        private readonly List<MapLeg> legs = new List<MapLeg>();
        private readonly List<Vector2[]> land = new List<Vector2[]>();
        private Rect home;          // map units shown at rest (the rail network)
        private Rect view;          // map units shown now
        private Rect viewTarget;    // eased towards
        private readonly VisualElement labelLayer;
        private readonly Dictionary<string, Label> labels = new Dictionary<string, Label>();

        // picking
        public string From, To;
        private readonly HashSet<string> pathPairs = new HashSet<string>();
        private readonly HashSet<string> pathHubs = new HashSet<string>();

        // progress
        private readonly List<(string from, string to, LegState state)> tripLegs = new List<(string, string, LegState)>();
        private int markerLeg = -1;
        private float markerT, markerFrom, markerTo, markerStart, markerSeconds;
        private bool showMarker;

        public bool ShowDriven = true;
        public bool Interactive = true;
        /// <summary>Tapped: the hubs within reach of the finger (nearest first) and the tap point in panel space.</summary>
        public event Action<List<string>, Vector2> HubTapped;

        public IndiaMapView()
        {
            AddToClassList("tt-map");
            pickingMode = PickingMode.Position;
            style.overflow = Overflow.Hidden;
            labelLayer = new VisualElement { pickingMode = PickingMode.Ignore };
            labelLayer.AddToClassList("tt-map__labels");
            labelLayer.style.position = Position.Absolute;
            labelLayer.style.left = 0; labelLayer.style.top = 0; labelLayer.style.right = 0; labelLayer.style.bottom = 0;
            Add(labelLayer);
            LoadData();
            generateVisualContent += Draw;
            RegisterCallback<GeometryChangedEvent>(_ => PlaceLabels());
            RegisterCallback<PointerDownEvent>(OnDown);
            RegisterCallback<PointerMoveEvent>(OnMove);
            RegisterCallback<PointerUpEvent>(OnUp);
            RegisterCallback<PointerCancelEvent>(e => pointers.Remove(e.pointerId));
            RegisterCallback<WheelEvent>(OnWheel);
            schedule.Execute(Tick).Every(16);
        }

        // ───────────────────────── data

        private void LoadData()
        {
            var map = IndiaNetwork.Map;
            if (map == null) return;
            float minX = float.MaxValue, minY = float.MaxValue, maxX = float.MinValue, maxY = float.MinValue;
            foreach (var h in map.hubs)
            {
                var p = new Vector2(h.x, h.y);
                hubs[h.code] = p;
                labelLeft[h.code] = h.labelLeft;
                minX = Mathf.Min(minX, p.x); maxX = Mathf.Max(maxX, p.x);
                minY = Mathf.Min(minY, p.y); maxY = Mathf.Max(maxY, p.y);
            }
            foreach (var h in IndiaNetwork.AllHubs()) if (h.metro) metros.Add(h.code);
            foreach (var c in IndiaNetwork.AllCorridors())
            {
                var col = TitleColors.Hex(c.color, TitleColors.Saffron);
                if (c.legs == null) continue;
                foreach (var l in c.legs)
                    if (hubs.TryGetValue(l.from, out var a) && hubs.TryGetValue(l.to, out var b))
                        legs.Add(new MapLeg { from = l.from, to = l.to, a = a, b = b, color = col });
            }
            AddPath(map.mainlandPath);
            if (map.islandsPaths != null) foreach (var p in map.islandsPaths) AddPath(p);
            // the rail network with room for labels (the web's "Rail Core" window is about this)
            home = Rect.MinMaxRect(minX - 175f, minY - 30f, maxX + 140f, maxY + 30f); // room for the names (Mumbai's sit left)
            view = viewTarget = home;
        }

        /// <summary>The web outline paths are "M x,y L x,y … Z" (mapLayout toSvgPath).</summary>
        private void AddPath(string d)
        {
            if (string.IsNullOrEmpty(d)) return;
            var pts = new List<Vector2>();
            foreach (var tok in d.Split(new[] { 'M', 'L', 'Z', ' ' }, StringSplitOptions.RemoveEmptyEntries))
            {
                var xy = tok.Split(',');
                if (xy.Length == 2 &&
                    float.TryParse(xy[0], NumberStyles.Float, CultureInfo.InvariantCulture, out float x) &&
                    float.TryParse(xy[1], NumberStyles.Float, CultureInfo.InvariantCulture, out float y))
                    pts.Add(new Vector2(x, y));
            }
            if (pts.Count >= 3) land.Add(pts.ToArray());
        }

        public static string Pair(string a, string b) => string.CompareOrdinal(a, b) < 0 ? a + "|" + b : b + "|" + a;

        // ───────────────────────── state

        /// <summary>Picking mode: From/To rings and the planned path (null trip = no path).</summary>
        public void SetPick(string from, string to, PlannedTrip trip)
        {
            From = from; To = to;
            pathPairs.Clear(); pathHubs.Clear();
            tripLegs.Clear();
            showMarker = false;
            if (trip != null)
                foreach (var l in trip.legs) { pathPairs.Add(Pair(l.fromHub, l.toHub)); pathHubs.Add(l.fromHub); pathHubs.Add(l.toHub); }
            Refresh();
        }

        /// <summary>Progress mode: the trip's legs with their state, and (marker) a train gliding along leg `leg`
        /// from fraction `t0` to `t1` over `seconds`.</summary>
        public void SetProgress(PlannedTrip trip, Func<int, LegState> stateOf, int leg, float t0, float t1, float seconds)
        {
            pathPairs.Clear(); pathHubs.Clear(); tripLegs.Clear();
            From = trip?.fromHub; To = trip?.toHub;
            if (trip != null)
                for (int i = 0; i < trip.legs.Count; i++)
                {
                    var l = trip.legs[i];
                    tripLegs.Add((l.fromHub, l.toHub, stateOf(i)));
                    pathHubs.Add(l.fromHub); pathHubs.Add(l.toHub);
                }
            markerLeg = leg;
            markerFrom = t0; markerTo = t1; markerSeconds = Mathf.Max(0.01f, seconds);
            markerStart = Time.realtimeSinceStartup;
            markerT = t0;
            showMarker = trip != null && leg >= 0 && leg < trip.legs.Count;
            Refresh();
        }

        public void Refresh()
        {
            MarkDirtyRepaint();
            PlaceLabels();
        }

        // ───────────────────────── view

        /// <summary>Back to the whole network.</summary>
        public void ResetView(bool instant = false) => SetView(home, instant);

        /// <summary>Frame these hubs (with room for their names).</summary>
        public void FitTo(IEnumerable<string> codes, bool instant = false, float pad = 70f)
        {
            float minX = float.MaxValue, minY = float.MaxValue, maxX = float.MinValue, maxY = float.MinValue;
            int n = 0;
            foreach (var c in codes)
                if (c != null && hubs.TryGetValue(c, out var p))
                {
                    n++;
                    minX = Mathf.Min(minX, p.x); maxX = Mathf.Max(maxX, p.x);
                    minY = Mathf.Min(minY, p.y); maxY = Mathf.Max(maxY, p.y);
                }
            if (n == 0) { ResetView(instant); return; }
            var r = Rect.MinMaxRect(minX - pad, minY - pad * 0.7f, maxX + pad, maxY + pad * 0.7f);
            // never closer than ~1/3 of the network, so a short trip still shows where in India it is
            float minW = home.width * 0.36f;
            if (r.width < minW) r = new Rect(r.center.x - minW / 2f, r.y, minW, r.height);
            float minH = home.height * 0.36f;
            if (r.height < minH) r = new Rect(r.x, r.center.y - minH / 2f, r.width, minH);
            SetView(r, instant);
        }

        public void Zoom(float factor, Vector2? focusLocal = null)
        {
            var c = focusLocal.HasValue ? ToMap(focusLocal.Value) : viewTarget.center;
            float w = Mathf.Clamp(viewTarget.width / factor, home.width * 0.18f, home.width * 1.25f);
            float k = w / viewTarget.width;
            var r = new Rect(c.x - (c.x - viewTarget.x) * k, c.y - (c.y - viewTarget.y) * k, viewTarget.width * k, viewTarget.height * k);
            SetView(r, false);
        }

        private void SetView(Rect r, bool instant)
        {
            viewTarget = Clamp(r);
            if (instant) { view = viewTarget; Refresh(); }
        }

        private Rect Clamp(Rect r)
        {
            // keep the middle of the view over the network
            var c = r.center;
            c.x = Mathf.Clamp(c.x, home.xMin, home.xMax);
            c.y = Mathf.Clamp(c.y, home.yMin, home.yMax);
            return new Rect(c.x - r.width / 2f, c.y - r.height / 2f, r.width, r.height);
        }

        /// <summary>Zoom compared with the whole network (1 = at rest).</summary>
        public float ZoomLevel => home.width / Mathf.Max(1f, Fitted(view).width);

        // the view rect stretched to the element's aspect (so the whole requested rect is visible)
        private Rect Fitted(Rect v)
        {
            var cr = contentRect;
            if (cr.width <= 0f || cr.height <= 0f) return v;
            float aspect = cr.width / cr.height;
            if (v.width / v.height < aspect) { float w = v.height * aspect; return new Rect(v.center.x - w / 2f, v.y, w, v.height); }
            float h = v.width / aspect;
            return new Rect(v.x, v.center.y - h / 2f, v.width, h);
        }

        private float Scale => contentRect.width / Mathf.Max(1f, Fitted(view).width);

        public Vector2 ToLocal(Vector2 m)
        {
            var f = Fitted(view);
            float k = Scale;
            return new Vector2((m.x - f.x) * k, (m.y - f.y) * k);
        }

        public Vector2 ToMap(Vector2 local)
        {
            var f = Fitted(view);
            float k = Scale;
            return new Vector2(f.x + local.x / k, f.y + local.y / k);
        }

        public bool TryHubLocal(string code, out Vector2 local)
        {
            local = default;
            if (code == null || !hubs.TryGetValue(code, out var m)) return false;
            local = ToLocal(m);
            return true;
        }

        private void Tick()
        {
            bool dirty = false;
            if (view != viewTarget)
            {
                float k = 0.22f;
                Rect Lerp(Rect a, Rect b) => new Rect(Mathf.Lerp(a.x, b.x, k), Mathf.Lerp(a.y, b.y, k), Mathf.Lerp(a.width, b.width, k), Mathf.Lerp(a.height, b.height, k));
                view = Lerp(view, viewTarget);
                if (Mathf.Abs(view.x - viewTarget.x) < 0.3f && Mathf.Abs(view.y - viewTarget.y) < 0.3f && Mathf.Abs(view.width - viewTarget.width) < 0.3f)
                    view = viewTarget;
                dirty = true;
            }
            if (showMarker)
            {
                float u = Mathf.Clamp01((Time.realtimeSinceStartup - markerStart) / markerSeconds);
                u = u * u * (3f - 2f * u);
                float t = Mathf.Lerp(markerFrom, markerTo, u);
                if (!Mathf.Approximately(t, markerT)) { markerT = t; MarkDirtyRepaint(); }
                // a slow pulse on the train dot
                MarkDirtyRepaint();
            }
            if (dirty) Refresh();
            else if (From != null || To != null) MarkDirtyRepaint(); // the From/To rings pulse
        }

        // ───────────────────────── drawing

        private void Draw(MeshGenerationContext mgc)
        {
            var p = mgc.painter2D;
            var cr = contentRect;
            if (cr.width <= 0f) return;
            float k = Scale;
            float px = Mathf.Clamp(k / 0.5f, 0.75f, 1.8f); // line widths grow a little when zoomed in

            // land
            p.fillColor = TitleColors.Land;
            p.strokeColor = TitleColors.LandEdge;
            p.lineWidth = 1.4f;
            p.lineJoin = LineJoin.Round;
            foreach (var poly in land)
            {
                p.BeginPath();
                p.MoveTo(ToLocal(poly[0]));
                for (int i = 1; i < poly.Length; i++) p.LineTo(ToLocal(poly[i]));
                p.ClosePath();
                p.Fill(FillRule.OddEven);
                p.Stroke();
            }

            p.lineCap = LineCap.Round;
            bool progress = tripLegs.Count > 0;

            // every corridor leg: glow then line (dimmed under a trip in progress mode)
            foreach (var l in legs)
            {
                var a = ToLocal(l.a); var b = ToLocal(l.b);
                bool onPath = pathPairs.Contains(Pair(l.from, l.to));
                if (ShowDriven && !onPath && !progress && NetworkPersistence.DrivenEither(l.from, l.to))
                {
                    p.strokeColor = HudColors.WithAlpha(TitleColors.Green, 0.35f);
                    p.lineWidth = 7.5f * px;
                    HudDraw.Line(p, a, b);
                }
                float dim = progress ? 0.35f : pathPairs.Count > 0 && !onPath ? 0.55f : 1f;
                p.strokeColor = HudColors.WithAlpha(l.color, 0.16f * dim);
                p.lineWidth = 8f * px;
                HudDraw.Line(p, a, b);
                p.strokeColor = HudColors.WithAlpha(l.color, 0.85f * dim);
                p.lineWidth = 2.6f * px;
                HudDraw.Line(p, a, b);
            }

            // the planned path: white glow + bright corridor colour
            if (!progress && pathPairs.Count > 0)
            {
                foreach (var l in legs)
                {
                    if (!pathPairs.Contains(Pair(l.from, l.to))) continue;
                    var a = ToLocal(l.a); var b = ToLocal(l.b);
                    p.strokeColor = new Color(1f, 1f, 1f, 0.22f);
                    p.lineWidth = 11f * px;
                    HudDraw.Line(p, a, b);
                    p.strokeColor = new Color(1f, 1f, 1f, 0.92f);
                    p.lineWidth = 4.6f * px;
                    HudDraw.Line(p, a, b);
                    p.strokeColor = l.color;
                    p.lineWidth = 2.2f * px;
                    HudDraw.Line(p, a, b);
                }
            }

            // progress: the trip's legs by state
            if (progress)
            {
                for (int i = 0; i < tripLegs.Count; i++)
                {
                    var (f, t, st) = tripLegs[i];
                    if (!hubs.TryGetValue(f, out var ma) || !hubs.TryGetValue(t, out var mb)) continue;
                    var a = ToLocal(ma); var b = ToLocal(mb);
                    Color c = st switch
                    {
                        LegState.Driven => TitleColors.Green,
                        LegState.Ridden => new Color(0.72f, 0.78f, 0.86f, 0.75f),
                        LegState.Next => TitleColors.Saffron,
                        _ => new Color(1f, 1f, 1f, 0.55f),
                    };
                    p.strokeColor = HudColors.WithAlpha(c, 0.22f);
                    p.lineWidth = 11f * px;
                    HudDraw.Line(p, a, b);
                    p.strokeColor = c;
                    p.lineWidth = (st == LegState.Later ? 2.6f : 4.4f) * px;
                    HudDraw.Line(p, a, b);
                }
            }

            // hubs
            var ink = new Color(0.04f, 0.055f, 0.08f, 1f);
            foreach (var kv in hubs)
            {
                var c = ToLocal(kv.Value);
                if (c.x < -20f || c.y < -20f || c.x > cr.width + 20f || c.y > cr.height + 20f) continue;
                string code = kv.Key;
                bool isFrom = code == From, isTo = code == To;
                bool big = metros.Contains(code) || isFrom || isTo;
                float r = (big ? 5.4f : 3.6f) * Mathf.Clamp(px, 0.9f, 1.4f);
                Color fill = isFrom ? TitleColors.Green : isTo ? TitleColors.Saffron
                    : pathHubs.Contains(code) ? new Color(0.85f, 0.93f, 1f, 1f) : new Color(0.93f, 0.95f, 0.97f, 0.92f);
                if (isFrom || isTo)
                {
                    float pulse = 0.5f + 0.5f * Mathf.Sin(Time.realtimeSinceStartup * 3f);
                    p.strokeColor = HudColors.WithAlpha(fill, 0.35f + 0.3f * pulse);
                    p.lineWidth = 2.2f;
                    p.BeginPath(); p.Arc(c, r + 5f + pulse * 1.5f, Angle.Degrees(0f), Angle.Degrees(360f)); p.ClosePath(); p.Stroke();
                }
                HudDraw.FillCircle(p, c, r + 1.6f, ink);
                HudDraw.FillCircle(p, c, r, fill);
            }

            // the train marker
            if (showMarker && markerLeg >= 0 && markerLeg < tripLegs.Count)
            {
                var (f, t, _) = tripLegs[markerLeg];
                if (hubs.TryGetValue(f, out var ma) && hubs.TryGetValue(t, out var mb))
                {
                    var c = ToLocal(Vector2.Lerp(ma, mb, markerT));
                    float pulse = 0.5f + 0.5f * Mathf.Sin(Time.realtimeSinceStartup * 4f);
                    HudDraw.FillCircle(p, c, 11f + 3f * pulse, HudColors.WithAlpha(TitleColors.Saffron, 0.18f));
                    HudDraw.FillCircle(p, c, 7.5f, ink);
                    HudDraw.FillCircle(p, c, 5.8f, TitleColors.Saffron);
                    HudDraw.FillCircle(p, c, 2.2f, ink);
                }
            }
        }

        // ───────────────────────── labels

        /// <summary>Hubs that always get a name (the interlude's "you are here" and the next stop).</summary>
        public readonly HashSet<string> Emphasis = new HashSet<string>();

        private readonly List<Rect> placed = new List<Rect>();
        private readonly List<(string code, int prio)> candidates = new List<(string, int)>();

        /// <summary>Names beside the dots, most important first; a name that would overlap one already placed tries
        /// the other side of its dot, else stays hidden (zoom in to see it).</summary>
        private void PlaceLabels()
        {
            var cr = contentRect;
            if (cr.width <= 0f) return;
            float zoom = ZoomLevel;
            bool progress = tripLegs.Count > 0;
            candidates.Clear();
            foreach (var kv in hubs)
            {
                string code = kv.Key;
                int prio;
                if (code == From || code == To) prio = 0;
                else if (Emphasis.Contains(code)) prio = 1;
                else if (metros.Contains(code) && (!progress || pathHubs.Contains(code) || zoom >= 1.4f)) prio = 2;
                else if (pathHubs.Contains(code) && (!progress || zoom > 1.2f)) prio = 3;
                else if (zoom >= 1.9f) prio = 4;
                else prio = -1;
                if (prio < 0) { if (labels.TryGetValue(code, out var hide)) hide.style.display = DisplayStyle.None; continue; }
                candidates.Add((code, prio));
            }
            candidates.Sort((a, b) => a.prio != b.prio ? a.prio.CompareTo(b.prio) : string.CompareOrdinal(a.code, b.code));

            placed.Clear();
            // the dots themselves are obstacles for names (only the ones drawn on screen)
            foreach (var kv in hubs)
            {
                var c = ToLocal(kv.Value);
                placed.Add(new Rect(c.x - 4f, c.y - 4f, 8f, 8f));
            }
            int dots = placed.Count;

            foreach (var (code, prio) in candidates)
            {
                labels.TryGetValue(code, out var lab);
                var c = ToLocal(hubs[code]);
                if (c.x < -40f || c.y < -10f || c.x > cr.width + 40f || c.y > cr.height + 10f)
                {
                    if (lab != null) lab.style.display = DisplayStyle.None;
                    continue;
                }
                bool big = prio <= 2;
                string text = TitleUi.Hub(code);
                float font = code == From || code == To ? 13f : big ? 12f : 10f;
                float w = text.Length * font * 0.62f + 2f, h = font * 1.25f; // bold names run ~0.6 em a letter
                float off = big ? 10f : 8f;
                bool preferLeft = labelLeft.TryGetValue(code, out var l) && l;
                // keep names inside the map: flip when the preferred side runs off the edge
                if (!preferLeft && c.x + off + w > cr.width - 2f) preferLeft = true;
                else if (preferLeft && c.x - off - w < 2f) preferLeft = false;
                Rect Side(bool left) => left ? new Rect(c.x - off - w, c.y - h / 2f, w, h) : new Rect(c.x + off, c.y - h / 2f, w, h);
                bool Free(Rect r, bool labelsOnly)
                {
                    for (int k = labelsOnly ? dots : 0; k < placed.Count; k++)
                    {
                        if (k < dots && Vector2.Distance(placed[k].center, c) < 1f) continue; // its own dot
                        if (placed[k].Overlaps(r)) return false;
                    }
                    return true;
                }
                bool Inside(Rect r) => r.xMin >= 0f && r.xMax <= cr.width;
                bool left = preferLeft;
                var rect = Side(left);
                if (!Free(rect, false))
                {
                    var other = Side(!left);
                    if (Inside(other) && Free(other, false)) { left = !left; rect = other; }
                    else if (prio > 2) { if (lab != null) lab.style.display = DisplayStyle.None; continue; }
                    // ends, "you are here" and the big cities always get a name: any side clear of other names
                    else if (!Free(rect, true) || !Inside(rect))
                    {
                        if (Inside(other) && Free(other, true)) { left = !left; rect = other; }
                        else if (!Free(rect, true)) { if (lab != null) lab.style.display = DisplayStyle.None; continue; }
                    }
                }
                placed.Add(rect);

                if (lab == null)
                {
                    lab = UiKit.Text(text, "tt-map__label", labelLayer);
                    lab.style.position = Position.Absolute;
                    labels[code] = lab;
                }
                lab.style.display = DisplayStyle.Flex;
                lab.EnableInClassList("tt-map__label--big", big);
                lab.EnableInClassList("tt-map__label--from", code == From);
                lab.EnableInClassList("tt-map__label--to", code == To);
                lab.EnableInClassList("tt-map__label--here", Emphasis.Contains(code) && code != From && code != To);
                lab.style.top = c.y;
                lab.style.translate = new Translate(0, Length.Percent(-50));
                if (left)
                {
                    lab.style.left = StyleKeyword.Auto;
                    lab.style.right = cr.width - (c.x - off);
                }
                else
                {
                    lab.style.right = StyleKeyword.Auto;
                    lab.style.left = c.x + off;
                }
            }
        }

        private bool IsTripEnd(string code) => code == From || code == To;

        // ───────────────────────── touch

        private readonly Dictionary<int, Vector2> pointers = new Dictionary<int, Vector2>();
        private Vector2 downPos;
        private bool moved;
        private float pinchDist;
        private const float TapSlop = 9f;
        private const float Reach = 26f; // finger reach in panel units (~dp)

        private void OnDown(PointerDownEvent e)
        {
            if (!Interactive) return;
            pointers[e.pointerId] = e.localPosition;
            if (pointers.Count == 1) { downPos = e.localPosition; moved = false; }
            if (pointers.Count == 2) { pinchDist = PinchDistance(); moved = true; }
            this.CapturePointer(e.pointerId);
            e.StopPropagation();
        }

        private float PinchDistance()
        {
            var it = pointers.Values.GetEnumerator();
            it.MoveNext(); var a = it.Current; it.MoveNext(); var b = it.Current;
            return Vector2.Distance(a, b);
        }

        private Vector2 PinchCentre()
        {
            var sum = Vector2.zero;
            foreach (var v in pointers.Values) sum += v;
            return sum / Mathf.Max(1, pointers.Count);
        }

        private void OnMove(PointerMoveEvent e)
        {
            if (!pointers.TryGetValue(e.pointerId, out var last)) return;
            Vector2 pos = e.localPosition;
            if (pointers.Count >= 2)
            {
                pointers[e.pointerId] = pos;
                float d = PinchDistance();
                if (pinchDist > 1f && d > 1f) ZoomInstant(d / pinchDist, PinchCentre());
                pinchDist = d;
                return;
            }
            pointers[e.pointerId] = pos;
            if (!moved && Vector2.Distance(pos, downPos) < TapSlop) return;
            moved = true;
            var delta = pos - last;
            float k = Scale;
            var r = viewTarget;
            r.position -= delta / Mathf.Max(0.01f, k);
            view = viewTarget = Clamp(r);
            Refresh();
        }

        private void ZoomInstant(float factor, Vector2 focusLocal)
        {
            var c = ToMap(focusLocal);
            float w = Mathf.Clamp(viewTarget.width / factor, home.width * 0.18f, home.width * 1.25f);
            float kk = w / viewTarget.width;
            var r = new Rect(c.x - (c.x - viewTarget.x) * kk, c.y - (c.y - viewTarget.y) * kk, viewTarget.width * kk, viewTarget.height * kk);
            view = viewTarget = Clamp(r);
            Refresh();
        }

        private void OnUp(PointerUpEvent e)
        {
            if (!pointers.Remove(e.pointerId)) return;
            if (this.HasPointerCapture(e.pointerId)) this.ReleasePointer(e.pointerId);
            if (pointers.Count == 0 && !moved) Tap(e.localPosition, (Vector2)e.position);
            e.StopPropagation();
        }

        private void OnWheel(WheelEvent e)
        {
            if (!Interactive) return;
            Zoom(e.delta.y < 0 ? 1.2f : 1f / 1.2f, e.localMousePosition);
            e.StopPropagation();
        }

        /// <summary>Hubs within the finger's reach of a local point, nearest first.</summary>
        public List<string> HubsNear(Vector2 local, float reach = Reach)
        {
            var found = new List<(string, float)>();
            foreach (var kv in hubs)
            {
                float d = Vector2.Distance(ToLocal(kv.Value), local);
                if (d <= reach) found.Add((kv.Key, d));
            }
            found.Sort((x, y) => x.Item2.CompareTo(y.Item2));
            var list = new List<string>(found.Count);
            foreach (var f in found) list.Add(f.Item1);
            return list;
        }

        /// <summary>Distance (panel units) from a local point to a hub.</summary>
        public float DistanceTo(string code, Vector2 local) =>
            hubs.TryGetValue(code, out var m) ? Vector2.Distance(ToLocal(m), local) : float.MaxValue;

        private void Tap(Vector2 local, Vector2 panelPos)
        {
            var near = HubsNear(local);
            if (near.Count == 0) return;
            HubTapped?.Invoke(near, panelPos);
        }

        /// <summary>Self-test: a tap at a hub's position (offset in panel units).</summary>
        public void SimulateTapAt(string code, Vector2 offset)
        {
            if (!TryHubLocal(code, out var local)) return;
            local += offset;
            Tap(local, this.LocalToWorld(local));
        }
    }
}
