import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';

/*
 * The foundry floor: a field of steel pillars that ripple, rise under the cursor
 * and heat up as the agent pipeline advances. In the middle, a tower grows one
 * block per generated file; it turns red when a build fails and recovers after a fix.
 */

export type BuildState = 'none' | 'ok' | 'fail';

export interface ForgeSceneProps {
  /** 0..1 share of pipeline stages completed */
  progress: number;
  running: boolean;
  files: number;
  build: BuildState;
  /** hero = wide dramatic camera, work = calm background */
  mode: 'hero' | 'work';
}

const GRID = 46;
const STEP = 0.42;
const HOLE = 1.25;

const STEEL = new THREE.Color('#1a1f26');
const STEEL_HI = new THREE.Color('#3a424d');
const HEAT = new THREE.Color('#ff5b14').multiplyScalar(2.6);
const HEAT_DIM = new THREE.Color('#ff5b14').multiplyScalar(0.55);
const FAIL = new THREE.Color('#ff4d5e').multiplyScalar(2.4);
const ICE = new THREE.Color('#a8e6ff').multiplyScalar(1.8);

/** Cursor position in normalized device coordinates, tracked on window so overlays don't block it. */
function usePointerNdc() {
  const ndc = useRef(new THREE.Vector2(10, 10));
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const r = gl.domElement.getBoundingClientRect();
      ndc.current.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    };
    const onLeave = () => ndc.current.set(10, 10);
    window.addEventListener('pointermove', onMove);
    document.addEventListener('pointerleave', onLeave);
    return () => {
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerleave', onLeave);
    };
  }, [gl]);
  return ndc;
}

function Field({ progress, running, build }: Pick<ForgeSceneProps, 'progress' | 'running' | 'build'>) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const ndc = usePointerNdc();
  const camera = useThree((s) => s.camera);

  const cells = useMemo(() => {
    const out: { x: number; z: number; r: number; seed: number }[] = [];
    const half = ((GRID - 1) * STEP) / 2;
    for (let i = 0; i < GRID; i++) {
      for (let j = 0; j < GRID; j++) {
        const x = i * STEP - half;
        const z = j * STEP - half;
        const r = Math.hypot(x, z);
        if (r < HOLE || r > half) continue;
        out.push({ x, z, r, seed: Math.abs((Math.sin(i * 12.9898 + j * 78.233) * 43758.5453) % 1) });
      }
    }
    return out;
  }, []);

  const tmp = useMemo(() => ({
    m: new THREE.Object3D(), c: new THREE.Color(), ray: new THREE.Raycaster(), plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
    hit: new THREE.Vector3(), far: new THREE.Vector3(999, 0, 999), cursor: new THREE.Vector3(999, 0, 999), heat: 0, fail: 0,
  }), []);

  useFrame((state, dt) => {
    const im = mesh.current;
    if (!im) return;
    const t = state.clock.elapsedTime;
    const maxR = ((GRID - 1) * STEP) / 2;

    tmp.ray.setFromCamera(ndc.current, camera);
    if (Math.abs(ndc.current.x) <= 1 && tmp.ray.ray.intersectPlane(tmp.plane, tmp.hit)) tmp.cursor.lerp(tmp.hit, 0.18);
    else tmp.cursor.lerp(tmp.far, 0.02);

    tmp.heat = THREE.MathUtils.damp(tmp.heat, progress, 2, dt);
    tmp.fail = THREE.MathUtils.damp(tmp.fail, build === 'fail' ? 1 : 0, 3, dt);
    const heatR = HOLE + tmp.heat * (maxR - HOLE);
    const scanR = running ? HOLE + ((t * 2.6) % (maxR - HOLE + 2)) : -10;

    for (let k = 0; k < cells.length; k++) {
      const { x, z, r, seed } = cells[k];
      const wave = Math.sin(r * 1.35 - t * 1.6) * 0.16 + Math.sin(x * 0.7 + t * 0.6) * Math.cos(z * 0.6 - t * 0.4) * 0.12;
      const dc = Math.hypot(x - tmp.cursor.x, z - tmp.cursor.z);
      const lift = Math.exp(-(dc * dc) / 1.3) * 1.6;
      const scan = Math.exp(-((r - scanR) ** 2) / 0.12);
      const h = 0.18 + seed * 0.12 + Math.max(0, wave + 0.2) + lift + scan * 0.9;

      tmp.m.position.set(x, h / 2, z);
      tmp.m.scale.set(1, h, 1);
      tmp.m.updateMatrix();
      im.setMatrixAt(k, tmp.m.matrix);

      tmp.c.copy(STEEL).lerp(STEEL_HI, Math.min(1, lift * 0.5 + seed * 0.3));
      if (r < heatR) tmp.c.lerp(HEAT_DIM, 0.55 * (1 - (r / heatR) * 0.6));
      tmp.c.lerp(tmp.fail > 0.01 ? FAIL : HEAT, Math.min(1, scan * 0.9 + lift * 0.28));
      if (tmp.fail > 0.01 && r < heatR) tmp.c.lerp(FAIL, tmp.fail * 0.35 * (0.6 + 0.4 * Math.sin(t * 8 + r)));
      im.setColorAt(k, tmp.c);
    }
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
  });

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, cells.length]} frustumCulled={false}>
      <boxGeometry args={[STEP * 0.84, 1, STEP * 0.84]} />
      <meshStandardMaterial roughness={0.55} metalness={0.65} />
    </instancedMesh>
  );
}

function Tower({ files, build, running }: Pick<ForgeSceneProps, 'files' | 'build' | 'running'>) {
  const group = useRef<THREE.Group>(null);
  const blocks = useRef<(THREE.Mesh | null)[]>([]);
  const count = Math.min(files, 36);
  const color = useMemo(() => new THREE.Color(), []);

  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    if (group.current) group.current.rotation.y += dt * (running ? 0.5 : 0.15);
    blocks.current.forEach((b, i) => {
      if (!b) return;
      const target = i < count ? 1 : 0;
      const s = THREE.MathUtils.damp(b.scale.x, target, 6 - Math.min(4, i * 0.05), dt);
      b.scale.setScalar(s);
      b.position.y = 0.2 + i * 0.26 + (1 - s) * 1.5;
      b.rotation.y = i * 0.22 + Math.sin(t * 0.8 + i * 0.4) * 0.04;
      const mat = b.material as THREE.MeshStandardMaterial;
      const top = i === count - 1;
      if (build === 'fail') color.copy(FAIL).multiplyScalar(0.5 + 0.5 * Math.abs(Math.sin(t * 5 + i * 0.3)));
      else if (build === 'ok') color.copy(top ? ICE : STEEL_HI).lerp(HEAT_DIM, top ? 0 : 0.25);
      else color.copy(top && running ? HEAT : STEEL_HI).lerp(HEAT, running ? 0.15 + 0.15 * Math.sin(t * 3 - i * 0.5) : 0);
      mat.emissive.copy(color).multiplyScalar(build === 'ok' && !top ? 0.1 : 0.6);
      mat.color.copy(STEEL_HI);
    });
  });

  return (
    <group ref={group}>
      {Array.from({ length: 36 }, (_, i) => (
        <mesh key={i} ref={(el) => { blocks.current[i] = el; }} scale={0}>
          <boxGeometry args={[1.25 - i * 0.012, 0.2, 1.25 - i * 0.012]} />
          <meshStandardMaterial roughness={0.35} metalness={0.8} toneMapped={false} />
        </mesh>
      ))}
      {/* base plate */}
      <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.95, 1.05, 64]} />
        <meshBasicMaterial color={build === 'fail' ? FAIL : HEAT} toneMapped={false} />
      </mesh>
    </group>
  );
}

function Rig({ mode, files }: { mode: ForgeSceneProps['mode']; files: number }) {
  const camera = useThree((s) => s.camera);
  const ndc = usePointerNdc();
  const v = useMemo(() => ({ look: new THREE.Vector3(), target: new THREE.Vector3(), aim: new THREE.Vector3(), px: 0, py: 0 }), []);
  useFrame((state, dt) => {
    const t = state.clock.elapsedTime;
    const inside = Math.abs(ndc.current.x) <= 1 && Math.abs(ndc.current.y) <= 1;
    v.px = THREE.MathUtils.damp(v.px, inside ? ndc.current.x : 0, 2, dt);
    v.py = THREE.MathUtils.damp(v.py, inside ? ndc.current.y : 0, 2, dt);
    const radius = mode === 'hero' ? 11.5 : 7.2;
    const height = mode === 'hero' ? 6.2 : 4.6;
    const a = t * 0.05 + v.px * 0.25;
    v.target.set(Math.sin(a) * radius, height + v.py * 1.2, Math.cos(a) * radius);
    camera.position.lerp(v.target, 1 - Math.exp(-dt * 1.5));
    v.aim.set(0, mode === 'hero' ? 0.4 : Math.min(3.5, 0.8 + files * 0.1), 0);
    v.look.lerp(v.aim, 0.05);
    camera.lookAt(v.look);
  });
  return null;
}

export default function ForgeScene(props: ForgeSceneProps) {
  return (
    <Canvas resize={{ offsetSize: true }}
      dpr={[1, 1.5]}
      camera={{ position: [0, 14, 18], fov: 38 }}
      gl={{ antialias: false, alpha: false, powerPreference: 'high-performance' }}
      onCreated={({ gl }) => gl.setClearColor('#050607')}
    >
      <fog attach="fog" args={['#050607', 9, 24]} />
      <ambientLight intensity={0.25} />
      <directionalLight position={[6, 10, 4]} intensity={1.4} color="#c5ccd3" />
      <pointLight position={[0, 2.5, 0]} intensity={props.running ? 30 : 12} distance={9} color={props.build === 'fail' ? '#ff4d5e' : '#ff5b14'} />
      <Field progress={props.progress} running={props.running} build={props.build} />
      <Tower files={props.files} build={props.build} running={props.running} />
      <Rig mode={props.mode} files={props.files} />
      <EffectComposer multisampling={0}>
        <Bloom intensity={0.9} luminanceThreshold={0.85} luminanceSmoothing={0.2} mipmapBlur />
        <Vignette eskil={false} offset={0.25} darkness={0.85} />
      </EffectComposer>
    </Canvas>
  );
}
