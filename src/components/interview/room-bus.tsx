"use client";
import * as React from "react";

/**
 * Tiny room-local store for what lives inside the coding workspace but is needed elsewhere (the confirm
 * banner's "Submit & move on" needs the editor's code and whether it was edited). Keeps editor state where it
 * is — no re-render of the editor when the banner shows.
 */
export interface CodingBridge {
  itemId: string;
  /** the candidate changed the starter code */
  edited: boolean;
  /** submit what's in the editor, then move to the next question */
  submitAndNext: () => Promise<void>;
}

export class RoomBus {
  private coding: CodingBridge | null = null;
  private listeners = new Set<() => void>();

  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  };
  getCoding = () => this.coding;

  setCoding(next: CodingBridge | null) {
    const prev = this.coding;
    if (prev === next) return;
    if (prev && next && prev.itemId === next.itemId && prev.edited === next.edited && prev.submitAndNext === next.submitAndNext) return;
    this.coding = next;
    this.listeners.forEach((l) => l());
  }
}

const RoomBusContext = React.createContext<RoomBus | null>(null);

export function RoomBusProvider({ children }: { children: React.ReactNode }) {
  const [bus] = React.useState(() => new RoomBus());
  return <RoomBusContext.Provider value={bus}>{children}</RoomBusContext.Provider>;
}

export function useRoomBus(): RoomBus | null {
  return React.useContext(RoomBusContext);
}

/** The coding workspace's bridge for `itemId` (null when another item — or no coding item — is on screen). */
export function useCodingBridge(itemId: string | null): CodingBridge | null {
  const bus = useRoomBus();
  const subscribe = React.useCallback((cb: () => void) => bus?.subscribe(cb) ?? (() => {}), [bus]);
  const coding = React.useSyncExternalStore(
    subscribe,
    () => bus?.getCoding() ?? null,
    () => null,
  );
  return coding && coding.itemId === itemId ? coding : null;
}
