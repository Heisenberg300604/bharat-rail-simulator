// Accessible native <dialog> wrapper following modern-web-guidance:
// top-layer via showModal(), closedby="any" with outside pointerdown+pointerup fallback,
// overscroll-behavior: contain, and automatic focus restoration on close.
import { useEffect, useId, useRef } from 'react';
import { IconClose } from './HudIcons.jsx';

export default function Modal({ title, subtitle, onClose, children, wide = false, className = '', accent }) {
  const ref = useRef(null);
  const pressedOutsideRef = useRef(false);
  const unmountingRef = useRef(false);
  const titleId = useId();
  const closedBySupported = typeof HTMLDialogElement !== 'undefined' && 'closedBy' in HTMLDialogElement.prototype;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    unmountingRef.current = false;
    if (!dialog.open) {
      try {
        dialog.showModal();
      } catch {
        dialog.setAttribute('open', '');
      }
    }

    const onCancel = (e) => {
      // If a CustomSelect popover is open inside the dialog, dismiss only the popover first.
      if (document.querySelector('[data-custom-select-open="true"]')) {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      onClose();
    };

    const onNativeClose = () => {
      // Ignore queued 'close' tasks from StrictMode's cleanup cycle when the
      // remount has already reopened the dialog (`dialog.open === true`).
      if (!unmountingRef.current && !dialog.open) onClose();
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape' && document.querySelector('[data-custom-select-open="true"]')) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    const isOutside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onPointerDown = (e) => {
      if (document.querySelector('[data-custom-select-open="true"]')) {
        pressedOutsideRef.current = false;
        return;
      }
      pressedOutsideRef.current = isOutside(e);
    };
    const onPointerUp = (e) => {
      if (!closedBySupported && pressedOutsideRef.current && isOutside(e) && !document.querySelector('[data-custom-select-open="true"]')) {
        onClose();
      }
      pressedOutsideRef.current = false;
    };

    dialog.addEventListener('cancel', onCancel);
    dialog.addEventListener('close', onNativeClose);
    dialog.addEventListener('keydown', onKeyDown, true);
    dialog.addEventListener('pointerdown', onPointerDown);
    if (!closedBySupported) {
      dialog.addEventListener('pointerup', onPointerUp);
    }
    return () => {
      unmountingRef.current = true;
      dialog.removeEventListener('cancel', onCancel);
      dialog.removeEventListener('close', onNativeClose);
      dialog.removeEventListener('keydown', onKeyDown, true);
      dialog.removeEventListener('pointerdown', onPointerDown);
      if (!closedBySupported) {
        dialog.removeEventListener('pointerup', onPointerUp);
      }
      if (dialog.open) dialog.close();
    };
  }, [onClose, closedBySupported]);

  return (
    <dialog
      ref={ref}
      closedby="any"
      aria-labelledby={titleId}
      className={`tdialog ${wide ? 'tdialog--wide' : ''} ${className}`}
      style={accent ? { '--dialog-accent': accent } : undefined}
      onClick={(e) => {
        if (
          closedBySupported &&
          pressedOutsideRef.current &&
          e.target === ref.current &&
          !document.querySelector('[data-custom-select-open="true"]')
        ) {
          const r = ref.current.getBoundingClientRect();
          const outside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
          if (outside) onClose();
        }
        pressedOutsideRef.current = false;
      }}
    >
      <div className="tdialog__card">
        <header className="tdialog__head">
          <div>
            <h1 id={titleId} className="tdialog__title">
              {title}
            </h1>
            {subtitle && <p className="tdialog__sub">{subtitle}</p>}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={`Close ${title}`} autoFocus>
            <IconClose size={16} />
          </button>
        </header>
        <div className="tdialog__body">{children}</div>
      </div>
    </dialog>
  );
}
