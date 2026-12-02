import { createContext, useContext, useEffect, useState, type ReactNode, type RefCallback } from 'react';
import { createPortal } from 'react-dom';

const HostContext = createContext<HTMLDivElement | null>(null);
const HostRefContext = createContext<RefCallback<HTMLDivElement> | null>(null);

export function DesktopFuelAreaProvider({ children }: { children: ReactNode }) {
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  return <HostRefContext.Provider value={setHost}>
    <HostContext.Provider value={host}>{children}</HostContext.Provider>
  </HostRefContext.Provider>;
}

export function DesktopFuelAreaHost() {
  const hostRef = useContext(HostRefContext);
  return <div ref={hostRef} />;
}

export function DesktopFuelAreaSlot({ children, onDismiss }: { children: ReactNode; onDismiss?: () => void }) {
  const host = useContext(HostContext);

  useEffect(() => {
    if (!host || !onDismiss) return;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !host.contains(event.target)) onDismiss();
    };
    document.addEventListener('pointerdown', dismissOutside, true);
    return () => document.removeEventListener('pointerdown', dismissOutside, true);
  }, [host, onDismiss]);

  return host ? createPortal(children, host) : null;
}
