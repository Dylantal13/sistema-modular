'use client';

import { createContext, useContext, useState, useCallback, useEffect, ReactNode } from 'react';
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

  const pushAction = useCallback((action: UndoableAction) => {
    setPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), action]);
    setFuture([]);
  }, []);

  const undo = useCallback(async () => {
    if (isBusy) return;
    let target: UndoableAction | undefined;
    setPast((prev) => {
      if (prev.length === 0) return prev;
      target = prev[prev.length - 1];
      return prev.slice(0, -1);
    });
    if (!target) return;
    const action = target;
    setIsBusy(true);
    try {
      await action.undo();
      setFuture((prev) => [action, ...prev.slice(0, MAX_HISTORY - 1)]);
      toast.success(`Deshecho: ${action.label}`);
    } catch (err) {
      // Restore back to past stack on failure
      setPast((prev) => [...prev, action]);
      toast.error(err instanceof Error ? err.message : `No se pudo deshacer: ${action.label}`);
    } finally {
      setIsBusy(false);
    }
  }, [isBusy]);

  const redo = useCallback(async () => {
    if (isBusy) return;
    let target: UndoableAction | undefined;
    setFuture((prev) => {
      if (prev.length === 0) return prev;
      target = prev[0];
      return prev.slice(1);
    });
    if (!target) return;
    const action = target;
    setIsBusy(true);
    try {
      await action.redo();
      setPast((prev) => [...prev.slice(-(MAX_HISTORY - 1)), action]);
      toast.success(`Rehecho: ${action.label}`);
    } catch (err) {
      setFuture((prev) => [action, ...prev]);
      toast.error(err instanceof Error ? err.message : `No se pudo rehacer: ${action.label}`);
    } finally {
      setIsBusy(false);
    }
  }, [isBusy]);

  const clearHistory = useCallback(() => {
    setPast([]);
    setFuture([]);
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
