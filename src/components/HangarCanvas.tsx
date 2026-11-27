import React, { Component, ErrorInfo, ReactNode, Suspense, useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, OrbitControls, useGLTF } from '@react-three/drei';
import { withBase } from '../engine/AssetLoader';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { QualityLevel } from '../types/game';

interface HangarCanvasProps {
  cockpitView: boolean;
  quality: QualityLevel;
  thrusterLevel: number;
}

interface ErrorBoundaryState {
  errorMessage: string | null;
}

class ModelErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { errorMessage: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { errorMessage: error.message || 'Failed to load /assets/spaceships/vanguard_ix.glb' };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Hangar GLB Error:', error, info);
  }

  render() {
    if (this.state.errorMessage) {
      return (
        <div className="w-full h-full flex items-center justify-center bg-[#09090B] p-8">
          <div className="bg-[#141518] border border-[#B5644A]/50 p-6 max-w-md text-xs space-y-2">
            <div className="uppercase tracking-widest text-[#B5644A] font-semibold">
              Required 3D Model Missing
            </div>
            <div className="font-mono-tabular text-[#EAE6DF]">
              /assets/spaceships/vanguard_ix.glb (Expected: GLB)
            </div>
            <div className="text-[#9EA3AA]">{this.state.errorMessage}</div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const VanguardModel: React.FC<{ cockpitView: boolean; thrusterLevel: number }> = ({
  cockpitView,
  thrusterLevel,
}) => {
  const gltf = useGLTF(withBase('/assets/spaceships/vanguard_ix.glb'));
  const groupRef = useRef<THREE.Group>(null);
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);

  const clonedScene = useMemo(() => {
    const sc = cloneSkeleton(gltf.scene);
    sc.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const mesh = child as THREE.Mesh;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat && mat.name === 'CanopyOpticalGlass') {
          mesh.material = new THREE.MeshPhysicalMaterial({
            color: 0x9aa3ad,
            roughness: 0.08,
            metalness: 0.12,
            transparent: true,
            opacity: 0.36,
            clearcoat: 1.0,
            depthWrite: false,
          });
        }
      }
    });
    return sc;
  }, [gltf.scene]);

  useEffect(() => {
    if (gltf.animations.length > 0) {
      const mixer = new THREE.AnimationMixer(clonedScene);
      const idleClip = THREE.AnimationClip.findByName(gltf.animations, 'Idle') ?? gltf.animations[0];
      if (idleClip) {
        mixer.clipAction(idleClip).play();
      }
      mixerRef.current = mixer;
      return () => {
        mixer.stopAllAction();
        mixerRef.current = null;
      };
    }
    return undefined;
  }, [clonedScene, gltf.animations]);

  useFrame((state, dt) => {
    if (mixerRef.current) {
      mixerRef.current.timeScale = 0.8 + thrusterLevel * 0.35;
      mixerRef.current.update(Math.min(dt, 0.05));
    }
    if (groupRef.current && !cockpitView) {
      groupRef.current.position.y = Math.sin(state.clock.elapsedTime * 1.1) * 0.08;
    } else if (groupRef.current) {
      groupRef.current.position.y = 0;
    }
  });

  const plumeOpacity = 0.25 + thrusterLevel * 0.08;

  return (
    <group ref={groupRef}>
      <primitive object={clonedScene} />

      {/* Warm Amber Idle Thruster Plumes */}
      {[-0.9, 0.9].map((x) => (
        <mesh key={x} position={[x, 1.41, 6.45]} rotation={[Math.PI / 2, 0, 0]}>
          <coneGeometry args={[0.48, 2.5, 16, 1, true]} />
          <meshBasicMaterial
            color="#D4A56A"
            transparent
            opacity={plumeOpacity}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      ))}
      <pointLight position={[0, 1.4, 6.6]} color="#D4A56A" intensity={2.2 + thrusterLevel * 0.7} distance={14} decay={2} />
    </group>
  );
};

const HangarCameraRig: React.FC<{ cockpitView: boolean }> = ({ cockpitView }) => {
  const { camera } = useThree();
  const extPos = useMemo(() => new THREE.Vector3(9.2, 4.1, 11.0), []);
  const cockpitPos = useMemo(() => new THREE.Vector3(0, 2.38, -2.02), []);
  const cockpitLook = useMemo(() => new THREE.Vector3(0, 1.9, -14), []);

  useEffect(() => {
    if (cockpitView) {
      camera.position.copy(cockpitPos);
      camera.lookAt(cockpitLook);
    } else {
      camera.position.copy(extPos);
      camera.lookAt(0, 1.35, 0);
    }
  }, [cockpitView, camera, cockpitLook, cockpitPos, extPos]);

  useFrame((_, dt) => {
    if (cockpitView) {
      camera.position.lerp(cockpitPos, 1 - Math.exp(-8 * dt));
      camera.lookAt(cockpitLook);
    }
  });

  return cockpitView ? null : (
    <OrbitControls
      makeDefault
      enablePan={false}
      minDistance={7}
      maxDistance={24}
      maxPolarAngle={Math.PI * 0.62}
      autoRotate
      autoRotateSpeed={0.4}
      target={[0, 1.35, 0]}
    />
  );
};

export const HangarCanvas: React.FC<HangarCanvasProps> = ({
  cockpitView,
  quality,
  thrusterLevel,
}) => {
  const dpr: [number, number] | number =
    quality === 'low' ? 1 : quality === 'medium' ? [1, 1.5] : [1, 2];

  return (
    <div className="fixed inset-0 z-20 bg-[#09090B]">
      <ModelErrorBoundary>
        <Canvas
          shadows={quality !== 'low'}
          dpr={dpr}
          camera={{ position: [9.2, 4.1, 11.0], fov: 50, near: 0.1, far: 200 }}
          gl={{
            antialias: quality !== 'low',
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.18,
          }}
        >
          <color attach="background" args={['#09090B']} />
          <fog attach="fog" args={['#09090B', 18, 65]} />

          {/* Studio 3-Point Rig */}
          <directionalLight
            position={[12, 14, -10]}
            intensity={2.4}
            color="#FFE6C2"
            castShadow={quality !== 'low'}
            shadow-mapSize={[1024, 1024]}
            shadow-bias={-0.0005}
          />
          <directionalLight position={[-10, 6, 12]} intensity={0.95} color="#9EA8B8" />
          <hemisphereLight args={['#88919E', '#2A2520', 0.65]} />

          {/* Procedural Local Lightformer Environment (Zero external HDR fetch) */}
          <Environment resolution={256} frames={1}>
            <Lightformer form="rect" intensity={2.2} color="#FFE6C2" position={[6, 8, -8]} scale={[10, 3, 1]} target={[0, 1.5, 0]} />
            <Lightformer form="rect" intensity={1.3} color="#A6B0BD" position={[-8, 5, 6]} scale={[8, 4, 1]} target={[0, 1.5, 0]} />
            <Lightformer form="ring" intensity={0.7} color="#D4A56A" position={[0, 10, 0]} rotation={[Math.PI / 2, 0, 0]} scale={10} />
          </Environment>

          <Suspense fallback={null}>
            <VanguardModel cockpitView={cockpitView} thrusterLevel={thrusterLevel} />
          </Suspense>

          {/* Subtle Hangar Deck Ring */}
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} receiveShadow>
            <circleGeometry args={[18, 48]} />
            <meshStandardMaterial color="#141518" roughness={0.72} metalness={0.35} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]}>
            <ringGeometry args={[7.4, 7.65, 64]} />
            <meshBasicMaterial color="#D4A56A" transparent opacity={0.38} />
          </mesh>

          {quality !== 'low' && (
            <ContactShadows position={[0, 0, 0]} opacity={0.55} scale={22} blur={2.1} far={8} />
          )}

          <HangarCameraRig cockpitView={cockpitView} />
        </Canvas>
      </ModelErrorBoundary>
    </div>
  );
};
