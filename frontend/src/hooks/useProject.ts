import { useCallback, useEffect, useRef, useState } from 'react';
import { getProject, updateProject } from '../api/client';
import type { Project, Timeline } from '../types';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

interface UseProjectResult {
  project: Project | null;
  loading: boolean;
  error: string | null;
  saveState: SaveState;
  /** Update the timeline locally and schedule a debounced autosave (PUT). */
  updateTimeline: (timeline: Timeline) => void;
  /** Rename the project (saved immediately). */
  renameProject: (name: string) => Promise<void>;
  /** Change the canvas dimensions / aspect ratio (saved immediately). */
  resizeProject: (width: number, height: number) => Promise<void>;
  /** Force-flush any pending timeline save. */
  flush: () => Promise<void>;
  reload: () => Promise<void>;
}

const AUTOSAVE_DELAY_MS = 800;

export function useProject(projectId: string | undefined): UseProjectResult {
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('idle');

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingTimelineRef = useRef<Timeline | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      if (!projectId) return;
      setLoading(true);
      setError(null);
      try {
        const p = await getProject(projectId, signal);
        if (!signal?.aborted) setProject(p);
      } catch (e) {
        if (!signal?.aborted) {
          setError(e instanceof Error ? e.message : 'Failed to load project');
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [projectId],
  );

  useEffect(() => {
    const ctrl = new AbortController();
    void load(ctrl.signal);
    return () => ctrl.abort();
  }, [load]);

  const persistTimeline = useCallback(
    async (timeline: Timeline) => {
      if (!projectId) return;
      setSaveState('saving');
      try {
        const updated = await updateProject(projectId, { timeline });
        setProject(updated);
        setSaveState('saved');
      } catch {
        setSaveState('error');
      }
    },
    [projectId],
  );

  const updateTimeline = useCallback(
    (timeline: Timeline) => {
      setProject((prev) => (prev ? { ...prev, timeline } : prev));
      pendingTimelineRef.current = timeline;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        const pending = pendingTimelineRef.current;
        pendingTimelineRef.current = null;
        if (pending) void persistTimeline(pending);
      }, AUTOSAVE_DELAY_MS);
    },
    [persistTimeline],
  );

  const flush = useCallback(async () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const pending = pendingTimelineRef.current;
    pendingTimelineRef.current = null;
    if (pending) await persistTimeline(pending);
  }, [persistTimeline]);

  const renameProject = useCallback(
    async (name: string) => {
      if (!projectId) return;
      setSaveState('saving');
      try {
        const updated = await updateProject(projectId, { name });
        setProject(updated);
        setSaveState('saved');
      } catch {
        setSaveState('error');
      }
    },
    [projectId],
  );

  const resizeProject = useCallback(
    async (width: number, height: number) => {
      if (!projectId) return;
      setSaveState('saving');
      try {
        const updated = await updateProject(projectId, { width, height });
        setProject(updated);
        setSaveState('saved');
      } catch {
        setSaveState('error');
      }
    },
    [projectId],
  );

  // Flush pending saves on unmount.
  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      const pending = pendingTimelineRef.current;
      if (pending && projectId) {
        void updateProject(projectId, { timeline: pending });
      }
    };
  }, [projectId]);

  return {
    project,
    loading,
    error,
    saveState,
    updateTimeline,
    renameProject,
    resizeProject,
    flush,
    reload: () => load(),
  };
}
