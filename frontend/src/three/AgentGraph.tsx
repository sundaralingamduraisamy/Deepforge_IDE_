import { Canvas, useFrame } from '@react-three/fiber';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import { useMemo, useRef } from 'react';
import { LabelProjector, type Anchors } from './Labels';
import * as THREE from 'three';
import type { Selection, StageId, StageStatus } from '../lib/types';
import { shortModel } from '../lib/utils';
import type { StageState } from '../store/studio';

/*
 * The agent graph: each agent is a machined node on a tilted loop. The active node
 * spins up and heats, data packets travel the links into it, and the fixer loop
 * back to the builder lights up while repairs run.
 */

interface AgentNode { id: StageId; label: string; role?: keyof Selection['roles']; pos: [number, number, number] }

const NODES: AgentNode[] = [
  { id: 'scout', label: 'Scout', pos: [-4.2, 0.2, 0.6] },
  { id: 'plan', label: 'Architect', role: 'architect', pos: [-2.2, 0.9, -0.8] },
  { id: 'generate', label: 'Coder', role: 'coder', pos: [0, 0.2, 0.4] },
  { id: 'build', label: 'Builder', pos: [2.2, 0.9, -0.8] },
  { id: 'preview', label: 'Preview', pos: [4.2, 0.2, 0.6] },
  { id: 'fix', label: 'Fixer', role: 'fixer', pos: [1.1, -1.5, 1.1] },
];

const LINKS: [StageId, StageId][] = [['scout', 'plan'], ['plan', 'generate'], ['generate', 'build'], ['build', 'preview'], ['build', 'fix'], ['fix', 'build']];

const C = {
  steel: new THREE.Color('#2c323a'),
  steelHi: new THREE.Color('#6f7884'),
  heat: new THREE.Color('#ff5b14'),
  ok: new THREE.Color('#a8e6ff'),
  fail: new THREE.Color('#ff4d5e'),
};

function statusColor(status: StageStatus | undefined): THREE.Color {
  if (status === 'running') return C.heat;
  if (status === 'done') return C.ok;
  if (status === 'error') return C.fail;
  return C.steel;
}

function curveFor(a: AgentNode, b: AgentNode, back: boolean): THREE.QuadraticBezierCurve3 {
  const pa = new THREE.Vector3(...a.pos);
  const pb = new THREE.Vector3(...b.pos);
  const mid = pa.clone().lerp(pb, 0.5);
  mid.y += back ? -0.9 : 0.7;
  if (back) mid.z += 0.8;
  return new THREE.QuadraticBezierCurve3(pa, mid, pb);
}

function Link({ from, to, stages }: { from: AgentNode; to: AgentNode; stages: Record<StageId, StageState> }) {
  const back = from.id === 'fix';
  const curve = useMemo(() => curveFor(from, to, back || (from.id === 'build' && to.id === 'fix')), [from, to, back]);
  const geom = useMemo(() => new THREE.TubeGeometry(curve, 48, 0.018, 6, false), [curve]);
  const packets = useRef<(THREE.Mesh | null)[]>([]);
  const mat = useRef<THREE.MeshBasicMaterial>(null);
  const target = stages[to.id]?.status;
  const source = stages[from.id]?.status;
  const live = target === 'running' && (source === 'done' || source === 'error' || from.id === 'fix' || to.id === 'fix');
  const traversed = source === 'done' && (target === 'done' || target === 'running');
  const p = useMemo(() => new THREE.Vector3(), []);

  useFrame((state) => {
    const t = state.clock.elapsedTime;
    if (mat.current) {
      mat.current.color.copy(live ? C.heat : traversed ? C.steelHi : C.steel);
      mat.current.opacity = live ? 0.9 : traversed ? 0.55 : 0.3;
    }
    packets.current.forEach((m, i) => {
      if (!m) return;
      m.visible = live;
      if (!live) return;
      const u = (t * 0.55 + i / packets.current.length) % 1;
      curve.getPoint(u, p);
      m.position.copy(p);
      m.scale.setScalar(0.7 + Math.sin(u * Math.PI) * 0.6);
    });
  });

  return (
    <group>
      <mesh geometry={geom}>
        <meshBasicMaterial ref={mat} transparent toneMapped={false} />
      </mesh>
      {Array.from({ length: 4 }, (_, i) => (
        <mesh key={i} ref={(el) => { packets.current[i] = el; }} visible={false}>
          <sphereGeometry args={[0.06, 12, 12]} />
          <meshBasicMaterial color={new THREE.Color('#ff8a4c').multiplyScalar(3)} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}

function Node({ node, status, anchors }: { node: AgentNode; status: StageStatus | undefined; anchors: React.RefObject<Anchors> }) {
  const shell = useRef<THREE.Mesh>(null);
  const core = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);
  const col = useMemo(() => new THREE.Color(), []);
  const active = status === 'running';

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    if (shell.current) {
      shell.current.rotation.y += dt * (active ? 2.2 : 0.25);
      shell.current.rotation.x = Math.sin(t * 0.5 + node.pos[0]) * 0.3;
    }
    col.copy(statusColor(status));
    if (core.current) {
      const m = core.current.material as THREE.MeshStandardMaterial;
      const pulse = active ? 2.4 + Math.sin(t * 6) * 0.8 : status === 'done' ? 1.1 : status === 'error' ? 2 : 0.25;
      m.emissive.copy(col).multiplyScalar(pulse);
      core.current.scale.setScalar(THREE.MathUtils.damp(core.current.scale.x, active ? 1.2 : 1, 6, dt));
    }
    if (ring.current) {
      ring.current.rotation.z += dt * (active ? 1.5 : 0.2);
      const m = ring.current.material as THREE.MeshBasicMaterial;
      m.color.copy(col).multiplyScalar(active ? 2.5 : 1);
      m.opacity = active ? 0.95 : status && status !== 'idle' ? 0.55 : 0.2;
      const s = active ? 1 + ((t * 0.8) % 1) * 0.5 : 1;
      ring.current.scale.setScalar(s);
    }
  });

  return (
    <group position={node.pos}>
      <mesh ref={core}>
        <icosahedronGeometry args={[0.22, 1]} />
        <meshStandardMaterial color="#14181d" metalness={0.8} roughness={0.3} toneMapped={false} />
      </mesh>
      <mesh ref={shell}>
        <octahedronGeometry args={[0.46, 0]} />
        <meshBasicMaterial color={active ? '#ff8a4c' : '#4a525d'} wireframe transparent opacity={active ? 0.9 : 0.45} />
      </mesh>
      <mesh ref={ring} rotation={[Math.PI / 2.4, 0, 0]}>
        <torusGeometry args={[0.62, 0.012, 8, 64]} />
        <meshBasicMaterial transparent toneMapped={false} />
      </mesh>
      <object3D position={[0, -0.72, 0]} ref={(o) => { if (o) anchors.current.set(node.id, o); else anchors.current.delete(node.id); }} />
    </group>
  );
}

function Rig() {
  const goal = useMemo(() => new THREE.Vector3(), []);
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    const { camera, pointer } = state;
    camera.position.lerp(goal.set(Math.sin(t * 0.12) * 1.2 + pointer.x * 1.5, 2.4 + pointer.y * 0.8, 9.6), 0.04);
    camera.lookAt(0, 0, 0);
  });
  return null;
}

export default function AgentGraph({ stages, selection }: { stages: Record<StageId, StageState>; selection: Selection | null }) {
  const layer = useRef<HTMLDivElement>(null);
  const anchors = useRef<Anchors>(new Map());
  const byId = useMemo(() => Object.fromEntries(NODES.map((n) => [n.id, n])) as Record<StageId, AgentNode>, []);
  // The architect node covers both the classify and plan steps.
  const view = useMemo(() => (stages.classify?.status === 'running' ? { ...stages, plan: stages.classify } : stages), [stages]);
  return (
    <div className="relative size-full">
    <Canvas resize={{ offsetSize: true }} dpr={[1, 1.5]} camera={{ position: [0, 2.4, 9.6], fov: 42 }} gl={{ antialias: true, alpha: true }}>
      <ambientLight intensity={0.4} />
      <pointLight position={[0, 4, 4]} intensity={30} color="#c5ccd3" />
      {LINKS.map(([a, b]) => <Link key={a + b} from={byId[a]} to={byId[b]} stages={view} />)}
      {NODES.map((n) => <Node key={n.id} node={n} status={view[n.id]?.status} anchors={anchors} />)}
      <LabelProjector layer={layer} anchors={anchors} />
      <gridHelper args={[16, 32, '#20252c', '#111418']} position={[0, -2.2, 0]} />
      <Rig />
      <EffectComposer multisampling={0}>
        <Bloom intensity={1.1} luminanceThreshold={0.7} luminanceSmoothing={0.2} mipmapBlur />
      </EffectComposer>
    </Canvas>
    <div ref={layer} className="pointer-events-none absolute inset-0 overflow-hidden">
      {NODES.map((n) => {
        const status = view[n.id]?.status;
        const active = status === 'running';
        const pick = n.role && selection?.roles[n.role]?.primary;
        const model = pick ? shortModel(pick.model) : n.id === 'scout' && selection ? `${selection.candidates_considered} models` : undefined;
        return (
          <div key={n.id} data-anchor={n.id} className="absolute left-0 top-0 w-32 text-center font-mono leading-tight opacity-0">
            <div className={`text-[11px] uppercase tracking-[0.2em] ${active ? 'text-heat' : status === 'done' ? 'text-steel-100' : status === 'error' ? 'text-fail' : 'text-steel-500'}`}>{n.label}</div>
            {model && <div className="truncate text-[10.5px] text-steel-400">{model}</div>}
            {active && view[n.id]?.message && <div className="truncate text-[10.5px] text-heat-soft">{view[n.id]?.message}</div>}
          </div>
        );
      })}
    </div>
    </div>
  );
}
