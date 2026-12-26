"use client";

import React, { useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { Float, Sparkles } from "@react-three/drei";
import * as THREE from "three";

function BotanicalLeafMesh({
  position,
  rotation,
  scale,
  color,
  speed = 1,
}: {
  position: [number, number, number];
  rotation: [number, number, number];
  scale: number;
  color: string;
  speed?: number;
}) {
  const meshRef = useRef<THREE.Mesh>(null);

  const geometry = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.bezierCurveTo(0.48, 0.36, 0.58, 1.28, 0, 2.12);
    shape.bezierCurveTo(-0.58, 1.28, -0.48, 0.36, 0, 0);

    const extrude = new THREE.ExtrudeGeometry(shape, {
      depth: 0.036,
      bevelEnabled: true,
      bevelThickness: 0.022,
      bevelSize: 0.018,
      bevelSegments: 3,
      curveSegments: 22,
    });
    extrude.center();
    return extrude;
  }, []);

  useFrame((state) => {
    if (!meshRef.current) return;
    const t = state.clock.elapsedTime * speed;
    meshRef.current.rotation.z = rotation[2] + Math.sin(t * 0.42) * 0.075;
    meshRef.current.rotation.y = rotation[1] + Math.cos(t * 0.3) * 0.14;
  });

  return (
    <mesh ref={meshRef} geometry={geometry} position={position} rotation={rotation} scale={scale}>
      <meshPhysicalMaterial
        color={color}
        roughness={0.32}
        metalness={0.08}
        transmission={0.2}
        thickness={0.48}
        clearcoat={0.42}
        clearcoatRoughness={0.28}
      />
    </mesh>
  );
}

function LeafCluster() {
  const groupRef = useRef<THREE.Group>(null);

  useFrame((state) => {
    if (!groupRef.current) return;
    const pointerX = state.pointer.x * 0.18;
    const pointerY = state.pointer.y * 0.1;
    groupRef.current.rotation.y = THREE.MathUtils.lerp(
      groupRef.current.rotation.y,
      state.clock.elapsedTime * 0.1 + pointerX,
      0.03
    );
    groupRef.current.rotation.x = THREE.MathUtils.lerp(
      groupRef.current.rotation.x,
      pointerY,
      0.03
    );
  });

  return (
    <Float speed={1.05} rotationIntensity={0.18} floatIntensity={0.3}>
      <group ref={groupRef}>
        <BotanicalLeafMesh
          position={[-0.08, 0.2, 0]}
          rotation={[0.2, 0.1, -0.22]}
          scale={1.1}
          color="#1B6B4F"
          speed={0.85}
        />
        <BotanicalLeafMesh
          position={[0.78, -0.2, -0.35]}
          rotation={[0.35, -0.72, -0.86]}
          scale={0.8}
          color="#3CA37A"
          speed={1.02}
        />
        <BotanicalLeafMesh
          position={[-0.82, -0.34, 0.28]}
          rotation={[-0.18, 0.65, 0.72]}
          scale={0.72}
          color="#7FA18C"
          speed={0.74}
        />
        <BotanicalLeafMesh
          position={[0.22, -0.86, 0.42]}
          rotation={[0.5, 0.28, -0.45]}
          scale={0.48}
          color="#C9DACF"
          speed={0.95}
        />
        <mesh position={[0, -1.08, 0]}>
          <cylinderGeometry args={[0.024, 0.04, 1.9, 14]} />
          <meshStandardMaterial color="#0D3B2E" roughness={0.62} />
        </mesh>
      </group>
    </Float>
  );
}

export default function BotanicalHeroScene({ onContextLost }: { onContextLost?: () => void }) {
  return (
    <div className="relative h-[320px] w-full sm:h-[400px] lg:h-[460px]" aria-hidden="true">
      <Canvas
        camera={{ position: [0, 0.2, 4.4], fov: 38 }}
        dpr={[1, 1.5]}
        gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener("webglcontextlost", (e) => {
            e.preventDefault();
            onContextLost?.();
          });
        }}
      >
        <ambientLight intensity={0.85} color="#F8F6F0" />
        <directionalLight position={[4, 5, 4]} intensity={1.9} color="#FFF8EA" />
        <pointLight position={[-4, -2, 3]} intensity={0.9} color="#3CA37A" />
        <Sparkles count={22} scale={4.2} size={1.6} speed={0.22} color="#B79B5B" opacity={0.45} />
        <LeafCluster />
      </Canvas>
    </div>
  );
}
