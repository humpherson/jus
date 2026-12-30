import { useEffect, useRef, type ReactNode } from "react";
export function Dialog({
  title,
  children,
  close,
  busy = false,
  className = "",
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  busy?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const previous = document.activeElement as HTMLElement | null;
    dialog.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      previous?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={`modal native-dialog ${className}`.trim()}
      aria-label={title}
      onKeyDown={(e) => {
        if (e.key !== "Tab") return;
        const items = [
          ...ref.current!.querySelectorAll<HTMLElement>(
            'button, input, textarea, select, a[href], [tabindex="0"]',
          ),
        ].filter(
          (node) =>
            !node.matches(":disabled") &&
            node.getAttribute("aria-hidden") !== "true",
        );
        const first = items[0],
          last = items.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="sheet-handle" />
      <button
        type="button"
        className="modal-close"
        aria-label="Close"
        onClick={close}
        disabled={busy}
      >
        ×
      </button>
      {children}
    </dialog>
  );
}
