import { Canvas, useFrame } from '@react-three/fiber';
import { Edges, Line, OrbitControls } from '@react-three/drei';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { CatalogModel } from '../lib/types';
import { PROVIDER_COLORS, PROVIDER_LABELS, shortModel } from '../lib/utils';

/* 3D capability space: x = coding, y = reasoning, z = speed (each 0..10). */
const S = 3.2;
const map = (v: number) => (v / 10) * 2 * S - S;

/** Same-family models share a profile; spread them a little so each stays clickable. */
function jitter(id: string, axis: number) {
  let h = 2166136261 ^ axis;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (((h >>> 0) % 1000) / 1000 - 0.5) * 0.45;
}

/* Text drawn into a canvas texture: no font download and no extra React roots inside the scene. */
function SpriteLabel({ text, position, color = '#9aa3ad', height = 0.22 }: { text: string; position: [number, number, number]; color?: string; height?: number }) {
  const texture = useMemo(() => {
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d');
    const font = '500 44px "Geist Mono Variable", ui-monospace, monospace';
    if (!ctx) return null;
    ctx.font = font;
    c.width = Math.ceil(ctx.measureText(text).width) + 16;
    c.height = 64;
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 8, 34);
    const t = new THREE.CanvasTexture(c);
    t.anisotropy = 4;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, [text, color]);
  useEffect(() => () => texture?.dispose(), [texture]);
  if (!texture) return null;
  const aspect = texture.image.width / texture.image.height;
  return (
    <sprite position={position} scale={[height * aspect, height, 1]}>
      <spriteMaterial map={texture} transparent depthWrite={false} toneMapped={false} />
    </sprite>
  );
}

function Axis({ from, to, label }: { from: [number, number, number]; to: [number, number, number]; label: string }) {
  return (
    <group>
      <Line points={[from, to]} color="#4a525d" lineWidth={1} />
      <SpriteLabel text={label.toUpperCase()} position={to} />
    </group>
  );
}

function Node({ m, selected, onPick, onHover }: { m: CatalogModel; selected: boolean; onPick: (m: CatalogModel) => void; onHover: (m: CatalogModel | null) => void }) {
  const ref = useRef<THREE.Mesh>(null);
  const [hover, setHover] = useState(false);
  const pos = useMemo(() => new THREE.Vector3(map(m.profile.coding) + jitter(m.model, 1), map(m.profile.reasoning) + jitter(m.model, 2), map(m.profile.speed) + jitter(m.model, 3)), [m]);
  const size = 0.1 + Math.min(1, m.profile.context_k / 400) * 0.14;
  const color = PROVIDER_COLORS[m.provider] ?? '#9aa3ad';
  useFrame((state, dt) => {
    if (!ref.current) return;
    ref.current.rotation.y += dt * (selected || hover ? 2 : 0.4);
    const target = selected || hover ? 1.8 : 1;
    ref.current.scale.lerp(new THREE.Vector3(target, target, target), 0.15);
    ref.current.position.y = pos.y + Math.sin(state.clock.elapsedTime * 1.2 + pos.x * 3) * 0.04;
  });
  return (
    <group>
      <mesh ref={ref} position={pos}
        onPointerOver={(e) => { e.stopPropagation(); setHover(true); onHover(m); document.body.style.cursor = 'pointer'; }}
        onPointerOut={() => { setHover(false); onHover(null); document.body.style.cursor = ''; }}
        onClick={(e) => { e.stopPropagation(); onPick(m); }}>
        <boxGeometry args={[size, size, size]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={selected ? 2.2 : 0.6} toneMapped={false} metalness={0.4} roughness={0.4} />
        {selected && <Edges scale={1.9} color="#ff5b14" />}
      </mesh>
      {/* drop line to the floor */}
      <Line points={[[pos.x, pos.y, pos.z], [pos.x, -S, pos.z]]} color={selected ? '#ff5b14' : '#20252c'} lineWidth={1} transparent opacity={selected ? 0.9 : 0.6} />
      {selected && <SpriteLabel text={shortModel(m.model)} position={[pos.x, pos.y + 0.38, pos.z]} color="#ff8a4c" height={0.2} />}
    </group>
  );
}

export default function ModelMap({ models, picked, onPick }: { models: CatalogModel[]; picked: CatalogModel | null; onPick: (m: CatalogModel) => void }) {
  const [hovered, setHovered] = useState<CatalogModel | null>(null);
  const floor = useMemo(() => {
    const lines: [number, number, number][][] = [];
    for (let i = 0; i <= 10; i++) {
      const v = map(i);
      lines.push([[v, -S, -S], [v, -S, S]], [[-S, -S, v], [S, -S, v]]);
    }
    return lines;
  }, []);
  return (
    <div className="relative size-full">
    <Canvas resize={{ offsetSize: true }} camera={{ position: [7.5, 4.5, 7.5], fov: 40 }} dpr={[1, 1.5]} gl={{ antialias: true }} onCreated={({ gl }) => gl.setClearColor('#08090b')}>
      <ambientLight intensity={0.5} />
      <directionalLight position={[5, 8, 3]} intensity={1} />
      {floor.map((pts, i) => <Line key={i} points={pts} color="#161a1f" lineWidth={1} />)}
      <mesh>
        <boxGeometry args={[2 * S, 2 * S, 2 * S]} />
        <meshBasicMaterial visible={false} />
        <Edges color="#2c323a" />
      </mesh>
      <Axis from={[-S, -S, -S]} to={[S + 0.6, -S, -S]} label="coding" />
      <Axis from={[-S, -S, -S]} to={[-S, S + 0.6, -S]} label="reasoning" />
      <Axis from={[-S, -S, -S]} to={[-S, -S, S + 0.6]} label="speed" />
      {models.map((m) => (
        <Node key={m.provider + m.model} m={m} selected={!!picked && picked.provider === m.provider && picked.model === m.model} onPick={onPick} onHover={setHovered} />
      ))}
      <OrbitControls enablePan={false} autoRotate autoRotateSpeed={0.5} minDistance={6} maxDistance={16} />
      <EffectComposer multisampling={0}>
        <Bloom intensity={0.7} luminanceThreshold={0.9} mipmapBlur />
      </EffectComposer>
    </Canvas>
      {hovered && (
        <div className="pointer-events-none absolute right-3 top-3 border border-steel-600 bg-steel-950/95 px-3 py-2 font-mono text-[11px] text-steel-100">
          <span className="text-heat">{PROVIDER_LABELS[hovered.provider]}</span> {shortModel(hovered.model)}
          <div className="mt-0.5 text-steel-500">coding {hovered.profile.coding} / reasoning {hovered.profile.reasoning} / speed {hovered.profile.speed} / {hovered.profile.context_k}k</div>
        </div>
      )}
    </div>
  );
}
