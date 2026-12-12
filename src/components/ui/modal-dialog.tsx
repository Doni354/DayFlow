"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

interface ModalDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  maxWidthClass?: string;
}

/**
 * Accessible modal dialog built on the native HTML <dialog> element with showModal().
 * Supports Esc dismissal and pointer-coordinate outside click dismissal.
 */
export function ModalDialog({
  open,
  onClose,
  title,
  description,
  children,
  maxWidthClass = "max-w-lg",
}: ModalDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pressedOutsideRef = useRef(false);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  function isPointerOutside(clientX: number, clientY: number): boolean {
    const dialog = dialogRef.current;
    if (!dialog) return false;
    const rect = dialog.getBoundingClientRect();
    return (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    );
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClose={() => {
        if (dialogRef.current) {
          dialogRef.current.returnValue = "";
        }
        if (open) {
          onClose();
        }
      }}
      onPointerDown={(event) => {
        pressedOutsideRef.current = isPointerOutside(event.clientX, event.clientY);
      }}
      onPointerUp={(event) => {
        if (
          pressedOutsideRef.current &&
          isPointerOutside(event.clientX, event.clientY)
        ) {
          onClose();
        }
        pressedOutsideRef.current = false;
      }}
      className={`m-auto w-[calc(100%-2rem)] ${maxWidthClass} rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-0 text-[var(--foreground)] shadow-xl`}
    >
      <div className="flex items-start justify-between gap-4 border-b border-[var(--border)] px-6 py-4">
        <div>
          <h1 id={titleId} className="text-lg font-semibold text-[var(--foreground)]">
            {title}
          </h1>
          {description ? (
            <p id={descriptionId} className="mt-1 text-sm text-[var(--muted-foreground)]">
              {description}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close dialog"
          className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--muted-foreground)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--foreground)]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="max-h-[calc(85vh-5rem)] overflow-y-auto px-6 py-5">{children}</div>
    </dialog>
  );
}

