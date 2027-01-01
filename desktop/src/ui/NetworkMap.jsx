// Bharat Network interactive India Rail Atlas (SVG):
// - Real India mainland & islands SVG projection sharing coordinates with hubXY()
// - Wheel-to-cursor zoom, click-drag pan, India/Network/Fit-Trip view presets
// - Multi-stop connecting route builder: From -> Via(s) -> To, interactive map track chaining, and saved custom routes
// - Station hover/selection inspector + CustomSelect pickers + spacious vertical itinerary timeline
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { NETWORK } from '../game/network/indiaNetwork.js';
import { neighborsOf, planConnectingTrip } from '../game/network/planner.js';
import {
  hubXY,
  INDIA_GRATICULE,
  INDIA_ISLANDS_PATHS,
  INDIA_MAINLAND_PATH,
  INDIA_VIEWBOX,
  LABEL_LEFT,
  NETWORK_VIEWBOX,
  projectLatLon,
} from '../game/network/mapLayout.js';
import { formatClock } from '../game/network/trip.js';
import { trips, driveNetworkLeg, skipNetworkLeg } from '../game/state/gameStore.js';
import { isTauri } from '../desktop/tauriBridge.js';
import CustomSelect from './CustomSelect.jsx';
import { IconPlay } from './HudIcons.jsx';

const hubName = (code) => NETWORK.hubs[code]?.short ?? NETWORK.hubs[code]?.name ?? code;
const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, '0')} min` : `${Math.round(m)} min`);

const CORRIDOR_SHORT = {
  gt: 'Grand Trunk',
  howrah: 'Delhi–Howrah',
  eastcoast: 'East Coast',
  mumbai: 'Delhi–Mumbai',
  southwest: 'Mumbai–Bengaluru–MAS',
  nagpur: 'Mumbai–Howrah',
  odisha: 'Odisha Rajdhani',
};

function clampViewBox(vb) {
  const minW = 240;
  const maxW = INDIA_VIEWBOX.w * 1.15;
  const w = Math.max(minW, Math.min(maxW, vb.w));
  const aspect = INDIA_VIEWBOX.h / INDIA_VIEWBOX.w;
  const h = w * aspect;
  const minX = INDIA_VIEWBOX.x - w * 0.25;
  const maxX = INDIA_VIEWBOX.x + INDIA_VIEWBOX.w - w * 0.75;
  const minY = INDIA_VIEWBOX.y - h * 0.25;
  const maxY = INDIA_VIEWBOX.y + INDIA_VIEWBOX.h - h * 0.75;
  return {
    x: Math.max(minX, Math.min(maxX, vb.x)),
    y: Math.max(minY, Math.min(maxY, vb.y)),
    w,
    h,
  };
}

function fitPointsViewBox(points) {
  if (!points.length) return INDIA_VIEWBOX;
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const pad = 120;
  const spanW = Math.max(320, maxX - minX + pad * 2);
  const spanH = Math.max(320, maxY - minY + pad * 2);
  const aspect = INDIA_VIEWBOX.h / INDIA_VIEWBOX.w;
  const w = Math.max(spanW, spanH / aspect);
  const h = w * aspect;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return clampViewBox({ x: cx - w / 2, y: cy - h / 2, w, h });
}

function moveItem(arr, fromIdx, toIdx) {
  if (toIdx < 0 || toIdx >= arr.length || fromIdx === toIdx) return arr;
  const next = [...arr];
  const [item] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, item);
  // Prevent accidental adjacent duplicate stops created by swap
  const cleaned = [];
  for (const s of next) {
    if (cleaned.at(-1) !== s) cleaned.push(s);
  }
  return cleaned;
}

function svgMatrixTransform(vb) {
  const k = INDIA_VIEWBOX.w / vb.w;
  const tx = INDIA_VIEWBOX.x - k * vb.x;
  const ty = INDIA_VIEWBOX.y - k * vb.y;
  return `matrix(${k.toFixed(6)} 0 0 ${k.toFixed(6)} ${tx.toFixed(2)} ${ty.toFixed(2)})`;
}

const MID_LABEL_ZOOM = 1.55;
const ARABIAN_SEA_XY = projectLatLon(14.5, 69.5);
const BAY_OF_BENGAL_XY = projectLatLon(14.5, 86.5);
const GRAT_LAT_ROWS = INDIA_GRATICULE.lats.map((lat) => ({ lat, y: projectLatLon(lat, 70)[1] }));
const GRAT_LON_COLS = INDIA_GRATICULE.lons.map((lon) => ({ lon, x: projectLatLon(20, lon)[0] }));

const BASE_CORRIDOR_SEGMENTS = NETWORK.corridors.flatMap((c) =>
  c.legs
    .map((l) => {
      const a = hubXY(l.from);
      const b = hubXY(l.to);
      if (!a || !b) return null;
      return {
        key: `${c.id}${l.from}${l.to}`,
        from: l.from,
        to: l.to,
        pairKey: `${l.from}|${l.to}`,
        corridorId: c.id,
        color: c.color,
        x1: a[0],
        y1: a[1],
        x2: b[0],
        y2: b[1],
      };
    })
    .filter(Boolean),
);

const IndiaLandLayer = memo(function IndiaLandLayer() {
  return (
    <g className="netmap__india" aria-hidden="true">
      <path d={INDIA_MAINLAND_PATH} className="netmap__land" strokeWidth={1.9} vectorEffect="non-scaling-stroke" />
      {INDIA_ISLANDS_PATHS.map((d, i) => (
        <path key={i} d={d} className="netmap__land" strokeWidth={1.4} vectorEffect="non-scaling-stroke" />
      ))}
    </g>
  );
});

const BaseCorridorsLayer = memo(function BaseCorridorsLayer({ activeCorridor }) {
  return (
    <g className="netmap__corridors-base">
      {BASE_CORRIDOR_SEGMENTS.map((seg) => {
        const dim = activeCorridor && activeCorridor !== seg.corridorId;
        const active = activeCorridor === seg.corridorId;
        return (
          <line
            key={seg.key}
            x1={seg.x1}
            y1={seg.y1}
            x2={seg.x2}
            y2={seg.y2}
            stroke={seg.color}
            strokeWidth={active ? 4.4 : 3.0}
            vectorEffect="non-scaling-stroke"
            strokeLinecap="round"
            opacity={dim ? 0.14 : 0.72}
          />
        );
      })}
    </g>
  );
});

const GraticuleLayer = memo(function GraticuleLayer({ viewBox, scaleFactor }) {
  return (
    <g className="netmap__grid" aria-hidden="true">
      {GRAT_LAT_ROWS.map(({ lat, y }) => (
        <g key={`lat-${lat}`}>
          <line x1={INDIA_VIEWBOX.x} y1={y} x2={INDIA_VIEWBOX.x + INDIA_VIEWBOX.w} y2={y} className="netmap__grat-line" />
          <text x={viewBox.x + 12 * scaleFactor} y={y - 4 * scaleFactor} fontSize={12 * scaleFactor} className="netmap__grat-lbl num">
            {lat}°N
          </text>
        </g>
      ))}
      {GRAT_LON_COLS.map(({ lon, x }) => (
        <g key={`lon-${lon}`}>
          <line x1={x} y1={INDIA_VIEWBOX.y} x2={x} y2={INDIA_VIEWBOX.y + INDIA_VIEWBOX.h} className="netmap__grat-line" />
          <text x={x + 4 * scaleFactor} y={viewBox.y + 18 * scaleFactor} fontSize={12 * scaleFactor} className="netmap__grat-lbl num">
            {lon}°E
          </text>
        </g>
      ))}
      <text x={ARABIAN_SEA_XY[0]} y={ARABIAN_SEA_XY[1]} fontSize={16 * scaleFactor} className="netmap__sea">
        ARABIAN SEA
      </text>
      <text x={BAY_OF_BENGAL_XY[0]} y={BAY_OF_BENGAL_XY[1]} fontSize={16 * scaleFactor} className="netmap__sea">
        BAY OF BENGAL
      </text>
    </g>
  );
});

export default function NetworkMap({ onClose }) {
  const [stops, setStops] = useState(() => [NETWORK.defaultTrip?.[0] ?? 'NDLS', NETWORK.defaultTrip?.[1] ?? 'MAS']);
  const [, bump] = useState(0);
  const [highlights, setHighlights] = useState(false);

  // Interactive India Map state
  const [viewBox, setViewBoxState] = useState(() => clampViewBox({ ...INDIA_VIEWBOX }));
  const [showMidLabels, setShowMidLabels] = useState(() => INDIA_VIEWBOX.w / clampViewBox({ ...INDIA_VIEWBOX }).w >= MID_LABEL_ZOOM);
  const vbRef = useRef(viewBox); // latest view, including un-committed pan/wheel frames
  const panZoomRef = useRef(null);
  const zoomValRef = useRef(null);
  const rafRef = useRef(0);
  const wheelSettleRef = useRef(0);
  const savedTimerRef = useRef(0);

  const applyVisualTransform = useCallback((vb) => {
    if (panZoomRef.current) {
      panZoomRef.current.setAttribute('transform', svgMatrixTransform(vb));
    }
    const z = INDIA_VIEWBOX.w / vb.w;
    if (zoomValRef.current) {
      zoomValRef.current.textContent = `${z.toFixed(1)}×`;
    }
    const showMid = z >= MID_LABEL_ZOOM;
    setShowMidLabels((prev) => (prev === showMid ? prev : showMid));
  }, []);

  useLayoutEffect(() => {
    applyVisualTransform(vbRef.current);
  });

  // Clicks, presets, and drag end: commit full React state view immediately.
  const setViewBox = useCallback(
    (next) => {
      clearTimeout(wheelSettleRef.current);
      wheelSettleRef.current = 0;
      vbRef.current = next;
      applyVisualTransform(next);
      setViewBoxState(next);
    },
    [applyVisualTransform],
  );
  // Pan and wheel zoom update the SVG <g> transform matrix via ref on rAF; React state commits only on threshold crossings, wheel settle, or drag end.
  const queueViewBox = useCallback(
    (next, settleAfterWheel = false) => {
      vbRef.current = next;
      if (!rafRef.current) {
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = 0;
          applyVisualTransform(vbRef.current);
        });
      }
      if (settleAfterWheel) {
        clearTimeout(wheelSettleRef.current);
        wheelSettleRef.current = setTimeout(() => {
          wheelSettleRef.current = 0;
          setViewBoxState(vbRef.current);
        }, 150);
      }
    },
    [applyVisualTransform],
  );
  useEffect(
    () => () => {
      cancelAnimationFrame(rafRef.current);
      clearTimeout(wheelSettleRef.current);
      clearTimeout(savedTimerRef.current);
    },
    [],
  );
  const [pickMode, setPickMode] = useState('to'); // 'from' | 'via' | 'to' | 'chain'
  const [activeCorridor, setActiveCorridor] = useState(null);
  const [showGrid, setShowGrid] = useState(true);
  const [allLabels, setAllLabels] = useState(false);
  const [showDriven, setShowDriven] = useState(true);
  const [hoveredHub, setHoveredHub] = useState(null);
  const [hoveredLegIdx, setHoveredLegIdx] = useState(null);
  const [dragging, setDragging] = useState(false);

  // Right pane tabs & Saved Routes state
  const [sideTab, setSideTab] = useState('planner'); // 'planner' | 'saved'
  const [itineraryOpen, setItineraryOpen] = useState(true);
  const [routeNameDraft, setRouteNameDraft] = useState('');
  const [justSavedMsg, setJustSavedMsg] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editingName, setEditingName] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const svgWrapRef = useRef(null);
  const svgRef = useRef(null);
  const dragRef = useRef({ active: false, moved: false, startX: 0, startY: 0, startVb: null });

  const plan = useMemo(() => planConnectingTrip(NETWORK, stops), [stops]);
  const trip = trips.trip;
  const current = trips.currentLeg;
  const savedRoutes = trips.savedRoutes ?? [];

  const from = stops[0];
  const to = stops.length >= 2 ? stops.at(-1) : null;
  const viaSet = useMemo(() => new Set(stops.length > 2 ? stops.slice(1, -1) : []), [stops]);

  const tailHub = stops.at(-1);
  const chainNeighbors = useMemo(() => (pickMode === 'chain' && tailHub ? neighborsOf(NETWORK, tailHub) : []), [pickMode, tailHub]);
  const chainNeighborSet = useMemo(() => new Set(chainNeighbors.map((n) => n.code)), [chainNeighbors]);

  const zoomFactor = INDIA_VIEWBOX.w / viewBox.w;
  const scaleFactor = 1 / Math.pow(Math.max(0.8, zoomFactor), 0.58);

  const onPath = useMemo(() => {
    const set = new Set();
    plan?.legs.forEach((l) => set.add(`${l.from}|${l.to}`).add(`${l.to}|${l.from}`));
    return set;
  }, [plan]);

  const hoveredLeg = hoveredLegIdx !== null && plan?.legs[hoveredLegIdx] ? plan.legs[hoveredLegIdx] : null;

  const corridorHubs = useMemo(() => {
    if (!activeCorridor) return null;
    const c = NETWORK.corridors.find((x) => x.id === activeCorridor);
    if (!c) return null;
    const set = new Set();
    c.legs.forEach((l) => set.add(l.from).add(l.to));
    return set;
  }, [activeCorridor]);

  const hubsSorted = useMemo(() => Object.values(NETWORK.hubs).sort((a, b) => hubName(a.code).localeCompare(hubName(b.code))), []);
  const hubOptsFor = useCallback(
    (idx) => {
      const prev = idx > 0 ? stops[idx - 1] : null;
      const next = idx < stops.length - 1 ? stops[idx + 1] : null;
      return hubsSorted.map((h) => ({
        value: h.code,
        label: hubName(h.code),
        meta: h.code,
        disabled: h.code === prev || h.code === next,
      }));
    },
    [hubsSorted, stops],
  );

  const updateStopAt = useCallback((idx, code) => {
    setStops((prev) => {
      if (prev[idx] === code) return prev;
      if ((idx > 0 && prev[idx - 1] === code) || (idx < prev.length - 1 && prev[idx + 1] === code)) return prev;
      const next = [...prev];
      next[idx] = code;
      return next;
    });
    setStatusMsg(`Updated stop ${idx + 1} to ${hubName(code)}`);
  }, []);

  const insertViaStop = useCallback((code = null) => {
    setStops((prev) => {
      const insertIdx = Math.max(1, prev.length - 1);
      const before = prev[insertIdx - 1];
      const after = prev[insertIdx] ?? null;
      let chosen = code;
      if (!chosen) {
        const candidates = [
          ...neighborsOf(NETWORK, before).map((n) => n.code),
          ...hubsSorted.map((h) => h.code),
        ];
        chosen = candidates.find((c) => c !== before && c !== after && !prev.includes(c)) ?? candidates.find((c) => c !== before && c !== after);
      }
      if (!chosen || chosen === before || chosen === after) return prev;
      const next = [...prev];
      next.splice(insertIdx, 0, chosen);
      setStatusMsg(`Added Via stop ${hubName(chosen)}, now ${next.length} stops`);
      return next;
    });
  }, [hubsSorted]);

  const removeStopAt = useCallback((idx) => {
    setStops((prev) => {
      if (prev.length <= 2) return prev;
      const removed = prev[idx];
      const next = prev.filter((_, i) => i !== idx);
      const cleaned = [];
      for (const s of next) {
        if (cleaned.at(-1) !== s) cleaned.push(s);
      }
      if (cleaned.length < 2) return prev;
      setStatusMsg(`Removed ${hubName(removed)}, now ${cleaned.length} stops`);
      return cleaned;
    });
  }, []);

  const moveStop = useCallback((idx, delta) => {
    setStops((prev) => {
      const target = idx + delta;
      const next = moveItem(prev, idx, target);
      if (next.length < 2) return prev;
      setStatusMsg(`Moved ${hubName(prev[idx])} ${delta < 0 ? 'up' : 'down'} to position ${target + 1} of ${next.length}`);
      return next;
    });
  }, []);

  const reverseRoute = useCallback(() => {
    setStops((prev) => {
      if (prev.length < 2) return prev;
      const next = [...prev].reverse();
      setStatusMsg(`Reversed route: ${hubName(next[0])} to ${hubName(next.at(-1))}`);
      return next;
    });
  }, []);

  const appendChainHub = useCallback((code) => {
    setStops((prev) => {
      if (prev.at(-1) === code) return prev;
      const next = [...prev, code];
      setStatusMsg(`Chained ${hubName(code)} as stop ${next.length}`);
      return next;
    });
  }, []);

  const assignHub = useCallback(
    (code, target = pickMode) => {
      if (target === 'chain') {
        appendChainHub(code);
        return;
      }
      if (target === 'via') {
        insertViaStop(code);
        return;
      }
      setStops((prev) => {
        if (prev.length <= 1) return [prev[0], code === prev[0] ? prev[0] : code];
        if (target === 'from') {
          if (prev.length === 2 && code === prev[1]) return [code, prev[0]];
          if (code === prev[1]) return prev;
          return [code, ...prev.slice(1)];
        }
        if (prev.length === 2 && code === prev[0]) return [prev[1], code];
        if (code === prev[prev.length - 2]) return prev;
        return [...prev.slice(0, -1), code];
      });
      setStatusMsg(`Set ${target === 'from' ? 'Origin' : 'Destination'} to ${hubName(code)}`);
    },
    [pickMode, appendChainHub, insertViaStop],
  );

  const setPickModeSafe = useCallback((mode) => {
    setPickMode(mode);
    if (mode !== 'chain') {
      setStops((prev) => {
        if (prev.length >= 2) return prev;
        const first = prev[0] ?? 'NDLS';
        const fallback = neighborsOf(NETWORK, first)[0]?.code ?? 'MAS';
        return [first, fallback];
      });
    }
  }, []);

  const zoomBy = useCallback(
    (factor, clientX = null, clientY = null, fromWheel = false) => {
      const svg = svgRef.current;
      const prev = vbRef.current;
      const nextW = prev.w / factor;
      let focusX = prev.x + prev.w / 2;
      let focusY = prev.y + prev.h / 2;
      if (svg && clientX !== null && clientY !== null) {
        const ctm = svg.getScreenCTM?.();
        if (ctm && svg.createSVGPoint) {
          const pt = svg.createSVGPoint();
          pt.x = clientX;
          pt.y = clientY;
          const svgPt = pt.matrixTransform(ctm.inverse());
          const u = (svgPt.x - INDIA_VIEWBOX.x) / INDIA_VIEWBOX.w;
          const v = (svgPt.y - INDIA_VIEWBOX.y) / INDIA_VIEWBOX.h;
          focusX = prev.x + u * prev.w;
          focusY = prev.y + v * prev.h;
        } else {
          const rect = svg.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            focusX = prev.x + ((clientX - rect.left) / rect.width) * prev.w;
            focusY = prev.y + ((clientY - rect.top) / rect.height) * prev.h;
          }
        }
      }
      const clampedW = Math.max(240, Math.min(INDIA_VIEWBOX.w * 1.15, nextW));
      const ratio = clampedW / prev.w;
      const nextH = prev.h * ratio;
      const clamped = clampViewBox({
        x: focusX - (focusX - prev.x) * ratio,
        y: focusY - (focusY - prev.y) * ratio,
        w: clampedW,
        h: nextH,
      });
      if (fromWheel) queueViewBox(clamped, true);
      else setViewBox(clamped);
    },
    [queueViewBox, setViewBox],
  );

  // Non-passive wheel handler so scrolling over the India map zooms smoothly without scrolling the dialog
  useEffect(() => {
    const el = svgWrapRef.current;
    if (!el) return;
    const onWheel = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
      zoomBy(factor, e.clientX, e.clientY, true);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomBy]);

  const onMapPointerDown = (e) => {
    if (e.button !== 0) return;
    if (e.target.closest?.('.netmap__hud, .netmap__inspector')) return;
    clearTimeout(wheelSettleRef.current);
    wheelSettleRef.current = 0;
    dragRef.current = { active: true, moved: false, startX: e.clientX, startY: e.clientY, startVb: vbRef.current };
  };

  const onMapPointerMove = (e) => {
    const d = dragRef.current;
    if (!d.active || !svgRef.current) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    if (!d.moved) {
      d.moved = true;
      setDragging(true);
    }
    const ctm = svgRef.current.getScreenCTM?.();
    let spanW;
    let spanH;
    if (ctm && ctm.a > 0 && ctm.d > 0) {
      spanW = ctm.a * INDIA_VIEWBOX.w;
      spanH = ctm.d * INDIA_VIEWBOX.h;
    } else {
      const rect = svgRef.current.getBoundingClientRect();
      spanW = rect.width;
      spanH = rect.height;
    }
    if (!spanW || !spanH) return;
    const ux = (dx / spanW) * d.startVb.w;
    const uy = (dy / spanH) * d.startVb.h;
    queueViewBox(clampViewBox({ ...d.startVb, x: d.startVb.x - ux, y: d.startVb.y - uy }));
  };

  const onMapPointerUp = (e) => {
    const wasMoved = dragRef.current.moved;
    dragRef.current.active = false;
    setDragging(false);
    if (wasMoved) {
      setViewBox(vbRef.current);
    } else if (!e.target.closest?.('.network__hub, .netmap__hud, .netmap__inspector')) {
      setHoveredHub(null);
    }
  };

  const fitSelectedTrip = () => {
    const pts = (plan?.hubs ?? stops).map((c) => hubXY(c)).filter(Boolean);
    setViewBox(fitPointsViewBox(pts));
  };

  const go = (id) => {
    if (driveNetworkLeg(id)) onClose();
  };

  const hl = useMemo(() => {
    const legs = plan?.legs.filter((l) => l.highlight) ?? [];
    return { count: legs.length, minutes: legs.reduce((n, l) => n + l.minutes, 0) };
  }, [plan]);

  const drivenCount = useMemo(
    () => (plan ? plan.legs.filter((l) => trips.drivenEither(l.from, l.to)).length : 0),
    [plan],
  );

  const defaultRouteLabel = useMemo(() => stops.map((s) => hubName(s)).join(' → '), [stops]);

  const startTrip = (customPlan = plan, customHighlights = highlights, customName = routeNameDraft.trim() || null) => {
    if (!customPlan?.legs?.length) return;
    trips.start(customPlan, { highlights: customHighlights, name: customName });
    go(customPlan.legs[0].id);
  };

  const handleSaveRoute = (e) => {
    e.preventDefault();
    if (!plan) return;
    const name = routeNameDraft.trim() || defaultRouteLabel;
    trips.saveRoute({
      name,
      stops,
      realKm: plan.realKm,
      legCount: plan.legs.length,
    });
    setRouteNameDraft('');
    setJustSavedMsg(`Saved "${name}"`);
    setStatusMsg(`Saved connecting route ${name}`);
    bump((n) => n + 1);
    clearTimeout(savedTimerRef.current);
    savedTimerRef.current = setTimeout(() => setJustSavedMsg(''), 2400);
  };

  const inspected = hoveredHub ? NETWORK.hubs[hoveredHub] : null;
  const inspectedNeighbors = useMemo(() => (inspected ? neighborsOf(NETWORK, inspected.code) : []), [inspected]);

  const activeTripTitle = trip
    ? trip.name || (trip.stops?.length ? trip.stops.map((c) => hubName(c)).join(' → ') : `${hubName(trip.from)} → ${hubName(trip.to)}`)
    : null;

  return (
    <div className="network">
      <p className="visually-hidden" role="status">
        {statusMsg}
      </p>

      {trip && (
        <div className="network__trip">
          <div>
            <strong>{activeTripTitle}</strong>
            <span className="muted">
              {current
                ? ` · ${trip.highlights ? 'Highlights · ' : ''}leg ${trip.index + 1} of ${trip.legs.length}: ${hubName(current.from)} → ${hubName(current.to)} · ${formatClock(trip.clockMin)}`
                : ` · arrived · ${formatClock(trip.clockMin)}`}
            </span>
          </div>
          <div className="network__trip-actions">
            {current && (
              <>
                <button type="button" className="btn btn--primary" onClick={() => go(current.id)}>
                  Drive leg {trip.index + 1} <IconPlay size={13} />
                </button>
                <button
                  type="button"
                  className="btn"
                  title="The clock moves on; the leg is not lit up on the map"
                  onClick={() => {
                    skipNetworkLeg();
                    if (trips.currentLeg) onClose();
                    else bump((n) => n + 1);
                  }}
                >
                  Ride as passenger
                </button>
              </>
            )}
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                trips.abandon();
                bump((n) => n + 1);
              }}
            >
              {current ? 'Abandon trip' : 'Clear'}
            </button>
          </div>
        </div>
      )}

      <div className="network__grid">
        {/* Left: Interactive India SVG Map Canvas */}
        <div className="netmap">
          <div className="netmap__bar" role="toolbar" aria-label="Map view and selection controls">
            <div className="netmap__group" role="group" aria-label="Click station mode">
              <span className="netmap__lbl">Click picks:</span>
              <button
                type="button"
                className={`netmap__chip ${pickMode === 'from' ? 'is-active-green' : ''}`}
                aria-pressed={pickMode === 'from'}
                onClick={() => setPickModeSafe('from')}
              >
                From
              </button>
              <button
                type="button"
                className={`netmap__chip ${pickMode === 'via' ? 'is-active-sky' : ''}`}
                aria-pressed={pickMode === 'via'}
                onClick={() => setPickModeSafe('via')}
              >
                + Via
              </button>
              <button
                type="button"
                className={`netmap__chip ${pickMode === 'to' ? 'is-active-amber' : ''}`}
                aria-pressed={pickMode === 'to'}
                onClick={() => setPickModeSafe('to')}
              >
                To
              </button>
              <button
                type="button"
                className={`netmap__chip ${pickMode === 'chain' ? 'is-active-sky' : ''}`}
                aria-pressed={pickMode === 'chain'}
                title="Highlight direct track neighbors and click leg-by-leg on the map"
                onClick={() => setPickModeSafe(pickMode === 'chain' ? 'to' : 'chain')}
              >
                Chain
              </button>
            </div>

            <div className="netmap__group" role="group" aria-label="Map framing presets">
              <button type="button" className="netmap__chip" onClick={() => setViewBox(clampViewBox({ ...INDIA_VIEWBOX }))}>
                Full India
              </button>
              <button type="button" className="netmap__chip" onClick={() => setViewBox(clampViewBox({ ...NETWORK_VIEWBOX }))}>
                Rail Core
              </button>
              <button type="button" className="netmap__chip" onClick={fitSelectedTrip}>
                Fit Trip
              </button>
            </div>

            <div className="netmap__group" role="group" aria-label="Map layers">
              <button type="button" className={`netmap__chip ${allLabels ? 'is-on' : ''}`} aria-pressed={allLabels} onClick={() => setAllLabels((v) => !v)}>
                All Labels
              </button>
              <button type="button" className={`netmap__chip ${showGrid ? 'is-on' : ''}`} aria-pressed={showGrid} onClick={() => setShowGrid((v) => !v)}>
                Grid
              </button>
              <button type="button" className={`netmap__chip ${showDriven ? 'is-on' : ''}`} aria-pressed={showDriven} onClick={() => setShowDriven((v) => !v)}>
                Driven
              </button>
            </div>
          </div>

          <div
            ref={svgWrapRef}
            className={`netmap__stage ${dragging ? 'is-dragging' : ''}`}
            onPointerDown={onMapPointerDown}
            onPointerMove={onMapPointerMove}
            onPointerUp={onMapPointerUp}
            onPointerCancel={onMapPointerUp}
          >
            <svg
              ref={svgRef}
              className="network__map"
              viewBox={`${INDIA_VIEWBOX.x.toFixed(1)} ${INDIA_VIEWBOX.y.toFixed(1)} ${INDIA_VIEWBOX.w.toFixed(1)} ${INDIA_VIEWBOX.h.toFixed(1)}`}
              preserveAspectRatio="xMidYMid meet"
              role="img"
              aria-label="Interactive rail network map of India"
            >
              <g ref={panZoomRef} transform={svgMatrixTransform(INDIA_VIEWBOX)}>
                {/* Geographic Grid & Sea Labels */}
                {showGrid && <GraticuleLayer viewBox={viewBox} scaleFactor={scaleFactor} />}

                {/* SVG India Mainland & Island Territories */}
                <IndiaLandLayer />

                {/* Rail Corridors & Legs (memoized static base + dynamic highlights) */}
                <BaseCorridorsLayer activeCorridor={activeCorridor} />
                {(showDriven || plan?.legs?.length > 0) && (
                  <g className="netmap__corridors-overlay">
                    {BASE_CORRIDOR_SEGMENTS.map((seg) => {
                      const hot = onPath.has(seg.pairKey);
                      const isFocusedLeg =
                        hoveredLeg && ((hoveredLeg.from === seg.from && hoveredLeg.to === seg.to) || (hoveredLeg.from === seg.to && hoveredLeg.to === seg.from));
                      const driven = showDriven && trips.drivenEither(seg.from, seg.to);
                      if (!hot && !driven) return null;
                      return (
                        <g key={seg.key}>
                          {hot && (
                            <>
                              <line
                                x1={seg.x1}
                                y1={seg.y1}
                                x2={seg.x2}
                                y2={seg.y2}
                                stroke={isFocusedLeg ? '#38bdf8' : '#ffffff'}
                                strokeWidth={(isFocusedLeg ? 13 : 10) * scaleFactor}
                                strokeLinecap="round"
                                opacity={isFocusedLeg ? 0.98 : 0.9}
                                pathLength="100"
                                className="network__hot-line"
                              />
                              <line
                                x1={seg.x1}
                                y1={seg.y1}
                                x2={seg.x2}
                                y2={seg.y2}
                                stroke={seg.color}
                                strokeWidth={6 * scaleFactor}
                                strokeLinecap="round"
                              />
                            </>
                          )}
                          {driven && !hot && (
                            <line
                              x1={seg.x1}
                              y1={seg.y1}
                              x2={seg.x2}
                              y2={seg.y2}
                              stroke="#38c96b"
                              strokeWidth={7.5 * scaleFactor}
                              strokeLinecap="round"
                              opacity={0.35}
                            />
                          )}
                        </g>
                      );
                    })}
                  </g>
                )}

                {/* Interactive Chain Mode: direct candidate connections from tail hub */}
                {pickMode === 'chain' && tailHub && hubXY(tailHub) && (
                  <g className="netmap__chain-guides" aria-hidden="true">
                    {chainNeighbors.map((n) => {
                      const p1 = hubXY(tailHub);
                      const p2 = hubXY(n.code);
                      if (!p2) return null;
                      return (
                        <line
                          key={`cand-${tailHub}-${n.code}`}
                          x1={p1[0]}
                          y1={p1[1]}
                          x2={p2[0]}
                          y2={p2[1]}
                          stroke="#38bdf8"
                          strokeWidth={3.6 * scaleFactor}
                          strokeDasharray={`${8 * scaleFactor} ${6 * scaleFactor}`}
                          opacity={0.85}
                        />
                      );
                    })}
                  </g>
                )}

                {/* Railway Hubs & Interactive Nodes */}
                {Object.values(NETWORK.hubs).map((h) => {
                  const p = hubXY(h.code);
                  if (!p) return null;
                  const isFrom = h.code === from;
                  const isTo = h.code === to;
                  const isVia = viaSet.has(h.code);
                  const end = isFrom || isTo || isVia;
                  const isChainNext = pickMode === 'chain' && chainNeighborSet.has(h.code);
                  const big = h.metro || end || isChainNext;
                  const onTrip = plan?.hubs.includes(h.code) || stops.includes(h.code);
                  const onCorridor = !corridorHubs || corridorHubs.has(h.code);
                  const showLabel =
                    allLabels ||
                    big ||
                    onTrip ||
                    h.code === hoveredHub ||
                    (showMidLabels && onCorridor) ||
                    (activeCorridor && corridorHubs?.has(h.code));

                  const r = (big ? 8.5 : 5.2) * scaleFactor;
                  const fill = isFrom ? '#38c96b' : isTo ? '#f2a93b' : isVia ? '#38bdf8' : isChainNext ? '#7dd3fc' : '#f4f6f9';
                  const ringColor = isFrom ? '#38c96b' : isTo ? '#f2a93b' : isVia ? '#38bdf8' : '#38bdf8';
                  const left = LABEL_LEFT.has(h.code);
                  const offset = (big ? 13 : 10) * scaleFactor;

                  return (
                    <g
                      key={h.code}
                      role="button"
                      tabIndex={0}
                      aria-label={`${
                        pickMode === 'from' ? 'Set From' : pickMode === 'via' ? 'Add Via' : pickMode === 'chain' ? 'Chain next' : 'Set To'
                      }: ${hubName(h.code)} (${h.code})`}
                      className={`network__hub ${!onCorridor && !end && !onTrip && !isChainNext ? 'is-dim' : ''}`}
                      onPointerEnter={() => setHoveredHub(h.code)}
                      onFocus={() => setHoveredHub(h.code)}
                      onClick={(e) => {
                        if (dragRef.current.moved) return;
                        e.stopPropagation();
                        assignHub(h.code);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') assignHub(h.code);
                        if (e.key === ' ') e.preventDefault();
                      }}
                      onKeyUp={(e) => {
                        if (e.key === ' ') assignHub(h.code);
                      }}
                    >
                      <circle cx={p[0]} cy={p[1]} r={16 * scaleFactor} fill="transparent" />
                      {(end || isChainNext) && (
                        <circle
                          cx={p[0]}
                          cy={p[1]}
                          r={(end ? 14 : 12.5) * scaleFactor}
                          fill="none"
                          stroke={ringColor}
                          strokeWidth={(isChainNext && !end ? 1.8 : 2.2) * scaleFactor}
                          strokeDasharray={isChainNext && !end ? `${4 * scaleFactor} ${3 * scaleFactor}` : undefined}
                          className={end ? 'network__hub-ring' : undefined}
                        />
                      )}
                      <circle cx={p[0]} cy={p[1]} r={r} fill={fill} stroke="#0a0e14" strokeWidth={(big ? 2.8 : 2) * scaleFactor} className="network__hub-dot" />
                      {showLabel && (
                        <text
                          x={left ? p[0] - offset : p[0] + offset}
                          y={p[1] + 4.5 * scaleFactor}
                          textAnchor={left ? 'end' : 'start'}
                          fontSize={(big ? 17 : 13) * scaleFactor}
                          strokeWidth={3.8 * scaleFactor}
                          className={big ? 'network__label network__label--metro' : 'network__label'}
                        >
                          {hubName(h.code)}
                        </text>
                      )}
                      <title>
                        {h.name} ({h.code}) · {h.zone}
                        {h.elevationM != null && !h.elevationAssumed ? ` · ${Math.round(h.elevationM)} m ASL` : ''}
                      </title>
                    </g>
                  );
                })}
              </g>
            </svg>

            {/* Floating Zoom Controls (top-right inside map stage) */}
            <div className="netmap__hud" role="group" aria-label="Zoom controls">
              <button type="button" className="netmap__zbtn" aria-label="Zoom in" title="Zoom in" onClick={() => zoomBy(1.3)}>
                +
              </button>
              <span ref={zoomValRef} className="netmap__zval num">
                {zoomFactor.toFixed(1)}×
              </span>
              <button type="button" className="netmap__zbtn" aria-label="Zoom out" title="Zoom out" onClick={() => zoomBy(1 / 1.3)}>
                −
              </button>
              <button
                type="button"
                className="netmap__zbtn netmap__zbtn--reset"
                aria-label="Reset zoom to Full India"
                title="Reset zoom"
                onClick={() => setViewBox(clampViewBox({ ...INDIA_VIEWBOX }))}
              >
                ⟲
              </button>
            </div>

            {/* Station Hover / Inspector Card (bottom-left inside map stage) */}
            {inspected ? (
              <div className="netmap__inspector" aria-live="polite">
                <div className="netmap__insp-head">
                  <strong>{inspected.name}</strong>
                  <span className="num">{inspected.code}</span>
                  <button type="button" className="netmap__insp-close" aria-label="Close station info" onClick={() => setHoveredHub(null)}>
                    ×
                  </button>
                </div>
                <div className="netmap__insp-meta">
                  <span>{inspected.zone}</span>
                  <span>
                    {inspected.station?.platforms ? `${inspected.station.platforms} pf` : ''}
                    {inspected.elevationM != null && !inspected.elevationAssumed ? ` · ${Math.round(inspected.elevationM)} m` : ''}
                  </span>
                </div>
                {inspectedNeighbors.length > 0 && (
                  <p className="netmap__insp-links">
                    Links: {inspectedNeighbors.slice(0, 4).map((n) => hubName(n.code)).join(', ')}
                    {inspectedNeighbors.length > 4 ? ` +${inspectedNeighbors.length - 4}` : ''}
                  </p>
                )}
                <div className="netmap__insp-actions">
                  <button type="button" className="netmap__chip" onClick={() => assignHub(inspected.code, 'from')}>
                    Set From
                  </button>
                  <button type="button" className="netmap__chip is-active-sky" onClick={() => assignHub(inspected.code, 'via')}>
                    + Add Via
                  </button>
                  <button type="button" className="netmap__chip" onClick={() => assignHub(inspected.code, 'to')}>
                    Set To
                  </button>
                  <button
                    type="button"
                    className="netmap__chip"
                    onClick={() => {
                      const pt = hubXY(inspected.code);
                      if (pt) setViewBox(fitPointsViewBox([pt]));
                    }}
                  >
                    Zoom
                  </button>
                </div>
              </div>
            ) : (
              <div className="netmap__hint">
                {pickMode === 'chain'
                  ? `Chain mode · click dashed stations to extend after ${hubName(tailHub)}`
                  : pickMode === 'via'
                    ? 'Click any hub on India map to add a connecting Via stop'
                    : `Scroll to zoom · Drag to pan · Click station to set ${pickMode === 'from' ? 'From' : 'To'}`}
              </div>
            )}
          </div>

          {/* Interactive Corridor Filter Legend */}
          <div className="netmap__corridors" role="group" aria-label="Filter railway corridors">
            <button type="button" className={`netmap__corr ${activeCorridor === null ? 'is-active' : ''}`} onClick={() => setActiveCorridor(null)}>
              All Lines ({NETWORK.corridors.length})
            </button>
            {NETWORK.corridors.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`netmap__corr ${activeCorridor === c.id ? 'is-active' : ''}`}
                aria-pressed={activeCorridor === c.id}
                onClick={() => setActiveCorridor((cur) => (cur === c.id ? null : c.id))}
              >
                <i style={{ background: c.color }} aria-hidden="true" />
                <span>{CORRIDOR_SHORT[c.id] ?? c.name}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Right Column: Spacious Planner + Multi-Via / Chain Builder + Saved Routes */}
        <div className="network__side">
          <div className="nettabs" role="tablist" aria-label="Planner views">
            <button
              type="button"
              role="tab"
              aria-selected={sideTab === 'planner'}
              className={`nettabs__btn ${sideTab === 'planner' ? 'is-active' : ''}`}
              onClick={() => setSideTab('planner')}
            >
              <span>Route Planner</span>
              {stops.length > 2 && <span className="nettabs__badge num">{stops.length} stops</span>}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={sideTab === 'saved'}
              className={`nettabs__btn ${sideTab === 'saved' ? 'is-active' : ''}`}
              onClick={() => setSideTab('saved')}
            >
              <span>Saved Routes</span>
              <span className="nettabs__badge num">{savedRoutes.length}</span>
            </button>
          </div>

          {sideTab === 'planner' ? (
            <>
              {/* Structured Route Waypoints Card (From / Via 1..N / To) */}
              <section className="netstops" aria-label="Route stops and connections">
                <header className="netstops__head">
                  <span className="netstops__title">{stops.length > 2 ? `Connecting Route · ${stops.length} Stops` : 'Route Endpoints'}</span>
                  <div className="netstops__head-btns">
                    <button
                      type="button"
                      className="netmap__chip"
                      title="Reverse entire route order"
                      disabled={stops.length < 2}
                      onClick={reverseRoute}
                    >
                      ⇄ Reverse
                    </button>
                    {stops.length > 2 && (
                      <button
                        type="button"
                        className="netmap__chip"
                        title="Keep only From and To"
                        onClick={() => {
                          setStops((prev) => {
                            const dest =
                              prev.at(-1) !== prev[0]
                                ? prev.at(-1)
                                : prev[1] !== prev[0]
                                  ? prev[1]
                                  : neighborsOf(NETWORK, prev[0])[0]?.code ?? 'MAS';
                            return [prev[0], dest];
                          });
                          setStatusMsg('Cleared intermediate Via stops');
                        }}
                      >
                        Clear Vias
                      </button>
                    )}
                  </div>
                </header>

                <div className="netstops__list">
                  {stops.map((code, idx) => {
                    const isOrigin = idx === 0;
                    const isDest = idx === stops.length - 1 && stops.length >= 2;
                    const badgeLabel = isOrigin ? 'FROM' : isDest ? 'TO' : `VIA ${idx}`;
                    const accent = isOrigin ? '#38c96b' : isDest ? '#f2a93b' : '#38bdf8';
                    const roleTone = isOrigin ? 'is-from' : isDest ? 'is-to' : 'is-via';

                    return (
                      <div key={`stop-slot-${idx}`} className="netstops__row">
                        <span className={`netstops__badge ${roleTone}`}>{badgeLabel}</span>
                        <div className="netstops__select">
                          <CustomSelect
                            ariaLabel={`${badgeLabel} station`}
                            value={code}
                            options={hubOptsFor(idx)}
                            accent={accent}
                            onChange={(val) => updateStopAt(idx, val)}
                          />
                        </div>
                        {stops.length > 2 && (
                          <div className="netstops__row-acts">
                            <button
                              type="button"
                              className="netstops__icon-btn"
                              aria-label={`Move ${hubName(code)} up`}
                              disabled={idx === 0}
                              onClick={() => moveStop(idx, -1)}
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              className="netstops__icon-btn"
                              aria-label={`Move ${hubName(code)} down`}
                              disabled={idx === stops.length - 1}
                              onClick={() => moveStop(idx, 1)}
                            >
                              ↓
                            </button>
                            <button
                              type="button"
                              className="netstops__icon-btn netstops__icon-btn--del"
                              aria-label={`Remove stop ${hubName(code)}`}
                              onClick={() => removeStopAt(idx)}
                            >
                              ×
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="netstops__actions">
                  <button type="button" className="btn netstops__add-btn" onClick={() => insertViaStop(null)}>
                    + Add Via Stop
                  </button>
                  <button
                    type="button"
                    className={`btn netstops__chain-btn ${pickMode === 'chain' ? 'is-active' : ''}`}
                    aria-pressed={pickMode === 'chain'}
                    onClick={() => setPickModeSafe(pickMode === 'chain' ? 'to' : 'chain')}
                  >
                    {pickMode === 'chain' ? '✓ Chaining on Map' : 'Chain Leg-by-Leg'}
                  </button>
                  {pickMode === 'chain' && (
                    <button
                      type="button"
                      className="btn netstops__fresh-btn"
                      title="Start a brand new chain keeping only Origin"
                      onClick={() => {
                        setStops((prev) => [prev[0]]);
                        setStatusMsg(`Started fresh chain from ${hubName(stops[0])}`);
                      }}
                    >
                      Fresh Chain
                    </button>
                  )}
                </div>

                {/* Chain Mode Quick Next Connected Stations Bar */}
                {pickMode === 'chain' && tailHub && (
                  <div className="netstops__next" aria-label={`Next connected stations from ${hubName(tailHub)}`}>
                    <div className="netstops__next-head">
                      <span>Next after {hubName(tailHub)}:</span>
                      {stops.length > 1 && (
                        <button
                          type="button"
                          className="netmap__chip"
                          onClick={() => {
                            setStops((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
                            setStatusMsg('Undid last chained station');
                          }}
                        >
                          Undo hop
                        </button>
                      )}
                    </div>
                    <div className="netstops__next-chips">
                      {chainNeighbors.map((n) => (
                        <button key={`next-${n.code}`} type="button" className="netmap__chip is-active-sky" onClick={() => appendChainHub(n.code)}>
                          + {hubName(n.code)} <small className="num">{Math.round(n.realKm)} km</small>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </section>

              {plan ? (
                <>
                  {/* Spacious Summary & Save Route Bar */}
                  <section className="netsum" aria-label="Trip summary and save">
                    <div className="netsum__metrics">
                      <div className="netsum__stat">
                        <strong className="num">{plan.realKm.toLocaleString('en-IN')} km</strong>
                        <span>real distance</span>
                      </div>
                      <div className="netsum__stat">
                        <strong className="num">{plan.legs.length}</strong>
                        <span>{plan.legs.length === 1 ? 'leg' : 'legs'}</span>
                      </div>
                      <div className="netsum__stat">
                        <strong className="num">~{fmtMin(plan.minutes)}</strong>
                        <span>driving time</span>
                      </div>
                    </div>

                    <form className="netsum__save" onSubmit={handleSaveRoute}>
                      <input
                        type="text"
                        className="netsum__input"
                        aria-label="Name for saving this connecting route"
                        placeholder={defaultRouteLabel}
                        maxLength={60}
                        value={routeNameDraft}
                        onChange={(e) => setRouteNameDraft(e.target.value)}
                      />
                      <button type="submit" className="btn netsum__save-btn">
                        {justSavedMsg ? 'Saved ✓' : 'Save route'}
                      </button>
                    </form>
                  </section>

                  {/* Collapsible Vertical Leg Timeline */}
                  <div className="netitinerary">
                    <button
                      type="button"
                      className="netitinerary__head netitinerary__toggle"
                      aria-expanded={itineraryOpen}
                      onClick={() => setItineraryOpen((o) => !o)}
                    >
                      <span>
                        <span className={`netitinerary__chev ${itineraryOpen ? 'is-open' : ''}`} aria-hidden="true">▸</span>{' '}
                        ITINERARY · {plan.legs.length} LEGS
                      </span>
                      <span className="num muted">
                        {drivenCount}/{plan.legs.length} driven
                      </span>
                    </button>
                    {itineraryOpen && (
                      <ol className="network__legs">
                        {plan.legs.map((l, legIdx) => (
                          <Fragment key={`${l.id}-${legIdx}`}>
                            {l.viaHub && (
                              <li className="network__leg-transfer" aria-hidden="true">
                                <span>Connect at {hubName(l.viaHub)}</span>
                              </li>
                            )}
                            <li
                              className={[
                                'network__leg-item',
                                trips.drivenEither(l.from, l.to) && 'is-driven',
                                highlights && !l.highlight && 'is-ridden',
                              ]
                                .filter(Boolean)
                                .join(' ')}
                              title={l.highlight ?? (highlights ? 'Ridden as a passenger' : undefined)}
                              onMouseEnter={() => setHoveredLegIdx(legIdx)}
                              onMouseLeave={() => setHoveredLegIdx(null)}
                            >
                              <span
                                className={`network__leg-node ${
                                  legIdx === 0 ? 'is-origin' : legIdx === plan.legs.length - 1 ? 'is-dest' : l.viaHub ? 'is-via' : ''
                                }`}
                                aria-hidden="true"
                              />
                              <div className="network__leg-main">
                                <span className="network__leg-name">
                                  {hubName(l.from)} → {hubName(l.to)}
                                  {l.viaHub && <span className="netitinerary__via-badge">VIA</span>}
                                  {l.highlight && (
                                    <span className="network__star" aria-label={`Highlight: ${l.highlight}`}>
                                      {' '}
                                      ★
                                    </span>
                                  )}
                                </span>
                                {l.highlight && <span className="network__leg-note">{l.highlight}</span>}
                              </div>
                              <span className="network__leg-meta muted num">
                                {Math.round(l.realKm)} km · ~{l.minutes}m
                              </span>
                            </li>
                          </Fragment>
                        ))}
                      </ol>
                    )}
                  </div>

                  {hl.count < plan.legs.length && (
                    <label
                      className="network__highlights"
                      htmlFor="net-highlights"
                      title="Drive the ★ legs (ghats, tunnels, bridges over 1 km, connecting junctions, leaving and arriving); ride the others as a passenger"
                    >
                      <input id="net-highlights" type="checkbox" checked={highlights} onChange={(e) => setHighlights(e.target.checked)} />
                      <span>
                        <strong>Highlights only</strong>
                        <span className="muted">
                          {' '}
                          · {hl.count} ★ legs, ~{fmtMin(hl.minutes)}
                        </span>
                      </span>
                    </label>
                  )}

                  <button type="button" className="btn btn--primary btn--start" onClick={() => startTrip()}>
                    {trip ? 'Start this trip instead' : stops.length > 2 ? 'Start connecting trip' : 'Start trip'} <IconPlay size={14} />
                  </button>

                  <p className="modal__note modal__note--compact">
                    Starts at <strong>Leg 1 ({hubName(plan.legs[0].from)} → {hubName(plan.legs[0].to)})</strong> · ~1:10 real lines · saved locally.
                  </p>
                </>
              ) : (
                <div className="network__empty-plan">
                  <p>
                    Pick at least two hubs (currently at <strong>{hubName(stops[0])}</strong>) — click a dashed station on the India map or one of the{' '}
                    <strong>Next after</strong> chips above to start building your connecting route.
                  </p>
                </div>
              )}
            </>
          ) : (
            /* Tab 2: Saved Custom Connecting Routes */
            <section className="netsaved" aria-label="Saved connecting routes">
              {savedRoutes.length === 0 ? (
                <div className="netsaved__empty">
                  <strong>No saved connecting routes yet</strong>
                  <p className="muted">
                    Use <strong>+ Add Via Stop</strong> or <strong>Chain Leg-by-Leg</strong> in the Route Planner tab to combine multiple corridors, enter a name,
                    and click <strong>Save route</strong>.
                  </p>
                </div>
              ) : (
                <ul className="netsaved__list">
                  {savedRoutes.map((sr) => {
                    const resolved = planConnectingTrip(NETWORK, sr.stops);
                    const isEditing = editingId === sr.id;
                    return (
                      <li key={sr.id} className="netsaved__card">
                        <div className="netsaved__top">
                          {isEditing ? (
                            <form
                              className="netsaved__rename"
                              onSubmit={(e) => {
                                e.preventDefault();
                                trips.renameSavedRoute(sr.id, editingName);
                                setEditingId(null);
                                bump((n) => n + 1);
                              }}
                            >
                              <input
                                type="text"
                                className="netsum__input"
                                value={editingName}
                                maxLength={60}
                                aria-label="Rename saved route"
                                onChange={(e) => setEditingName(e.target.value)}
                              />
                              <button type="submit" className="netmap__chip is-active-green">
                                Save
                              </button>
                              <button type="button" className="netmap__chip" onClick={() => setEditingId(null)}>
                                Cancel
                              </button>
                            </form>
                          ) : (
                            <strong className="netsaved__name">{sr.name}</strong>
                          )}
                          <span className="netsaved__stats num muted">
                            {resolved ? `${resolved.realKm.toLocaleString('en-IN')} km · ${resolved.legs.length} legs` : `${sr.stops.length} stops`}
                          </span>
                        </div>

                        <p className="netsaved__trail">
                          {sr.stops.map((c) => hubName(c)).join(' → ')}
                        </p>

                        <div className="netsaved__actions">
                          <button
                            type="button"
                            className="btn"
                            onClick={() => {
                              setStops([...sr.stops]);
                              setSideTab('planner');
                              setStatusMsg(`Loaded saved route ${sr.name}`);
                            }}
                          >
                            Load in Planner
                          </button>
                          <button
                            type="button"
                            className="btn"
                            onClick={() => {
                              setEditingId(sr.id);
                              setEditingName(sr.name);
                            }}
                          >
                            Rename
                          </button>
                          {resolved && (
                            <button type="button" className="btn btn--primary" onClick={() => startTrip(resolved, false, sr.name)}>
                              Drive <IconPlay size={13} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn--ghost"
                            onClick={() => {
                              trips.deleteSavedRoute(sr.id);
                              setStatusMsg(`Deleted saved route ${sr.name}`);
                              bump((n) => n + 1);
                            }}
                          >
                            Delete
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
