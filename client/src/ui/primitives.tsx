import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";

const symbols = {
  "cristaux": "◆", "bois": "▰", "pierre": "⬟", "villageois": "♟",
  "maison": "⌂", "ferme": "✿", "mine-de-cristal": "✦", "hotel-de-ville": "♜",
} as const;

export type IconName = keyof typeof symbols;

export function Icon({ name }: { name: IconName }) {
  const [loaded, setLoaded] = useState(false);
  return <span className={`ui-icon ui-icon--${name}`} aria-hidden="true">
    {!loaded && <span>{symbols[name]}</span>}
    <img hidden={!loaded} alt="" src={`/assets/ui/${name}.png`}
      onLoad={() => setLoaded(true)} onError={() => setLoaded(false)} />
  </span>;
}

export function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`panel ${className}`}>{children}</div>;
}

export function Button({ className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={`ui-button ${className}`} {...props} />;
}

export function Tooltip({ text, children }: { text: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return <span className="tooltip">
    {children(id)}
    <span id={id} role="tooltip" className="tooltip__content">{text}</span>
  </span>;
}

export function Resource({ icon, label, value }: { icon: IconName; label: string; value: number }) {
  return <div className="resource">
    <Icon name={icon} />
    <div><dt>{label}</dt><dd>{value.toLocaleString("fr-FR")}</dd></div>
  </div>;
}

export function Modal({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const id = useId();
  const element = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = element.current!;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return <dialog ref={element} className="modal panel" aria-labelledby={id}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right ||
          event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
    }}>
    <div className="modal-heading">
      <h2 id={id}>{title}</h2>
      <Button className="ui-button--quiet" onClick={onClose}>Fermer</Button>
    </div>
    {children}
  </dialog>;
}
