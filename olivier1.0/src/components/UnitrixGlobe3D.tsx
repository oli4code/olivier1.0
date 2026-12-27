import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { ReactorState, UxThemeId } from '../types/olivier';

interface UnitrixGlobe3DProps {
  state?: ReactorState;
  theme?: UxThemeId;
  amplitudeRef?: React.MutableRefObject<number>;
  mouseRef?: React.MutableRefObject<{ x: number; y: number }>;
  interactive?: boolean;
  onClick?: () => void;
  variant?: 'dashboard' | 'hero';
}

const THEME_PALETTES: Record<UxThemeId, { primary: number; violet: number; blue: number }> = {
  violet: { primary: 0x8b20ff, violet: 0xb44cff, blue: 0x35a8ff },
  cyan: { primary: 0x176bff, violet: 0x35a8ff, blue: 0x00e5ff },
  magenta: { primary: 0xc026d3, violet: 0xf472b6, blue: 0x8b20ff },
};

const STATE_MULTIPLIERS: Record<
  ReactorState,
  { speed: number; brightness: number; tint?: number }
> = {
  IDLE: { speed: 1.0, brightness: 1.0 },
  LISTENING: { speed: 1.8, brightness: 1.45, tint: 0x00e5a0 },
  THINKING: { speed: 2.6, brightness: 1.75, tint: 0xd946ef },
  SPEAKING: { speed: 2.1, brightness: 1.6 },
  EXECUTING: { speed: 2.4, brightness: 1.65, tint: 0x35a8ff },
  ERROR: { speed: 2.9, brightness: 1.5, tint: 0xff3366 },
};

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

// Reusable temp color to avoid GC churn inside animation loop
const _cPrimary = new THREE.Color();
const _cViolet = new THREE.Color();
const _cBlue = new THREE.Color();
const _cTarget = new THREE.Color();

/**
 * Centerpiece holographic 3D UNITRIX globe built with Three.js:
 * - Transparent glass spherical shell + Fresnel rim glow shader
 * - Official UNITRIX logo suspended right inside the sphere core
 * - Counter-rotating violet & electric blue orbital rings + energy beads
 * - Geodesic wireframe latitude/longitude lattice
 * - Orbiting cosmic energy particle cloud
 * - Reacts smoothly to real OLIVIER state (IDLE, LISTENING, THINKING, SPEAKING, EXECUTING, ERROR)
 */
export function UnitrixGlobe3D({
  state = 'IDLE',
  theme = 'violet',
  amplitudeRef,
  mouseRef,
  interactive = true,
  onClick,
  variant = 'dashboard',
}: UnitrixGlobe3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<ReactorState>(state);
  const themeRef = useRef<UxThemeId>(theme);
  stateRef.current = state;
  themeRef.current = theme;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const isSoftwareGl = detectSoftwareGl();

    let renderer: THREE.WebGLRenderer | null = null;
    let frameId = 0;
    let timeoutId = 0;
    let disposed = false;
    const disposables: Array<{ dispose: () => void }> = [];

    const startFallback = () => {
      const canvas = document.createElement('canvas');
      canvas.className = 'w-full h-full block';
      container.innerHTML = '';
      container.appendChild(canvas);
      const ctx = canvas.getContext('2d');
      if (!ctx) return () => {};

      const logoImg = new Image();
      logoImg.src = '/assets/aistudio/unitrix_logo_03f60afb.png';

      const resizeFb = () => {
        canvas.width = Math.max(220, container.clientWidth);
        canvas.height = Math.max(220, container.clientHeight);
      };
      resizeFb();
      const ro = new ResizeObserver(resizeFb);
      ro.observe(container);

      let t = 0;
      const drawFb = () => {
        if (disposed) return;
        t += 0.015;
        const W = canvas.width;
        const H = canvas.height;
        const cx = W / 2;
        const cy = H / 2;
        const r = Math.min(W, H) * 0.34;
        ctx.clearRect(0, 0, W, H);

        const glow = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r * 1.45);
        glow.addColorStop(0, 'rgba(180, 76, 255, 0.32)');
        glow.addColorStop(0.55, 'rgba(139, 32, 255, 0.12)');
        glow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, W, H);

        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.ellipse(cx, cy, r * (1.18 + i * 0.12), r * 0.32, t * (i % 2 ? -0.5 : 0.4) + i * 0.9, 0, Math.PI * 2);
          ctx.strokeStyle = i === 1 ? 'rgba(53, 168, 255, 0.55)' : 'rgba(180, 76, 255, 0.65)';
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(180, 76, 255, 0.6)';
        ctx.lineWidth = 1.8;
        ctx.stroke();

        if (logoImg.complete) {
          const s = r * 1.1;
          ctx.save();
          ctx.globalCompositeOperation = 'screen';
          ctx.drawImage(logoImg, cx - s / 2, cy - s / 2, s, s);
          ctx.restore();
        }
        if (!prefersReduced) frameId = requestAnimationFrame(drawFb);
      };
      drawFb();
      return () => ro.disconnect();
    };

    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      const cleanupFb = startFallback();
      return () => {
        disposed = true;
        cancelAnimationFrame(frameId);
        cleanupFb();
      };
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.className = 'w-full h-full block';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 100);
    camera.position.set(0, 0.2, variant === 'hero' ? 5.6 : 5.1);

    // Mandatory studio environment reflection for glass & metallic sheen
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();
    disposables.push(envTarget);

    // Master floating globe group
    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    // 1. Soft inner volumetric halo behind the logo
    const haloGeo = new THREE.SphereGeometry(0.86, 28, 28);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0x8b20ff,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    haloMesh.renderOrder = 1;
    rootGroup.add(haloMesh);
    disposables.push(haloGeo, haloMat);

    // 2. Official UNITRIX logo suspended right inside the center of the globe
    const texLoader = new THREE.TextureLoader();
    const logoTex = texLoader.load('/assets/aistudio/unitrix_logo_03f60afb.png');
    logoTex.colorSpace = THREE.SRGBColorSpace;
    logoTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    disposables.push(logoTex);

    const logoGeo = new THREE.PlaneGeometry(1.52, 1.52);
    const logoMat = new THREE.MeshBasicMaterial({
      map: logoTex,
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const logoPlane = new THREE.Mesh(logoGeo, logoMat);
    logoPlane.renderOrder = 2;
    rootGroup.add(logoPlane);

    // Crisp subtle hexagonal halo ring framing the logo inside the globe
    const innerRingGeo = new THREE.TorusGeometry(0.92, 0.012, 10, 64);
    const innerRingMat = new THREE.MeshBasicMaterial({
      color: 0xb44cff,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
    innerRing.renderOrder = 2;
    rootGroup.add(innerRing);
    disposables.push(logoGeo, logoMat, innerRingGeo, innerRingMat);

    // 3. Holographic latitude/longitude wireframe globe shell
    const wireGeo = new THREE.SphereGeometry(1.3, 24, 16);
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0x8b20ff,
      wireframe: true,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const wireSphere = new THREE.Mesh(wireGeo, wireMat);
    wireSphere.renderOrder = 3;
    rootGroup.add(wireSphere);
    disposables.push(wireGeo, wireMat);

    // 4. Transparent glass-like outer spherical surface
    const glassGeo = new THREE.SphereGeometry(1.33, 48, 48);
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x1a0b38,
      roughness: 0.08,
      metalness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      transparent: true,
      opacity: isSoftwareGl ? 0.2 : 0.22,
      transmission: isSoftwareGl ? 0 : 0.35,
      ior: 1.45,
      thickness: 0.8,
      depthWrite: false,
    });
    const glassSphere = new THREE.Mesh(glassGeo, glassMat);
    glassSphere.renderOrder = 4;
    rootGroup.add(glassSphere);
    disposables.push(glassGeo, glassMat);

    // 5. Fresnel violet/blue holographic rim shader shell
    const fresnelGeo = new THREE.SphereGeometry(1.36, 48, 48);
    const fresnelMat = new THREE.ShaderMaterial({
      uniforms: {
        uColorA: { value: new THREE.Color(0xb44cff) },
        uColorB: { value: new THREE.Color(0x35a8ff) },
        uIntensity: { value: 1.0 },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        uniform float uIntensity;
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vec3 n = normalize(vNormal);
          vec3 v = normalize(vViewPos);
          float rim = pow(1.0 - max(dot(n, v), 0.0), 2.8);
          float mixFactor = clamp(n.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 col = mix(uColorB, uColorA, mixFactor);
          gl_FragColor = vec4(col * rim * uIntensity * 1.45, rim * 0.85);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const fresnelMesh = new THREE.Mesh(fresnelGeo, fresnelMat);
    fresnelMesh.renderOrder = 5;
    rootGroup.add(fresnelMesh);
    disposables.push(fresnelGeo, fresnelMat);

    // 6. Glowing Violet & Electric Blue Orbital Rings + Traveling Energy Nodes
    const orbitalConfigs = [
      { r: 1.72, tube: 0.014, tilt: [1.18, 0.25, 0.15] as [number, number, number], speed: 0.42, kind: 'violet' as const },
      { r: 1.98, tube: 0.01, tilt: [1.42, -0.45, 0.65] as [number, number, number], speed: -0.32, kind: 'blue' as const },
      { r: 2.24, tube: 0.009, tilt: [0.88, 0.72, -0.35] as [number, number, number], speed: 0.22, kind: 'primary' as const },
      { r: 1.56, tube: 0.007, tilt: [1.55, 0.1, 0] as [number, number, number], speed: -0.5, kind: 'violet' as const },
    ];

    const ringGroups: Array<{
      group: THREE.Group;
      mat: THREE.MeshBasicMaterial;
      nodeMat: THREE.MeshBasicMaterial;
      speed: number;
      kind: 'violet' | 'blue' | 'primary';
    }> = [];

    orbitalConfigs.forEach((cfg, idx) => {
      const grp = new THREE.Group();
      grp.rotation.set(cfg.tilt[0], cfg.tilt[1], cfg.tilt[2]);
      const geo = new THREE.TorusGeometry(cfg.r, cfg.tube, 10, 128);
      const colorHex = cfg.kind === 'blue' ? 0x35a8ff : cfg.kind === 'primary' ? 0x8b20ff : 0xb44cff;
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: idx === 0 ? 0.85 : 0.56,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const torus = new THREE.Mesh(geo, mat);
      grp.add(torus);

      // Add glowing energy node beads on each orbital ring
      const nodeGeo = new THREE.SphereGeometry(0.048, 12, 12);
      const nodeMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.92,
      });
      for (let b = 0; b < 2; b++) {
        const angle = b * Math.PI + idx * 0.7;
        const bead = new THREE.Mesh(nodeGeo, nodeMat);
        bead.position.set(Math.cos(angle) * cfg.r, Math.sin(angle) * cfg.r, 0);
        grp.add(bead);
      }

      rootGroup.add(grp);
      ringGroups.push({ group: grp, mat, nodeMat, speed: cfg.speed, kind: cfg.kind });
      disposables.push(geo, mat, nodeGeo, nodeMat);
    });

    // 7. Cosmic orbiting particle cloud
    const PARTICLE_COUNT = variant === 'hero' ? 420 : 280;
    const pPositions = new Float32Array(PARTICLE_COUNT * 3);
    const pBaseR = new Float32Array(PARTICLE_COUNT);
    const pTheta = new Float32Array(PARTICLE_COUNT);
    const pPhi = new Float32Array(PARTICLE_COUNT);
    const pSpeed = new Float32Array(PARTICLE_COUNT);

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const r = 1.48 + Math.random() * 1.65;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      pBaseR[i] = r;
      pTheta[i] = theta;
      pPhi[i] = phi;
      pSpeed[i] = (Math.random() - 0.5) * 0.008 + (i % 2 === 0 ? 0.002 : -0.002);
      pPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      pPositions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      pPositions[i * 3 + 2] = r * Math.cos(phi);
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    const pMat = new THREE.PointsMaterial({
      color: 0xb44cff,
      size: variant === 'hero' ? 0.045 : 0.036,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const particles = new THREE.Points(pGeo, pMat);
    rootGroup.add(particles);
    disposables.push(pGeo, pMat);

    // 8. Soft studio + violet/blue lighting rig
    const hemi = new THREE.HemisphereLight(0xb488ff, 0x090516, 0.9);
    scene.add(hemi);
    const keyLight = new THREE.PointLight(0xb44cff, 4.2, 16);
    keyLight.position.set(2.8, 2.2, 3.6);
    scene.add(keyLight);
    const fillLight = new THREE.PointLight(0x35a8ff, 2.8, 14);
    fillLight.position.set(-3.0, -1.2, 2.4);
    scene.add(fillLight);

    const resize = () => {
      if (!renderer) return;
      const W = Math.max(200, container.clientWidth);
      const H = Math.max(200, container.clientHeight);
      renderer.setSize(W, H, false);
      camera.aspect = W / H;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const activeRenderer = renderer;
    let lastTime = performance.now();
    let elapsed = 0;
    let smoothAmp = 0;
    let smoothBright = 1.0;

    const afterDraw = (cb: () => void) => {
      const gl = activeRenderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        timeoutId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          timeoutId = window.setTimeout(poll, 8);
        } else {
          if (sync) gl.deleteSync(sync);
          timeoutId = window.setTimeout(cb, 80);
        }
      };
      timeoutId = window.setTimeout(poll, 8);
    };

    const tick = (nowMs: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastTime) / 1000));
      lastTime = nowMs;

      const curState = stateRef.current;
      const mult = STATE_MULTIPLIERS[curState];
      const pal = THEME_PALETTES[themeRef.current];

      const rawAmp =
        curState === 'LISTENING' || curState === 'SPEAKING'
          ? amplitudeRef?.current || 0
          : 0;
      smoothAmp += (rawAmp - smoothAmp) * Math.min(1, dt * 10);
      smoothBright += (mult.brightness + smoothAmp * 0.9 - smoothBright) * Math.min(1, dt * 5);

      const moveScale = prefersReduced ? 0 : mult.speed;
      elapsed += dt * moveScale;

      _cPrimary.setHex(pal.primary);
      _cViolet.setHex(pal.violet);
      _cBlue.setHex(pal.blue);
      if (mult.tint) {
        _cTarget.setHex(mult.tint);
        _cViolet.lerp(_cTarget, 0.55);
      }

      // Gentle float & breathing scale
      rootGroup.position.y = prefersReduced ? 0 : Math.sin(nowMs * 0.0012) * 0.07;
      const breathe = 1 + smoothAmp * 0.1 + (curState === 'THINKING' ? Math.sin(nowMs * 0.006) * 0.03 : 0);
      rootGroup.scale.setScalar(breathe);

      // Rotate holographic wireframe shell continuously
      wireSphere.rotation.y += dt * 0.22 * moveScale;
      wireSphere.rotation.x += dt * 0.06 * moveScale;
      wireMat.color.lerp(_cPrimary, 0.08);
      wireMat.opacity = 0.11 + smoothBright * 0.06;

      // Subtle breathing on inner halo & logo plate facing camera softly
      haloMat.color.lerp(_cViolet, 0.08);
      haloMat.opacity = Math.min(0.42, 0.12 * smoothBright);
      logoPlane.rotation.y = prefersReduced ? 0 : Math.sin(nowMs * 0.0008) * 0.22;
      innerRing.rotation.z += dt * 0.35 * moveScale;
      innerRingMat.color.lerp(_cViolet, 0.08);
      innerRingMat.opacity = Math.min(0.95, 0.45 * smoothBright);

      // Fresnel glow rim updates
      fresnelMat.uniforms.uColorA.value.lerp(_cViolet, 0.08);
      fresnelMat.uniforms.uColorB.value.lerp(_cBlue, 0.08);
      fresnelMat.uniforms.uIntensity.value = smoothBright;

      // Rotate orbital rings smoothly
      for (let i = 0; i < ringGroups.length; i++) {
        const rg = ringGroups[i];
        rg.group.rotation.z += dt * rg.speed * moveScale;
        rg.group.rotation.y += dt * 0.08 * (i % 2 === 0 ? 1 : -1) * moveScale;
        rg.mat.color.lerp(
          rg.kind === 'blue' ? _cBlue : rg.kind === 'primary' ? _cPrimary : _cViolet,
          0.08
        );
        rg.mat.opacity = Math.min(0.95, (i === 0 ? 0.62 : 0.42) * smoothBright);
      }

      // Orbit particle cloud gently
      const posArr = pGeo.attributes.position.array as Float32Array;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        pTheta[i] += pSpeed[i] * moveScale;
        const rr = pBaseR[i] + Math.sin(elapsed * 0.7 + i) * 0.04 + smoothAmp * 0.22;
        const sPhi = Math.sin(pPhi[i]);
        posArr[i * 3] = rr * sPhi * Math.cos(pTheta[i]);
        posArr[i * 3 + 1] = rr * sPhi * Math.sin(pTheta[i]);
        posArr[i * 3 + 2] = rr * Math.cos(pPhi[i]);
      }
      pGeo.attributes.position.needsUpdate = true;
      pMat.color.lerp(_cViolet, 0.08);
      pMat.opacity = Math.min(0.95, 0.65 * smoothBright);

      // Lights follow theme/state
      keyLight.color.lerp(_cViolet, 0.08);
      keyLight.intensity = 3.2 * smoothBright;
      fillLight.color.lerp(_cBlue, 0.08);

      // Mouse parallax camera damping
      const mx = mouseRef?.current.x ?? 0.5;
      const my = mouseRef?.current.y ?? 0.5;
      const targetX = (mx - 0.5) * 0.7;
      const targetY = 0.2 - (my - 0.5) * 0.45;
      camera.position.x += (targetX - camera.position.x) * Math.min(1, dt * 4);
      camera.position.y += (targetY - camera.position.y) * Math.min(1, dt * 4);
      camera.lookAt(0, 0, 0);

      activeRenderer.render(scene, camera);

      if (prefersReduced) return;
      if (isSoftwareGl) {
        afterDraw(() => tick(performance.now()));
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    frameId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(timeoutId);
      ro.disconnect();
      disposables.forEach((d) => d.dispose());
      activeRenderer.dispose();
    };
  }, [amplitudeRef, mouseRef, variant]);

  return (
    <div
      ref={mountRef}
      onClick={interactive ? onClick : undefined}
      role={interactive && onClick ? 'button' : undefined}
      tabIndex={interactive && onClick ? 0 : undefined}
      onKeyDown={
        interactive && onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      aria-label={`UNITRIX holographic 3D globe — ${state}`}
      className={`w-full h-full relative ${interactive && onClick ? 'cursor-pointer focus-visible:outline-none' : 'pointer-events-none'}`}
    />
  );
}
