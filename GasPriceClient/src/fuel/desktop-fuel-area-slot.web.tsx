import { createContext, useContext, useState, type ReactNode, type RefCallback } from 'react';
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

export function DesktopFuelAreaSlot({ children }: { children: ReactNode }) {
  const host = useContext(HostContext);
  return host ? createPortal(children, host) : null;
}
