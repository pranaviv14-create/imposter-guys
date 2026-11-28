import { useEffect } from 'react';
import type { SceneSpec, Stage } from '../three/Stage';

let stage: Stage | null = null;
let pending: SceneSpec | null = null;

export function setStage(s: Stage | null) {
  stage = s;
  if (s && pending) s.apply(pending);
}
export function getStage() { return stage; }

/** Declares what the 3D stage should show while the calling component is mounted. */
export function useScene(spec: SceneSpec) {
  useEffect(() => {
    pending = spec;
    stage?.apply(spec);
  }, [spec]);
}
