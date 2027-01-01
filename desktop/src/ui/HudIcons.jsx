// Crisp pixel-aligned geometric SVG icons for menus, selects, and driving HUD.
// HUD action/system icons use an exact 20x20 viewBox rendered at 20x20 CSS px
// (1:1 scale, integer coordinates, geometricPrecision) so strokes stay razor-sharp
// at every DPI and window size. Decorative icons carry aria-hidden="true".
export function IconPlay({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M6 4.5v15l13-7.5-13-7.5Z" />
    </svg>
  );
}

export function IconChevron({ size = 16, open = false }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      className={open ? 'ui-chevron is-open' : 'ui-chevron'}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function IconCheck({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="square" aria-hidden="true">
      <path d="M5 13l4 4L19 7" />
    </svg>
  );
}

export function IconClose({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" shapeRendering="geometricPrecision" aria-hidden="true">
      <path d="M4 4l8 8M12 4l-8 8" />
    </svg>
  );
}

export function IconBack({ size = 16 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" aria-hidden="true">
      <path d="M19 12H5M11 6l-6 6 6 6" />
    </svg>
  );
}

export function IconHeadlight({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" shapeRendering="geometricPrecision" aria-hidden="true">
      <path d="M3 5.5h4.5a4.5 4.5 0 0 1 0 9H3z" />
      <path d="M14 6.5l4-1.5M14 10h4M14 13.5l4 1.5" />
    </svg>
  );
}

export function IconWiper({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" shapeRendering="geometricPrecision" aria-hidden="true">
      <path d="M3 13.5A9 9 0 0 1 17 13.5" />
      <path d="M10 15L14.2 6.8" />
      <circle cx="10" cy="15.2" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconCabLight({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" shapeRendering="geometricPrecision" aria-hidden="true">
      <path d="M10 4.5a4 4 0 0 0-2.5 7.1V13.5h5v-1.9A4 4 0 0 0 10 4.5z" />
      <path d="M7.5 16h5M8.5 18h3M10 1.5v1.3M3 9.5H1.7M18.3 9.5H17" />
    </svg>
  );
}

export function IconHorn({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" shapeRendering="geometricPrecision" aria-hidden="true">
      <path d="M2.5 7.5h3.2L11 4v12l-5.3-3.5H2.5z" />
      <path d="M14 7.5a3.8 3.8 0 0 1 0 5M16.5 5.2a7 7 0 0 1 0 9.6" />
    </svg>
  );
}

export function IconSand({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" shapeRendering="geometricPrecision" aria-hidden="true">
      <path d="M5.5 3.5h9l-2.5 5.5h-4z" />
      <path d="M4 16.5h12" />
      <circle cx="8" cy="12" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="0.9" fill="currentColor" stroke="none" />
      <circle cx="10" cy="14" r="0.9" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconEmergency({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" shapeRendering="geometricPrecision" aria-hidden="true">
      <polygon points="7,2.5 13,2.5 17.5,7 17.5,13 13,17.5 7,17.5 2.5,13 2.5,7" />
      <path d="M10 6.5v4.5" />
      <circle cx="10" cy="13.8" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconCamera({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" shapeRendering="geometricPrecision" aria-hidden="true">
      <path d="M2.5 6.5h3.2L7 4.5h6l1.3 2h3.2v9h-15z" />
      <circle cx="10" cy="11" r="2.8" />
    </svg>
  );
}

export function IconRoute({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="square" aria-hidden="true">
      <circle cx="6" cy="6" r="2.5" />
      <circle cx="18" cy="18" r="2.5" />
      <path d="M8.5 6H15a3 3 0 0 1 0 6H9a3 3 0 0 0 0 6h6.5" />
    </svg>
  );
}

export function IconHudToggle({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" shapeRendering="geometricPrecision" aria-hidden="true">
      <rect x="2.5" y="4" width="15" height="12" rx="1.5" />
      <path d="M2.5 11.5h15M8 4v12" />
    </svg>
  );
}

export function IconPhoto({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" shapeRendering="geometricPrecision" aria-hidden="true">
      <rect x="2.5" y="4" width="15" height="12" rx="1.5" />
      <path d="M5 13.5l3.5-3.5 2.5 2.5 2.5-2 2 3" />
      <circle cx="6.5" cy="7.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconPause({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="currentColor" shapeRendering="geometricPrecision" aria-hidden="true">
      <rect x="5" y="4" width="3.5" height="12" rx="1" />
      <rect x="11.5" y="4" width="3.5" height="12" rx="1" />
    </svg>
  );
}

export function IconTrain({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="5" y="4" width="14" height="13" rx="3" />
      <path d="M5 11h14M9 4v7M15 4v7M8 17l-2 3M16 17l2 3" />
      <circle cx="8.5" cy="14" r="1" fill="currentColor" />
      <circle cx="15.5" cy="14" r="1" fill="currentColor" />
    </svg>
  );
}

export function IconPower({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" fill="currentColor" shapeRendering="geometricPrecision" aria-hidden="true">
      <path d="M8.1 1 2.8 7.9h3.9L5.9 13l5.3-6.9H7.3L8.1 1Z" />
    </svg>
  );
}

export function IconBrake({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" aria-hidden="true">
      <circle cx="12" cy="12" r="7" />
      <circle cx="12" cy="12" r="2.2" fill="currentColor" />
      <path d="M4.2 7.5a10 10 0 0 0 0 9M19.8 7.5a10 10 0 0 1 0 9" />
    </svg>
  );
}

export function IconNetwork({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="square" aria-hidden="true">
      <circle cx="5" cy="6" r="2.2" />
      <circle cx="19" cy="6" r="2.2" />
      <circle cx="12" cy="18" r="2.2" />
      <path d="M7.2 6h9.6M6.3 7.8l4.5 8.2M17.7 7.8l-4.5 8.2" />
    </svg>
  );
}

export function IconSchool({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="square" aria-hidden="true">
      <path d="m12 4 10 5-10 5-10-5 10-5Z" />
      <path d="M6 11v5c0 2 3 3.5 6 3.5s6-1.5 6-3.5v-5" />
    </svg>
  );
}

export function IconRecords({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="square" aria-hidden="true">
      <path d="M4 19h16M7 15V9M12 15V5M17 15v-4" />
    </svg>
  );
}

export function IconSettings({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="square" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1" />
    </svg>
  );
}

export function IconHelp({ size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="square" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" />
      <path d="M9.5 9a2.5 2.5 0 0 1 5 0c0 1.8-2.5 2-2.5 4M12 17v.5" />
    </svg>
  );
}

export function IconMapFold({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" shapeRendering="geometricPrecision" aria-hidden="true">
      <polygon points="2.5,5 7.5,3.5 12.5,5 17.5,3.5 17.5,15 12.5,16.5 7.5,15 2.5,16.5" />
      <path d="M7.5 3.5V15M12.5 5v11.5" />
    </svg>
  );
}

export function IconStationMap({ size = 20 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" shapeRendering="geometricPrecision" aria-hidden="true">
      <path d="M4 16.5L7.5 3.5h5L16 16.5" />
      <path d="M10 5.5v2M10 10v2M10 14.5v2" />
    </svg>
  );
}

export function IconStopOctagon({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" fill="currentColor" shapeRendering="geometricPrecision" aria-hidden="true">
      <polygon points="4.2,1 9.8,1 13,4.2 13,9.8 9.8,13 4.2,13 1,9.8 1,4.2" />
    </svg>
  );
}
