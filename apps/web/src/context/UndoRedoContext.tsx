'use client';

import { createContext, useContext, useState, useCallback, useEffect, useRef, ReactNode } from 'react';
import { toast } from 'sonner';

export interface UndoableAction {
  id?: string;
  label: string;
  undo: () => Promise<void> | void;
  redo: () => Promise<void> | void;
}

interface UndoRedoContextType {
  pushAction: (action: UndoableAction) => void;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  isBusy: boolean;
  clearHistory: () => void;
}

const MAX_HISTORY = 30;
const UndoRedoContext = createContext<UndoRedoContextType | null>(null);

export function UndoRedoProvider({ children }: { children: ReactNode }) {
  const [past, setPast] = useState<UndoableAction[]>([]);
  const [future, setFuture] = useState<UndoableAction[]>([]);
  const [isBusy, setIsBusy] = useState(false);

  const pastRef = useRef<UndoableAction[]>([]);
  const futureRef = useRef<UndoableAction[]>([]);
  const busyRef = useRef(false);

  const syncPast = (next: UndoableAction[]) => {
    pastRef.current = next;
    setPast(next);
  };

  const syncFuture = (next: UndoableAction[]) => {
    futureRef.current = next;
    setFuture(next);
  };

  const pushAction = useCallback((action: UndoableAction) => {
    syncPast([...pastRef.current.slice(-(MAX_HISTORY - 1)), action]);
    syncFuture([]);
  }, []);

  const undo = useCallback(async () => {
    if (busyRef.current) return;
    const currentPast = pastRef.current;
    if (currentPast.length === 0) return;

    const action = currentPast[currentPast.length - 1];
    syncPast(currentPast.slice(0, -1));

    busyRef.current = true;
    setIsBusy(true);
    try {
      await action.undo();
      syncFuture([action, ...futureRef.current.slice(0, MAX_HISTORY - 1)]);
      toast.success(`Deshecho: ${action.label}`);
    } catch (err) {
      syncPast([...pastRef.current, action]);
      toast.error(err instanceof Error ? err.message : `No se pudo deshacer: ${action.label}`);
    } finally {
      busyRef.current = false;
      setIsBusy(false);
    }
  }, []);

  const redo = useCallback(async () => {
    if (busyRef.current) return;
    const currentFuture = futureRef.current;
    if (currentFuture.length === 0) return;

    const action = currentFuture[0];
    syncFuture(currentFuture.slice(1));

    busyRef.current = true;
    setIsBusy(true);
    try {
      await action.redo();
      syncPast([...pastRef.current.slice(-(MAX_HISTORY - 1)), action]);
      toast.success(`Rehecho: ${action.label}`);
    } catch (err) {
      syncFuture([action, ...futureRef.current]);
      toast.error(err instanceof Error ? err.message : `No se pudo rehacer: ${action.label}`);
    } finally {
      busyRef.current = false;
      setIsBusy(false);
    }
  }, []);

  const clearHistory = useCallback(() => {
    syncPast([]);
    syncFuture([]);
  }, []);

  // Global Ctrl+Z / Ctrl+Y (and Cmd+Z / Cmd+Shift+Z on macOS)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || target?.isContentEditable) {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;

      if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (past.length > 0) {
          e.preventDefault();
          undo();
        }
      } else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) {
        if (future.length > 0) {
          e.preventDefault();
          redo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [past.length, future.length, undo, redo]);

  return (
    <UndoRedoContext.Provider
      value={{
        pushAction,
        undo,
        redo,
        canUndo: past.length > 0 && !isBusy,
        canRedo: future.length > 0 && !isBusy,
        undoLabel: past.length > 0 ? past[past.length - 1].label : null,
        redoLabel: future.length > 0 ? future[0].label : null,
        isBusy,
        clearHistory,
      }}
    >
      {children}
    </UndoRedoContext.Provider>
  );
}

export function useUndoRedo(): UndoRedoContextType {
  const ctx = useContext(UndoRedoContext);
  if (!ctx) {
    return {
      pushAction: () => {},
      undo: async () => {},
      redo: async () => {},
      canUndo: false,
      canRedo: false,
      undoLabel: null,
      redoLabel: null,
      isBusy: false,
      clearHistory: () => {},
    };
  }
  return ctx;
}
