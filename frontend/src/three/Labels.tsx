import { useFrame, useThree } from '@react-three/fiber';
import type { RefObject } from 'react';
import * as THREE from 'three';

/*
 * Screen-space labels for 3D objects. The labels are plain DOM nodes laid over the
 * canvas; each frame this projects every anchor and moves its label with a transform,
 * so labels track the scene without any React re-render.
 */

export type Anchors = Map<string, THREE.Object3D>;

const v = new THREE.Vector3();
const sc = new THREE.Vector3();

export function LabelProjector({ layer, anchors, offsetY = 0 }: { layer: RefObject<HTMLDivElement | null>; anchors: RefObject<Anchors>; offsetY?: number }) {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  useFrame(() => {
    const el = layer.current;
    if (!el) return;
    for (const child of Array.from(el.children) as HTMLElement[]) {
      const obj = anchors.current.get(child.dataset.anchor ?? '');
      if (!obj) { child.style.opacity = '0'; continue; }
      obj.getWorldScale(sc);
      obj.getWorldPosition(v);
      v.project(camera);
      const visible = v.z < 1 && sc.x > 0.2;
      const x = (v.x * 0.5 + 0.5) * size.width;
      const y = (-v.y * 0.5 + 0.5) * size.height + offsetY;
      child.style.transform = `translate(-50%, 0) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      child.style.opacity = visible ? '1' : '0';
      child.style.zIndex = String(Math.round((1 - v.z) * 1000));
    }
  });
  return null;
}
