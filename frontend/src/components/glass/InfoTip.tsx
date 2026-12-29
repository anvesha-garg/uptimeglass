import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { TERMS } from "../../lib/help";
import type { TermId } from "../../lib/help";

/** A small (i) button. Press it to read a short plain-words explanation. */
export function InfoTip({ term }: { term: TermId }) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLSpanElement>(null);
  const popoverId = useId();
  const { title, text, section } = TERMS[term];

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    function onPointer(event: MouseEvent) {
      if (wrapper.current && !wrapper.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointer);
    };
  }, [open]);

  return (
    <span className="infotip" ref={wrapper}>
      <button
        type="button"
        className="infotip__button"
        aria-label={`What is ${title}?`}
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <span aria-hidden="true">i</span>
      </button>
      {open && (
        <span id={popoverId} role="note" className="infotip__popover">
          <strong className="infotip__title">{title}</strong>
          <span className="infotip__text">{text}</span>
          {section && (
            <Link className="infotip__more" to={`/help#${section}`} onClick={() => setOpen(false)}>
              Learn more
            </Link>
          )}
        </span>
      )}
    </span>
  );
}
