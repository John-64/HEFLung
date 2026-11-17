import { useEffect, useRef, useState, type InputHTMLAttributes } from "react";
import { Pencil } from "lucide-react";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & {
  value: number;
  digits: number;
  onCommit: (v: number) => void;
  /** Larghezza adattata al contenuto ("mono" per cifre più larghe). */
  autoWidth?: boolean | "mono";
  /** Matita a destra per indicare che il valore è modificabile. */
  pencil?: boolean;
  wrapClassName?: string;
};

// Numero fisso di decimali (22,0 e non 22).
const show = (v: number, digits: number) =>
  Number.isFinite(v)
    ? v.toLocaleString("it-IT", { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: false })
    : "";

// Campo numerico con virgola decimale; il valore si applica con Invio o all'uscita dal campo.
export function NumberInput({ value, digits, onCommit, autoWidth, pencil, wrapClassName, className = "", style, ...rest }: Props) {
  const [text, setText] = useState(show(value, digits));
  const [focused, setFocused] = useState(false);
  // Il rilascio del clic che dà il focus non deve spostare il cursore.
  const justFocused = useRef(false);

  useEffect(() => {
    if (!focused) setText(show(value, digits));
  }, [value, digits, focused]);

  const commit = () => {
    const n = Number(text.replace(/\s/g, "").replace(",", "."));
    if (text.trim() !== "" && Number.isFinite(n)) {
      if (n !== value) onCommit(n);
    } else {
      setText(show(value, digits));
    }
  };

  const extra = pencil ? " + 1.3rem" : "";
  const input = (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      className={`num ${className}`}
      style={
        autoWidth === "mono"
          ? { ...style, width: `calc(${Math.max(text.length, 1.5) * 0.64}em + 1rem${extra})`, ...(pencil && { paddingRight: "1.75rem" }) }
          : autoWidth
            ? { ...style, width: `calc(${Math.max(text.length - (/[,.]/.test(text) ? 0.5 : 0), 1.5)}ch + 0.75rem${extra})`, ...(pencil && { paddingRight: "1.75rem" }) }
            : pencil
              ? { ...style, paddingRight: "1.75rem" }
              : style
      }
      value={text}
      onFocus={(e) => {
        setFocused(true);
        justFocused.current = true;
        // Cursore in fondo al valore (WebKit altrimenti lo mette all'inizio).
        const el = e.currentTarget;
        requestAnimationFrame(() => {
          if (document.activeElement === el) el.setSelectionRange(el.value.length, el.value.length);
        });
      }}
      onMouseUp={(e) => {
        if (justFocused.current) e.preventDefault();
        justFocused.current = false;
      }}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        setFocused(false);
        justFocused.current = false;
        commit();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          setText(show(value, digits));
          e.currentTarget.blur();
        }
      }}
    />
  );
  if (!pencil) return input;
  return (
    <span className={`relative ${wrapClassName ?? (autoWidth ? "inline-flex" : "flex w-full")}`}>
      {input}
      <Pencil size={13} className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-ink-3" aria-hidden />
    </span>
  );
}
