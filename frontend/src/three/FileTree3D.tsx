import { OrbitControls } from '@react-three/drei';
import { Canvas, useFrame } from '@react-three/fiber';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import { useMemo, useRef, type RefObject } from 'react';
import { LabelProjector, type Anchors } from './Labels';
import * as THREE from 'three';

/*
 * The project as a 3D structure that assembles itself: folders are hubs, files are
 * slabs that drop in from above as the coder writes them. Files named in build errors
 * pulse red until a fix clears them; files changed in the last step run hot.
 */

interface Placed { path: string; name: string; file: boolean; depth: number; pos: THREE.Vector3; parent: THREE.Vector3 | null }

function layout(paths: string[]): Placed[] {
  type Dir = { name: string; path: string; dirs: Map<string, Dir>; files: string[] };
  const root: Dir = { name: 'project', path: '', dirs: new Map(), files: [] };
  for (const p of [...paths].sort()) {
    const parts = p.split('/');
    let d = root;
    parts.slice(0, -1).forEach((part, i) => {
      if (!d.dirs.has(part)) d.dirs.set(part, { name: part, path: parts.slice(0, i + 1).join('/'), dirs: new Map(), files: [] });
      d = d.dirs.get(part)!;
    });
    d.files.push(p);
  }
  const out: Placed[] = [];
  const walk = (d: Dir, pos: THREE.Vector3, depth: number, parent: THREE.Vector3 | null, arcFrom: number, arcTo: number) => {
    out.push({ path: d.path || '/', name: d.name, file: false, depth, pos, parent });
    const kids: ({ dir: Dir } | { file: string })[] = [...[...d.dirs.values()].map((dir) => ({ dir })), ...d.files.map((file) => ({ file }))];
    const radius = 1.6 + depth * 1.1 + kids.length * 0.08;
    kids.forEach((k, i) => {
      const a = arcFrom + ((i + 0.5) / kids.length) * (arcTo - arcFrom);
      const child = new THREE.Vector3(pos.x * 0.25 + Math.cos(a) * radius, pos.y - 1.5, pos.z * 0.25 + Math.sin(a) * radius);
      if ('dir' in k) {
        const span = (arcTo - arcFrom) / kids.length;
        walk(k.dir, child, depth + 1, pos, a - span * 0.9, a + span * 0.9);
      } else {
        out.push({ path: k.file, name: k.file.split('/').pop() ?? k.file, file: true, depth: depth + 1, pos: child, parent: pos });
      }
    });
  };
  walk(root, new THREE.Vector3(0, 2.4, 0), 0, null, 0, Math.PI * 2);
  return out;
}

const COL = {
  steel: new THREE.Color('#3a424d'),
  heat: new THREE.Color('#ff5b14').multiplyScalar(2.2),
  fail: new THREE.Color('#ff4d5e').multiplyScalar(2.6),
  ice: new THREE.Color('#a8e6ff').multiplyScalar(1.6),
  dir: new THREE.Color('#9aa3ad'),
};

function Item({ item, error, changed, active, onPick, anchors }: { item: Placed; error: boolean; changed: boolean; active: boolean; onPick: (p: string) => void; anchors: RefObject<Anchors> }) {
  const mesh = useRef<THREE.Mesh>(null);
  const born = useRef<number | null>(null);
  const col = useMemo(() => new THREE.Color(), []);
  const lineGeom = useMemo(() => new THREE.BufferGeometry(), []);
  const line = useMemo(() => new THREE.Line(lineGeom, new THREE.LineBasicMaterial({ transparent: true, toneMapped: false })), [lineGeom]);
  const cur = useMemo(() => item.pos.clone().add(new THREE.Vector3(0, 7, 0)), [item]);

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    if (born.current === null) born.current = t + item.depth * 0.12;
    const m = mesh.current;
    if (!m) return;
    const live = t >= born.current;
    if (live) cur.lerp(item.pos, 1 - Math.exp(-dt * 4.5));
    m.position.copy(cur);
    m.scale.setScalar(THREE.MathUtils.damp(m.scale.x, live ? 1 : 0, 5, dt));
    m.rotation.y = item.file ? Math.atan2(cur.x, cur.z) + Math.sin(t * 0.6 + item.depth) * 0.08 : t * 0.4;
    const mat = m.material as THREE.MeshStandardMaterial;
    if (error) col.copy(COL.fail).multiplyScalar(0.55 + 0.45 * Math.abs(Math.sin(t * 4)));
    else if (active) col.copy(COL.ice);
    else if (changed) col.copy(COL.heat).multiplyScalar(0.5 + 0.2 * Math.sin(t * 3));
    else col.copy(item.file ? COL.steel : COL.dir).multiplyScalar(0.25);
    mat.emissive.copy(col);
    if (item.parent) {
      lineGeom.setFromPoints([item.parent, cur]);
      const lm = line.material as THREE.LineBasicMaterial;
      lm.color.copy(error ? COL.fail : changed ? COL.heat : COL.steel);
      lm.opacity = error || changed ? 0.8 : 0.4;
    }
  });

  return (
    <group>
      {item.parent && <primitive object={line} />}
      <mesh ref={mesh} scale={0} onClick={(e) => { e.stopPropagation(); if (item.file) onPick(item.path); }}
        onPointerOver={() => { if (item.file) document.body.style.cursor = 'pointer'; }} onPointerOut={() => { document.body.style.cursor = ''; }}>
        {item.file ? <boxGeometry args={[0.62, 0.42, 0.06]} /> : <octahedronGeometry args={[0.26, 0]} />}
        <meshStandardMaterial color="#161a1f" metalness={0.7} roughness={0.35} toneMapped={false} />
        <object3D position={[0, item.file ? -0.32 : -0.4, 0]} ref={(o) => { if (o) anchors.current.set(item.path, o); else anchors.current.delete(item.path); }} />
      </mesh>
    </group>
  );
}

export default function FileTree3D({ files, errors, changed, active, onPick }: {
  files: string[]; errors: Set<string>; changed: string[]; active: string | null; onPick: (path: string) => void;
}) {
  const items = useMemo(() => layout(files), [files]);
  const layer = useRef<HTMLDivElement>(null);
  const anchors = useRef<Anchors>(new Map());
  const depth = items.reduce((m, i) => Math.max(m, i.depth), 0);
  return (
    <div className="relative size-full">
    <Canvas resize={{ offsetSize: true }} dpr={[1, 1.5]} camera={{ position: [0, 3 - depth * 0.6, 9 + depth * 1.2], fov: 45 }} gl={{ antialias: true, alpha: true }}>
      <ambientLight intensity={0.5} />
      <directionalLight position={[4, 8, 6]} intensity={1.2} />
      {items.map((it) => (
        <Item key={it.path} item={it} error={errors.has(it.path)} changed={changed.includes(it.path)} active={active === it.path} onPick={onPick} anchors={anchors} />
      ))}
      <gridHelper args={[30, 60, '#20252c', '#0f1215']} position={[0, 2.4 - (depth + 1) * 1.5 - 0.6, 0]} />
      <LabelProjector layer={layer} anchors={anchors} />
      <OrbitControls enablePan={false} autoRotate autoRotateSpeed={0.6} minDistance={4} maxDistance={24} target={[0, 2.4 - depth * 0.75, 0]} />
      <EffectComposer multisampling={0}>
        <Bloom intensity={0.9} luminanceThreshold={0.75} mipmapBlur />
      </EffectComposer>
    </Canvas>
    <div ref={layer} className="pointer-events-none absolute inset-0 overflow-hidden">
      {items.map((it) => {
        const err = errors.has(it.path);
        const tone = err ? 'text-fail' : active === it.path ? 'text-ice' : changed.includes(it.path) ? 'text-heat-soft' : it.file ? 'text-steel-300' : 'uppercase tracking-[0.18em] text-steel-100';
        return <div key={it.path} data-anchor={it.path} className={`absolute left-0 top-0 whitespace-nowrap font-mono text-[11.5px] opacity-0 ${tone}`}>{it.file ? it.name : `${it.name}/`}{err && ' !'}</div>;
      })}
    </div>
    </div>
  );
}
