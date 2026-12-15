import { Canvas, useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';

/*
 * One continuous 3D space behind every page. Each route is a station in it; when the
 * route changes, the camera flies along an arc to the next station instead of the
 * page simply swapping.
 */

const STATIONS: Record<string, { pos: [number, number, number]; look: [number, number, number] }> = {
  '/': { pos: [0, 3, 14], look: [0, 0, 0] },
  '/models': { pos: [-16, 5, 6], look: [-22, 1, -8] },
  '/projects': { pos: [14, 2.5, -4], look: [22, 0, -16] },
  '/metrics': { pos: [-4, 9, -22], look: [-6, 0, -34] },
  '/settings': { pos: [10, 1.4, 18], look: [16, 0.5, 8] },
};

function Field() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const cells = useMemo(() => {
    const out: { x: number; z: number; s: number }[] = [];
    for (let i = -30; i <= 30; i++) for (let j = -30; j <= 30; j++) {
      const s = Math.abs(Math.sin(i * 12.9898 + j * 78.233) * 43758.5453) % 1;
      if (s > 0.86) out.push({ x: i * 1.6, z: j * 1.6, s });
    }
    return out;
  }, []);
  const m = useMemo(() => new THREE.Object3D(), []);
  const col = useMemo(() => new THREE.Color(), []);
  const heat = useMemo(() => new THREE.Color('#ff5b14'), []);
  useFrame((state) => {
    const im = ref.current;
    if (!im) return;
    const t = state.clock.elapsedTime;
    cells.forEach((c, k) => {
      const h = 0.3 + c.s * 2.5 + Math.max(0, Math.sin(c.x * 0.15 + c.z * 0.1 - t * 0.6)) * 2.2;
      m.position.set(c.x, h / 2 - 2, c.z);
      m.scale.set(1, h, 1);
      m.updateMatrix();
      im.setMatrixAt(k, m.matrix);
      const glow = Math.max(0, Math.sin(c.x * 0.15 + c.z * 0.1 - t * 0.6));
      col.set('#262d36').lerp(heat, glow * glow * 0.9 * c.s);
      im.setColorAt(k, col);
    });
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, cells.length]} frustumCulled={false}>
      <boxGeometry args={[1.2, 1, 1.2]} />
      <meshStandardMaterial metalness={0.6} roughness={0.5} />
    </instancedMesh>
  );
}

function Dust() {
  const geom = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const n = 1400;
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      p[i * 3] = (Math.random() - 0.5) * 100;
      p[i * 3 + 1] = Math.random() * 22 - 2;
      p[i * 3 + 2] = (Math.random() - 0.5) * 100;
    }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    return g;
  }, []);
  const ref = useRef<THREE.Points>(null);
  useFrame((_, dt) => { if (ref.current) ref.current.rotation.y += dt * 0.006; });
  return (
    <points ref={ref} geometry={geom}>
      <pointsMaterial size={0.06} color="#9aa3ad" transparent opacity={0.55} sizeAttenuation />
    </points>
  );
}

function Monoliths() {
  const items = useMemo(() => Object.values(STATIONS).map((s, i) => ({ pos: s.look, i })), []);
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  useFrame((state) => {
    const t = state.clock.elapsedTime;
    refs.current.forEach((m, i) => {
      if (!m) return;
      m.rotation.y = t * 0.15 + i;
      m.position.y = items[i].pos[1] + 2.5 + Math.sin(t * 0.7 + i) * 0.3;
    });
  });
  return (
    <>
      {items.map(({ pos, i }) => (
        <group key={i} position={[pos[0], 0, pos[2]]}>
          <mesh ref={(el) => { refs.current[i] = el; }}>
            <octahedronGeometry args={[1.6, 0]} />
            <meshBasicMaterial color="#ff5b14" wireframe transparent opacity={0.35} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.9, 0]}>
            <ringGeometry args={[2.6, 2.66, 96]} />
            <meshBasicMaterial color="#ff5b14" transparent opacity={0.4} />
          </mesh>
        </group>
      ))}
    </>
  );
}

function Flight({ route }: { route: string }) {
  const v = useMemo(() => ({
    from: new THREE.Vector3(...STATIONS['/'].pos), to: new THREE.Vector3(...STATIONS['/'].pos),
    lookFrom: new THREE.Vector3(...STATIONS['/'].look), lookTo: new THREE.Vector3(...STATIONS['/'].look),
    look: new THREE.Vector3(...STATIONS['/'].look), pos: new THREE.Vector3(), route: '/', t: 1,
  }), []);
  useFrame((state, dt) => {
    const key = STATIONS[route] ? route : '/';
    const { camera, pointer } = state;
    if (key !== v.route) {
      v.route = key;
      v.from.copy(camera.position);
      v.lookFrom.copy(v.look);
      v.to.set(...STATIONS[key].pos);
      v.lookTo.set(...STATIONS[key].look);
      v.t = 0;
    }
    v.t = Math.min(1, v.t + dt / 1.6);
    const e = v.t < 0.5 ? 4 * v.t ** 3 : 1 - (-2 * v.t + 2) ** 3 / 2;
    v.pos.lerpVectors(v.from, v.to, e);
    v.pos.y += Math.sin(e * Math.PI) * 6; // climb over the field mid-flight
    const t = state.clock.elapsedTime;
    v.pos.x += Math.sin(t * 0.1) * 0.6 + pointer.x * 0.8;
    v.pos.y += pointer.y * 0.4;
    camera.position.copy(v.pos);
    v.look.lerpVectors(v.lookFrom, v.lookTo, e);
    camera.lookAt(v.look);
  });
  return null;
}

export default function Backdrop({ route }: { route: string }) {
  return (
    <Canvas resize={{ offsetSize: true }} dpr={[0.75, 1]} camera={{ position: STATIONS['/'].pos, fov: 50, far: 120 }} gl={{ antialias: false, alpha: false, powerPreference: 'low-power' }}
      onCreated={({ gl }) => gl.setClearColor('#050607')}>
      <fog attach="fog" args={['#050607', 12, 55]} />
      <ambientLight intensity={0.55} />
      <directionalLight position={[10, 20, 5]} intensity={1.6} color="#c5ccd3" />
      <Field />
      <Dust />
      <Monoliths />
      <Flight route={route} />
    </Canvas>
  );
}
