// Accessible custom dropdown menu using top-layer Popover API (with fallback)
// so dropdown lists always render in Dark Transit Slate with zero OS white flash
// and never get clipped inside scrollable panels or native <dialog> modals.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { IconCheck, IconChevron } from './HudIcons.jsx';

const SUPPORTS_POPOVER = typeof HTMLElement !== 'undefined' && Object.hasOwn(HTMLElement.prototype, 'popover');

export default function CustomSelect({
  id,
  label,
  ariaLabel,
  value,
  options,
  onChange,
  disabled = false,
  title,
  accent,
  className = '',
  placeholder = 'Select…',
}) {
  const autoId = useId();
  const triggerId = id ?? `cs-${autoId}`;
  const listId = `${triggerId}-list`;
  const triggerRef = useRef(null);
  const listRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [activeIdx, setActiveIdx] = useState(0);
  const [coords, setCoords] = useState({ top: 0, left: 0, width: 220, maxHeight: 280, flipped: false });
  const typeBuffer = useRef({ str: '', at: 0 });

  const selectedIndex = options.findIndex((o) => o.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : null;

  const updatePosition = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const gap = 4;
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const estimatedH = Math.min(300, Math.max(88, options.length * 38 + 12));
    const flipped = spaceBelow < Math.min(estimatedH, 180) && spaceAbove > spaceBelow;
    const maxHeight = Math.max(110, Math.min(320, flipped ? spaceAbove - gap : spaceBelow - gap));
    const width = Math.max(rect.width, 190);
    const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8));
    const top = flipped ? Math.max(8, rect.top - Math.min(estimatedH, maxHeight) - gap) : rect.bottom + gap;
    setCoords({ top, left, width, maxHeight, flipped });
  }, [options.length]);

  const closeMenu = useCallback((returnFocus = false) => {
    const list = listRef.current;
    if (SUPPORTS_POPOVER && list?.matches?.(':popover-open')) {
      try {
        list.hidePopover();
      } catch {
        /* already closed */
      }
    }
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  }, []);

  const openMenu = useCallback(() => {
    if (disabled || !options.length) return;
    updatePosition();
    const startIdx = selectedIndex >= 0 && !options[selectedIndex]?.disabled ? selectedIndex : options.findIndex((o) => !o.disabled);
    setActiveIdx(Math.max(0, startIdx));
    setOpen(true);
  }, [disabled, options, selectedIndex, updatePosition]);

  // Show top-layer popover once open flips true
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!open || !list) return;
    updatePosition();
    if (SUPPORTS_POPOVER) {
      if (!list.matches?.(':popover-open')) {
        try {
          list.showPopover();
        } catch {
          /* fallback positioning still keeps it visible */
        }
      }
    }
    list.focus({ preventScroll: true });
  }, [open, updatePosition]);

  // Scroll the keyboard-focused option into view
  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector(`[data-option-index="${activeIdx}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [open, activeIdx]);

  // Dismiss on outside pointerdown, scroll outside, resize, or native popover toggle
  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    const onPointerDown = (e) => {
      if (triggerRef.current?.contains(e.target) || list?.contains(e.target)) return;
      closeMenu(false);
    };
    const onResize = () => updatePosition();
    const onScroll = (e) => {
      if (list?.contains(e.target)) return;
      if (e.target instanceof Node && triggerRef.current && e.target.contains(triggerRef.current)) {
        updatePosition();
      }
    };
    const onToggle = (e) => {
      if (e.newState === 'closed') setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    list?.addEventListener('toggle', onToggle);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
      list?.removeEventListener('toggle', onToggle);
    };
  }, [open, closeMenu, updatePosition]);

  const moveFocus = (delta) => {
    if (!options.length) return;
    let next = activeIdx;
    for (let i = 0; i < options.length; i++) {
      next = (next + delta + options.length) % options.length;
      if (!options[next]?.disabled) {
        setActiveIdx(next);
        return;
      }
    }
  };

  const commitIndex = (idx) => {
    const opt = options[idx];
    if (!opt || opt.disabled) return;
    if (opt.value !== value) onChange(opt.value);
    closeMenu(true);
  };

  const handleTriggerKeyDown = (e) => {
    if (disabled) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopPropagation();
      openMenu();
    }
  };

  const handleListKeyDown = (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      closeMenu(true);
      return;
    }
    if (e.key === 'Tab') {
      closeMenu(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveFocus(1);
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveFocus(-1);
      return;
    }
    if (e.key === 'Home') {
      e.preventDefault();
      const first = options.findIndex((o) => !o.disabled);
      if (first >= 0) setActiveIdx(first);
      return;
    }
    if (e.key === 'End') {
      e.preventDefault();
      for (let i = options.length - 1; i >= 0; i--) {
        if (!options[i]?.disabled) {
          setActiveIdx(i);
          break;
        }
      }
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      commitIndex(activeIdx);
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = performance.now();
      const buf = now - typeBuffer.current.at < 600 ? typeBuffer.current.str + e.key.toLowerCase() : e.key.toLowerCase();
      typeBuffer.current = { str: buf, at: now };
      const match = options.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(buf));
      if (match >= 0) setActiveIdx(match);
    }
  };

  return (
    <div
      className={`cselect ${open ? 'is-open' : ''} ${disabled ? 'is-disabled' : ''} ${className}`}
      data-ui-control="select"
      data-custom-select-open={open ? 'true' : undefined}
      style={accent ? { '--select-accent': accent } : undefined}
    >
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel ?? label}
        disabled={disabled}
        title={title}
        className="cselect__trigger"
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="cselect__value">
          <span className="cselect__label">{selected ? selected.label : placeholder}{selected?.isNew && <span className="cselect__new">NEW</span>}</span>
          {selected?.meta && <span className="cselect__meta">{selected.meta}</span>}
        </span>
        <IconChevron open={open} />
      </button>

      <div
        ref={listRef}
        id={listId}
        role="listbox"
        tabIndex={-1}
        aria-label={ariaLabel ?? label ?? 'Options'}
        aria-activedescendant={open && options[activeIdx] ? `${listId}-opt-${activeIdx}` : undefined}
        popover={SUPPORTS_POPOVER ? 'auto' : undefined}
        hidden={!SUPPORTS_POPOVER ? !open : undefined}
        className={`cselect__menu ${coords.flipped ? 'is-flipped' : ''}`}
        style={{
          top: `${coords.top}px`,
          left: `${coords.left}px`,
          minWidth: `${coords.width}px`,
          maxHeight: `${coords.maxHeight}px`,
        }}
        onKeyDown={handleListKeyDown}
      >
        {options.map((opt, idx) => {
          const isSelected = opt.value === value;
          const isActive = idx === activeIdx;
          return (
            <div
              key={opt.value}
              id={`${listId}-opt-${idx}`}
              role="option"
              aria-selected={isSelected}
              aria-disabled={opt.disabled || undefined}
              data-option-index={idx}
              className={`cselect__option ${isSelected ? 'is-selected' : ''} ${isActive ? 'is-active' : ''} ${opt.disabled ? 'is-disabled' : ''}`}
              onPointerEnter={() => !opt.disabled && setActiveIdx(idx)}
              onClick={(e) => {
                e.stopPropagation();
                commitIndex(idx);
              }}
            >
              <span className="cselect__check" aria-hidden="true">
                {isSelected && <IconCheck size={13} />}
              </span>
              <span className="cselect__opt-text">
                <span>{opt.label}{opt.isNew && <span className="cselect__new">NEW</span>}</span>
                {opt.sub && <small className="cselect__opt-sub">{opt.sub}</small>}
              </span>
              {opt.meta && <span className="cselect__opt-meta num">{opt.meta}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
