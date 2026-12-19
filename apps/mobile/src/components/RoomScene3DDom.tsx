'use dom';

import { useEffect, useRef } from 'react';
import type { DOMProps } from 'expo/dom';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { RoomAtmosphere } from '../contracts/api';
import {
  ChunkedGlbAssembler,
  resolveRoomNodeAction,
  type BridgeGlbMessage,
  type RoomActionKind,
} from '../room/bridgeProtocol';
import {
  ROOM_ATMOSPHERES,
  ROOM_CAMERA_FOV_DEG,
  ROOM_CAMERA_STATIONS,
} from '../room/roomConfig';
import {
  POLAROID_TARGET_HEIGHT,
  POLAROID_TARGET_WIDTH,
  type RoomPrintDto,
} from '../state/room';

export interface RoomScene3DDomProps {
  dom?: DOMProps;
  glbMessages: BridgeGlbMessage[];
  skyBokehUri: string | null;
  treesDofUri: string | null;
  atmosphere: RoomAtmosphere;
  stationId: string;
  paused: boolean;
  vinylPlaying: boolean;
  warmPulseToken: number;
  prints: RoomPrintDto[];
  onNodeAction: (action: RoomActionKind, slotIndex?: number) => void;
  onReady: () => void;
  onError: (message: string) => void;
}

interface PolaroidSlotEntry {
  slotIndex: number;
  pivot: THREE.Object3D;
  frontMesh: THREE.Mesh;
  backMesh: THREE.Mesh;
  baseRotY: number;
  currentFlip: number;
  targetFlip: number;
  flipped: boolean;
  frontTex: THREE.Texture | null;
  backTex: THREE.CanvasTexture | null;
}

function base64ToUint8(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function createContactAoTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 12, 64, 64, 62);
    grad.addColorStop(0.0, 'rgba(10, 6, 4, 0.72)');
    grad.addColorStop(0.55, 'rgba(10, 6, 4, 0.36)');
    grad.addColorStop(1.0, 'rgba(10, 6, 4, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

function createPolaroidFrontPlaceholder(slotIdx: number, occupied: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = POLAROID_TARGET_WIDTH;
  c.height = POLAROID_TARGET_HEIGHT;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#F4EEE2';
    ctx.fillRect(0, 0, c.width, c.height);
    if (occupied) {
      const hues = [28, 36, 18, 212, 342, 44, 152, 24];
      const h = hues[slotIdx % hues.length];
      const g = ctx.createLinearGradient(0, 24, 0, 300);
      g.addColorStop(0, `hsl(${h}, 34%, ${26 + (slotIdx % 4) * 6}%)`);
      g.addColorStop(1, `hsl(${(h + 18) % 360}, 42%, ${46 + (slotIdx % 3) * 8}%)`);
      ctx.fillStyle = g;
      ctx.fillRect(28, 24, 456, 286);
      ctx.fillStyle = '#6C533C';
      ctx.font = 'bold 22px sans-serif';
      ctx.fillText(`记忆 #${String(slotIdx).padStart(2, '0')}`, 32, 352);
    } else {
      ctx.strokeStyle = 'rgba(140, 108, 78, 0.35)';
      ctx.setLineDash([8, 8]);
      ctx.strokeRect(28, 24, 456, 286);
      ctx.fillStyle = 'rgba(110, 82, 58, 0.55)';
      ctx.font = '20px sans-serif';
      ctx.fillText(`空夹 #${String(slotIdx).padStart(2, '0')}`, 32, 352);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

/** Lazy back-note texture allocated ONLY while flipped; disposed immediately when flipped back. */
function createPolaroidBackNoteTexture(slotIdx: number, note: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = POLAROID_TARGET_WIDTH;
  c.height = POLAROID_TARGET_HEIGHT;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#EFE5D6';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = 'rgba(120,90,62,0.22)';
    ctx.lineWidth = 2;
    for (let y = 96; y < 320; y += 44) {
      ctx.beginPath();
      ctx.moveTo(42, y);
      ctx.lineTo(470, y);
      ctx.stroke();
    }
    ctx.fillStyle = '#5C4028';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText(`#${String(slotIdx).padStart(2, '0')} 背面手记`, 42, 68);
    ctx.font = '22px sans-serif';
    const text = note || '还未写下手记，点进卡片可以补充。';
    const lines = [text.slice(0, 18), text.slice(18, 36), text.slice(36, 54)].filter(Boolean);
    lines.forEach((line, idx) => ctx.fillText(line, 42, 132 + idx * 44));
    ctx.fillStyle = '#9B744F';
    ctx.font = '18px sans-serif';
    ctx.fillText('2400K · 暗房冲印', 42, 344);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

function createAmberShadeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: true,
    uniforms: {
      uIntensity: { value: 1.0 },
      uBaseColor: { value: new THREE.Color('#a44c0c') },
      uGlowColor: { value: new THREE.Color('#f59e2d') },
      uPulse: { value: 0.0 },
    },
    vertexShader: `
      varying vec3 vNormalW;
      varying vec3 vViewPos;
      varying float vLocalY;
      void main() {
        vLocalY = position.y;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        vNormalW = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform float uIntensity;
      uniform vec3 uBaseColor;
      uniform vec3 uGlowColor;
      uniform float uPulse;
      varying vec3 vNormalW;
      varying vec3 vViewPos;
      varying float vLocalY;
      void main() {
        vec3 V = normalize(vViewPos);
        float ndv = abs(dot(normalize(vNormalW), V));
        float rim = pow(1.0 - ndv, 1.7);
        float bottomGlow = smoothstep(0.08, -0.06, vLocalY);
        float core = 0.28 + 0.56 * ndv;
        vec3 col = mix(uBaseColor, uGlowColor, clamp(core * 0.62 + bottomGlow * 0.42, 0.0, 1.0));
        col *= (0.48 + 0.58 * uIntensity + 0.25 * uPulse);
        col += uGlowColor * rim * 0.24 * uIntensity;
        float alpha = clamp(0.86 + 0.12 * rim - 0.16 * bottomGlow, 0.66, 0.96);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

function createDarkWarmEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0d0a08);
  const warmGeo = new THREE.PlaneGeometry(3, 3);
  const warmMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0xffb463).multiplyScalar(1.4),
    side: THREE.DoubleSide,
  });
  const warmPanel = new THREE.Mesh(warmGeo, warmMat);
  warmPanel.position.set(-2.5, 1.8, -1.5);
  warmPanel.lookAt(0, 0, 0);
  envScene.add(warmPanel);

  const coolGeo = new THREE.PlaneGeometry(3.5, 2.5);
  const coolMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0x3a5d98).multiplyScalar(0.85),
    side: THREE.DoubleSide,
  });
  const coolWindow = new THREE.Mesh(coolGeo, coolMat);
  coolWindow.position.set(0, 2.2, -3.5);
  coolWindow.lookAt(0, 0, 0);
  envScene.add(coolWindow);

  const rt = pmrem.fromScene(envScene, 0.04);
  warmGeo.dispose();
  warmMat.dispose();
  coolGeo.dispose();
  coolMat.dispose();
  pmrem.dispose();
  return rt;
}

export default function RoomScene3DDom({
  glbMessages,
  skyBokehUri,
  treesDofUri,
  atmosphere,
  stationId,
  paused,
  vinylPlaying,
  warmPulseToken,
  prints,
  onNodeAction,
  onReady,
  onError,
}: RoomScene3DDomProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef({
    atmosphere,
    paused,
    vinylPlaying,
    prints,
    onNodeAction,
    onReady,
    onError,
  });
  stateRef.current = { atmosphere, paused, vinylPlaying, prints, onNodeAction, onReady, onError };

  const runtimeRef = useRef<{
    applyAtmosphere: (id: RoomAtmosphere) => void;
    applyStation: (id: string) => void;
    triggerPulse: () => void;
    setPaused: (next: boolean) => void;
    syncPrints: (nextPrints: RoomPrintDto[]) => void;
  } | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || glbMessages.length === 0) return undefined;

    let disposed = false;
    let rafId = 0;
    let warmPulse = 0;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch (err) {
      stateRef.current.onError(err instanceof Error ? err.message : 'WebGL2 unavailable');
      return undefined;
    }

    const width = Math.max(host.clientWidth, 1);
    const height = Math.max(host.clientHeight, 1);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = ROOM_ATMOSPHERES[stateRef.current.atmosphere].exposure;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.info.autoReset = false;
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(ROOM_CAMERA_FOV_DEG, width / height, 0.08, 40);
    const overview = ROOM_CAMERA_STATIONS[0];
    camera.position.set(...overview.position);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.minDistance = 0.85;
    controls.maxDistance = 6.2;
    controls.minPolarAngle = 0.45;
    controls.maxPolarAngle = Math.PI * 0.52;
    controls.minAzimuthAngle = -0.15;
    controls.maxAzimuthAngle = Math.PI * 0.58;
    controls.target.set(...overview.target);
    controls.update();

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      ROOM_ATMOSPHERES[stateRef.current.atmosphere].bloomStrength,
      0.45,
      ROOM_ATMOSPHERES[stateRef.current.atmosphere].bloomThreshold,
    );
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());

    const envRT = createDarkWarmEnvironment(renderer);
    scene.environment = envRT.texture;
    scene.environmentIntensity = ROOM_ATMOSPHERES[stateRef.current.atmosphere].envIntensity;

    // ADR-0004 anti-plastic lighting (NO global ceiling fill light)
    const hemiLight = new THREE.HemisphereLight(0x3b4d70, 0x26170e, 0.08);
    scene.add(hemiLight);

    const deskLampLight = new THREE.PointLight(0xff9e40, 4.4, 6.2, 2.0);
    deskLampLight.position.set(-1.05, 1.08, -1.68);
    deskLampLight.castShadow = true;
    deskLampLight.shadow.mapSize.set(1024, 1024);
    deskLampLight.shadow.bias = -0.002;
    deskLampLight.shadow.normalBias = 0.015;
    deskLampLight.shadow.radius = 3.2;
    scene.add(deskLampLight);

    const deskPoolFill = new THREE.SpotLight(0xffa751, 2.1, 5.2, Math.PI * 0.38, 0.85, 1.7);
    deskPoolFill.position.set(-1.08, 1.18, -1.72);
    deskPoolFill.target.position.set(-1.25, 0.25, -0.78);
    scene.add(deskPoolFill);
    scene.add(deskPoolFill.target);

    const wallGrazingLight = new THREE.PointLight(0xffb56b, 2.2, 4.8, 1.9);
    wallGrazingLight.position.set(-1.45, 1.92, -0.15);
    scene.add(wallGrazingLight);

    const shelfAccent = new THREE.PointLight(0xffc07a, 1.9, 3.8, 2.0);
    shelfAccent.position.set(1.02, 1.55, -1.28);
    scene.add(shelfAccent);

    const windowLight = new THREE.DirectionalLight(0x233f75, 1.35);
    windowLight.position.set(-0.65, 2.6, -4.6);
    windowLight.target.position.set(-0.65, 0.65, 0.4);
    scene.add(windowLight);
    scene.add(windowLight.target);

    const disposables: Array<{ dispose: () => void }> = [];
    const polaroidEntries = new Map<number, PolaroidSlotEntry>();
    let roomRoot: THREE.Group | null = null;
    let amberShadeMat: THREE.ShaderMaterial | null = null;
    let bulbCoreMat: THREE.MeshStandardMaterial | null = null;
    let vinylPlatter: THREE.Object3D | null = null;
    let vinylLabel: THREE.Object3D | null = null;
    let treesMesh: THREE.Mesh | null = null;
    let skyMesh: THREE.Mesh | null = null;

    // Contact AO radial decals
    const aoTex = createContactAoTexture();
    const aoMat = new THREE.MeshBasicMaterial({ map: aoTex, transparent: true, depthWrite: false, opacity: 0.92 });
    const aoFootprints: Array<[number, number, number, number, number]> = [
      [-1.82, 0.02, 1.18, 2.08, 0.02],
      [-1.42, 1.62, 1.98, 1.24, 0.008],
      [-0.74, 0.02, 0.94, 0.94, 0.02],
      [-0.66, -1.76, 2.18, 0.98, 0.008],
      [-0.62, -1.04, 0.62, 0.62, 0.02],
      [0.76, -1.96, 0.88, 0.56, 0.008],
    ];
    for (const [x, z, w, d, y] of aoFootprints) {
      const g = new THREE.PlaneGeometry(w, d);
      const m = new THREE.Mesh(g, aoMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, y, z);
      scene.add(m);
      disposables.push(g);
    }
    disposables.push(aoTex, aoMat);

    // Dual-layer DoF window backdrop
    const texLoader = new THREE.TextureLoader();
    if (skyBokehUri) {
      texLoader.load(skyBokehUri, (skyTex) => {
        if (disposed) {
          skyTex.dispose();
          return;
        }
        skyTex.colorSpace = THREE.SRGBColorSpace;
        const g = new THREE.PlaneGeometry(7.2, 5.2);
        const m = new THREE.MeshBasicMaterial({ map: skyTex, depthWrite: true });
        skyMesh = new THREE.Mesh(g, m);
        skyMesh.position.set(-0.65, 2.05, -5.07);
        scene.add(skyMesh);
        disposables.push(g, m, skyTex);
      });
    }
    if (treesDofUri) {
      texLoader.load(treesDofUri, (treeTex) => {
        if (disposed) {
          treeTex.dispose();
          return;
        }
        treeTex.colorSpace = THREE.SRGBColorSpace;
        const g = new THREE.PlaneGeometry(2.55, 1.95, 10, 1);
        const pos = g.attributes.position;
        for (let i = 0; i < pos.count; i += 1) {
          const px = pos.getX(i);
          pos.setZ(i, -0.06 * px * px * 0.25);
        }
        g.computeVertexNormals();
        const m = new THREE.MeshBasicMaterial({ map: treeTex, transparent: true, depthWrite: false });
        treesMesh = new THREE.Mesh(g, m);
        treesMesh.position.set(-0.65, 1.98, -3.12);
        scene.add(treesMesh);
        disposables.push(g, m, treeTex);
      });
    }

    const applyAtmosphere = (id: RoomAtmosphere) => {
      const a = ROOM_ATMOSPHERES[id];
      scene.background = new THREE.Color(a.backgroundHex);
      hemiLight.color.setHex(a.hemiSkyHex);
      hemiLight.groundColor.setHex(a.hemiGroundHex);
      hemiLight.intensity = a.hemiIntensity;
      scene.environmentIntensity = a.envIntensity;
      deskLampLight.color.setHex(a.lampColorHex);
      deskLampLight.intensity = a.lampIntensity;
      deskLampLight.distance = a.lampDistance;
      deskPoolFill.intensity = id === 'sunny_afternoon' ? 1.2 : id === 'morning_glow' ? 1.6 : 2.1;
      wallGrazingLight.intensity = id === 'sunny_afternoon' ? 1.0 : 2.2;
      shelfAccent.intensity = id === 'sunny_afternoon' ? 0.9 : 1.9;
      windowLight.color.setHex(a.windowFillHex);
      windowLight.intensity = a.windowFillIntensity;
      bloomPass.strength = a.bloomStrength;
      bloomPass.threshold = a.bloomThreshold;
      renderer.toneMappingExposure = a.exposure;
      if (skyMesh?.material instanceof THREE.MeshBasicMaterial) {
        skyMesh.material.color.setHex(a.skyTintHex);
      }
      if (amberShadeMat) {
        amberShadeMat.uniforms.uIntensity.value = a.lampIntensity / 4.4;
      }
      if (bulbCoreMat) {
        bulbCoreMat.emissiveIntensity = id === 'sunny_afternoon' ? 0.65 : 1.75;
      }
      renderer.shadowMap.needsUpdate = true;
    };

    const applyStation = (id: string) => {
      const st = ROOM_CAMERA_STATIONS.find((s) => s.id === id) ?? ROOM_CAMERA_STATIONS[0];
      camera.position.set(...st.position);
      controls.target.set(...st.target);
      controls.update();
    };

    const syncPrints = (nextPrints: RoomPrintDto[]) => {
      const bySlot = new Map(nextPrints.map((p) => [p.slotIndex, p]));
      for (const [slotIndex, entry] of polaroidEntries.entries()) {
        const dto = bySlot.get(slotIndex) ?? null;
        if (entry.frontTex) {
          entry.frontTex.dispose();
          entry.frontTex = null;
        }
        const tex = createPolaroidFrontPlaceholder(slotIndex, Boolean(dto));
        entry.frontTex = tex;
        if (entry.frontMesh.material instanceof THREE.MeshStandardMaterial) {
          entry.frontMesh.material.map = tex;
          entry.frontMesh.material.needsUpdate = true;
        }
      }
    };

    const clock = new THREE.Clock();
    const renderOneFrame = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const t = clock.elapsedTime;
      controls.update();

      if (warmPulse > 0) {
        warmPulse = Math.max(0, warmPulse - dt * 1.4);
        if (amberShadeMat) amberShadeMat.uniforms.uPulse.value = warmPulse;
        deskLampLight.intensity =
          ROOM_ATMOSPHERES[stateRef.current.atmosphere].lampIntensity * (1 + warmPulse * 0.45);
      }
      if (stateRef.current.vinylPlaying) {
        if (vinylPlatter) vinylPlatter.rotation.y += dt * 1.25;
        if (vinylLabel) vinylLabel.rotation.y += dt * 1.25;
      }
      if (treesMesh) {
        treesMesh.position.x = -0.65 + Math.sin(t * 0.45) * 0.032;
        treesMesh.rotation.z = Math.sin(t * 0.35) * 0.008;
      }
      for (const entry of polaroidEntries.values()) {
        if (Math.abs(entry.targetFlip - entry.currentFlip) > 0.002) {
          entry.currentFlip += (entry.targetFlip - entry.currentFlip) * Math.min(1, dt * 10);
          entry.pivot.rotation.y = entry.baseRotY + entry.currentFlip;
        }
      }
      renderer.info.reset();
      composer.render();
    };

    const animate = () => {
      if (disposed || stateRef.current.paused) return;
      rafId = requestAnimationFrame(animate);
      renderOneFrame();
    };

    const setPaused = (nextPaused: boolean) => {
      if (nextPaused) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      } else if (!disposed && rafId === 0) {
        animate();
      }
    };

    // Assemble GLB from chunked Base64 bridge messages
    try {
      const assembler = new ChunkedGlbAssembler();
      let assembled = null;
      for (const msg of glbMessages) {
        assembled = assembler.accept(msg, base64ToUint8) ?? assembled;
      }
      if (!assembled || !assembled.checksumOk) {
        throw new Error('GLB chunked bridge checksum failed');
      }

      const loader = new GLTFLoader();
      loader.parse(
        assembled.buffer,
        '',
        (gltf) => {
          if (disposed) return;
          roomRoot = gltf.scene;
          scene.add(roomRoot);

          roomRoot.traverse((obj) => {
            if (!(obj instanceof THREE.Mesh)) return;
            const name = obj.name || obj.parent?.name || '';
            if (name.startsWith('Hero_GooseneckLamp_Shade')) {
              amberShadeMat = createAmberShadeMaterial();
              obj.material = amberShadeMat;
              obj.castShadow = false;
              obj.receiveShadow = false;
              return;
            }
            if (name.startsWith('Lamp_GlowingBulbCore')) {
              bulbCoreMat = new THREE.MeshStandardMaterial({
                color: new THREE.Color('#fff0cf'),
                emissive: new THREE.Color('#ffbc61'),
                emissiveIntensity: 1.75,
                roughness: 0.15,
                toneMapped: false,
              });
              obj.material = bulbCoreMat;
              obj.castShadow = false;
              return;
            }
            if (name.startsWith('WinGlass')) {
              obj.material = new THREE.MeshPhysicalMaterial({
                color: new THREE.Color(name.includes('Transom') ? '#8ea0bd' : '#5f7ea8'),
                transparent: true,
                opacity: name.includes('Transom') ? 0.34 : 0.1,
                roughness: name.includes('Transom') ? 0.72 : 0.1,
                metalness: 0.05,
                depthWrite: false,
                side: THREE.DoubleSide,
              });
              obj.castShadow = false;
              return;
            }
            const isFabric =
              (name.startsWith('Sofa_') && !name.startsWith('Sofa_Leg')) ||
              name.startsWith('Bed_Duvet') ||
              name.startsWith('Bed_Throw') ||
              name.startsWith('Bed_Lumbar') ||
              name.startsWith('Chair_Seat');
            if (isFabric && obj.material instanceof THREE.MeshStandardMaterial) {
              const color = obj.material.color.clone();
              obj.material = new THREE.MeshPhysicalMaterial({
                color,
                roughness: 0.92,
                metalness: 0.0,
                sheen: 0.65,
                sheenRoughness: 0.85,
                sheenColor: new THREE.Color('#fff0dc'),
              });
            }
            const isShell =
              name.startsWith('Struct_Floor') ||
              name.startsWith('Struct_Wall') ||
              name.startsWith('Struct_Ceiling') ||
              name.startsWith('Props_Rug');
            obj.castShadow = !isShell && !name.startsWith('PolaroidPhoto_');
            obj.receiveShadow = true;

            if (name.startsWith('Hero_VinylPlayer_Platter')) vinylPlatter = obj;
            if (name.startsWith('Hero_VinylPlayer_Label')) vinylLabel = obj;

            const pm = /^PolaroidPhoto_(\d{2})$/.exec(name);
            if (pm) {
              const slotIndex = Number(pm[1]);
              const planeGeo = new THREE.PlaneGeometry(0.146, 0.172);
              const frontMat = new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.0 });
              const backMat = new THREE.MeshStandardMaterial({ color: 0xefe5d6, roughness: 0.88 });
              obj.geometry.computeBoundingBox();
              const bb = obj.geometry.boundingBox!;
              const cy = (bb.min.y + bb.max.y) * 0.5;
              const cz = (bb.min.z + bb.max.z) * 0.5;
              const frontMesh = new THREE.Mesh(planeGeo, frontMat);
              frontMesh.rotation.y = Math.PI / 2;
              frontMesh.position.set(bb.max.x + 0.0015, cy, cz);
              frontMesh.name = `PolaroidPhoto_${pm[1]}_Front`;
              const backMesh = new THREE.Mesh(planeGeo, backMat);
              backMesh.rotation.y = -Math.PI / 2;
              backMesh.position.set(bb.min.x - 0.0015, cy, cz);
              backMesh.name = `PolaroidPhoto_${pm[1]}_Back`;
              obj.add(frontMesh);
              obj.add(backMesh);
              polaroidEntries.set(slotIndex, {
                slotIndex,
                pivot: obj,
                frontMesh,
                backMesh,
                baseRotY: obj.rotation.y,
                currentFlip: 0,
                targetFlip: 0,
                flipped: false,
                frontTex: null,
                backTex: null,
              });
              disposables.push(planeGeo, frontMat, backMat);
            }
          });

          syncPrints(stateRef.current.prints);
          applyAtmosphere(stateRef.current.atmosphere);
          renderOneFrame();
          stateRef.current.onReady();
          if (!stateRef.current.paused) animate();
        },
        (err) => {
          stateRef.current.onError(err instanceof Error ? err.message : 'GLTF parse failed');
        },
      );
    } catch (err) {
      stateRef.current.onError(err instanceof Error ? err.message : 'GLB bridge error');
      return undefined;
    }

    // Raycast tap handling
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downPos = { x: 0, y: 0 };

    const onPointerDown = (e: PointerEvent) => {
      downPos = { x: e.clientX, y: e.clientY };
    };
    const onPointerUp = (e: PointerEvent) => {
      if (disposed || !roomRoot) return;
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(roomRoot.children, true);
      if (hits.length === 0) return;

      const chain: string[] = [];
      let cur: THREE.Object3D | null = hits[0].object;
      while (cur && cur !== scene) {
        if (cur.name) chain.push(cur.name);
        cur = cur.parent;
      }
      const act = resolveRoomNodeAction(chain);
      if (!act) return;

      if (act.action === 'warm_lamp') {
        warmPulse = 1.0;
      } else if (act.action === 'flip_polaroid' && act.slotIndex) {
        const entry = polaroidEntries.get(act.slotIndex);
        if (entry) {
          entry.flipped = !entry.flipped;
          entry.targetFlip = entry.flipped ? Math.PI : 0;
          if (entry.flipped && entry.backMesh.material instanceof THREE.MeshStandardMaterial) {
            const note =
              stateRef.current.prints.find((p) => p.slotIndex === act.slotIndex)?.note ?? '';
            entry.backTex?.dispose();
            entry.backTex = createPolaroidBackNoteTexture(act.slotIndex, note);
            entry.backMesh.material.map = entry.backTex;
            entry.backMesh.material.needsUpdate = true;
          } else if (!entry.flipped && entry.backTex) {
            if (entry.backMesh.material instanceof THREE.MeshStandardMaterial) {
              entry.backMesh.material.map = null;
              entry.backMesh.material.needsUpdate = true;
            }
            entry.backTex.dispose();
            entry.backTex = null;
          }
        }
      }
      stateRef.current.onNodeAction(act.action, act.slotIndex);
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      if (disposed || !host) return;
      const w = Math.max(host.clientWidth, 1);
      const h = Math.max(host.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer.setSize(w, h);
      bloomPass.resolution.set(w, h);
    };
    window.addEventListener('resize', onResize);

    runtimeRef.current = {
      applyAtmosphere,
      applyStation,
      triggerPulse: () => {
        warmPulse = 1.0;
      },
      setPaused,
      syncPrints,
    };

    return () => {
      disposed = true;
      runtimeRef.current = null;
      cancelAnimationFrame(rafId);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('resize', onResize);
      for (const entry of polaroidEntries.values()) {
        entry.frontTex?.dispose();
        entry.backTex?.dispose();
      }
      polaroidEntries.clear();
      if (roomRoot) {
        roomRoot.traverse((obj) => {
          if (obj instanceof THREE.Mesh) {
            obj.geometry?.dispose();
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const mat of mats) {
              if ('map' in mat && mat.map) (mat.map as THREE.Texture).dispose();
              mat.dispose();
            }
          }
        });
        scene.remove(roomRoot);
      }
      for (const d of disposables) d.dispose();
      envRT.dispose();
      composer.dispose();
      controls.dispose();
      renderer.dispose();
    };
  }, [glbMessages, skyBokehUri, treesDofUri]);

  useEffect(() => {
    runtimeRef.current?.applyAtmosphere(atmosphere);
  }, [atmosphere]);

  useEffect(() => {
    runtimeRef.current?.applyStation(stationId);
  }, [stationId]);

  useEffect(() => {
    runtimeRef.current?.setPaused(paused);
  }, [paused]);

  useEffect(() => {
    if (warmPulseToken > 0) runtimeRef.current?.triggerPulse();
  }, [warmPulseToken]);

  useEffect(() => {
    runtimeRef.current?.syncPrints(prints);
  }, [prints]);

  return (
    <div
      ref={hostRef}
      style={{
        width: '100vw',
        height: '100vh',
        overflow: 'hidden',
        backgroundColor: 'transparent',
        touchAction: 'none',
      }}
    />
  );
}
