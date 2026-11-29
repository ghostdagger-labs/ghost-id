<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import * as THREE from "three";

const mount = ref<HTMLElement>();

let animationFrame = 0;
let recolorFrame = 0;
let resizeObserver: ResizeObserver | undefined;
let themeObserver: MutationObserver | undefined;
let motionPreference: MediaQueryList | undefined;
let renderer: THREE.WebGLRenderer | undefined;
let pointerListener: ((event: PointerEvent) => void) | undefined;
let windowResizeListener: (() => void) | undefined;
const disposableGeometries = new Set<THREE.BufferGeometry>();
const disposableMaterials = new Set<THREE.Material>();
const disposableTextures = new Set<THREE.Texture>();

function css(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function validHex(value: string, fallback: string): string {
  return /^#[0-9a-f]{6}$/i.test(value.trim()) ? value.trim() : fallback;
}

function glowTexture(hex: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas 2D is unavailable");
  const gradient = context.createRadialGradient(
    size / 2,
    size / 2,
    0,
    size / 2,
    size / 2,
    size / 2
  );
  gradient.addColorStop(0, `${hex}cc`);
  gradient.addColorStop(0.35, `${hex}3d`);
  gradient.addColorStop(1, `${hex}00`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  disposableTextures.add(texture);
  return texture;
}

function geometry<T extends THREE.BufferGeometry>(value: T): T {
  disposableGeometries.add(value);
  return value;
}

function material<T extends THREE.Material>(value: T): T {
  disposableMaterials.add(value);
  return value;
}

function disposeScene(): void {
  if (animationFrame) cancelAnimationFrame(animationFrame);
  animationFrame = 0;
  if (recolorFrame) cancelAnimationFrame(recolorFrame);
  recolorFrame = 0;
  themeObserver?.disconnect();
  themeObserver = undefined;
  resizeObserver?.disconnect();
  resizeObserver = undefined;
  if (windowResizeListener) window.removeEventListener("resize", windowResizeListener);
  windowResizeListener = undefined;
  if (pointerListener) window.removeEventListener("pointermove", pointerListener);
  pointerListener = undefined;
  for (const item of disposableGeometries) item.dispose();
  for (const item of disposableMaterials) item.dispose();
  for (const item of disposableTextures) item.dispose();
  disposableGeometries.clear();
  disposableMaterials.clear();
  disposableTextures.clear();
  renderer?.dispose();
  renderer?.domElement.remove();
  renderer = undefined;
}

function boot(): void {
  const host = mount.value;
  if (!host) return;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const density = 760;

  const accentHex = validHex(css("--gid-accent", "#1F5FBF"), "#1F5FBF");
  const brassHex = validHex(css("--gid-brass", "#8A6323"), "#8A6323");
  const accent = new THREE.Color(accentHex);
  const brass = new THREE.Color(brassHex);
  const ink = new THREE.Color(validHex(css("--gid-ink", "#14151F"), "#14151F"));

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0, 0.15, 7.8);

  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  } catch {
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.domElement.setAttribute("aria-hidden", "true");
  renderer.domElement.style.display = "block";
  const mask =
    "radial-gradient(closest-side at 50% 50%, #000 58%, rgba(0,0,0,.5) 80%, transparent 100%)";
  renderer.domElement.style.maskImage = mask;
  renderer.domElement.style.webkitMaskImage = mask;
  host.appendChild(renderer.domElement);

  const world = new THREE.Group();
  scene.add(world);

  const glowMaterial = material(
    new THREE.SpriteMaterial({
      map: glowTexture(accentHex),
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      opacity: 0.5
    })
  );
  const glow = new THREE.Sprite(glowMaterial);
  glow.scale.set(9.5, 9.5, 1);
  glow.position.z = -2.2;
  scene.add(glow);

  const nodeCount = 12;
  const radius = 2;
  const points: THREE.Vector3[] = [];
  for (let index = 0; index < nodeCount; index += 1) {
    const y = 1 - (index / (nodeCount - 1)) * 2;
    const ringRadius = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = index * 2.39996;
    points.push(
      new THREE.Vector3(
        Math.cos(theta) * ringRadius * radius,
        y * radius,
        Math.sin(theta) * ringRadius * radius
      )
    );
  }

  const nodeGeometry = geometry(new THREE.SphereGeometry(0.066, 22, 22));
  const nodes = points.map((point, index) => {
    const nodeMaterial = material(
      new THREE.MeshBasicMaterial({
        color: index === 0 ? brass : accent,
        transparent: true,
        opacity: 0.95
      })
    );
    const node = new THREE.Mesh(nodeGeometry, nodeMaterial);
    node.position.copy(point);
    world.add(node);
    return node;
  });

  const ringGeometry = geometry(new THREE.RingGeometry(0.12, 0.135, 24));
  const halos = points.map((point, index) => {
    const haloMaterial = material(
      new THREE.MeshBasicMaterial({
        color: index === 0 ? brass : accent,
        transparent: true,
        opacity: 0.4,
        side: THREE.DoubleSide
      })
    );
    const halo = new THREE.Mesh(ringGeometry, haloMaterial);
    halo.position.copy(point);
    world.add(halo);
    return halo;
  });

  const edges: [number, number][] = [];
  for (let index = 0; index < nodeCount - 1; index += 1) edges.push([index, index + 1]);
  edges.push([0, 5], [1, 7], [2, 9], [3, 8], [4, 11], [6, 10], [0, 11]);
  const vertices: number[] = [];
  for (const [start, end] of edges) {
    const a = points[start];
    const b = points[end];
    if (!a || !b) continue;
    vertices.push(a.x, a.y, a.z, b.x, b.y, b.z);
  }
  const lineGeometry = geometry(new THREE.BufferGeometry());
  lineGeometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  const lines = new THREE.LineSegments(
    lineGeometry,
    material(new THREE.LineBasicMaterial({ color: accent, transparent: true, opacity: 0.44 }))
  );
  world.add(lines);

  const shellA = new THREE.LineSegments(
    geometry(new THREE.WireframeGeometry(geometry(new THREE.IcosahedronGeometry(3.05, 1)))),
    material(new THREE.LineBasicMaterial({ color: ink, transparent: true, opacity: 0.1 }))
  );
  const shellB = new THREE.LineSegments(
    geometry(new THREE.WireframeGeometry(geometry(new THREE.IcosahedronGeometry(3.7, 1)))),
    material(new THREE.LineBasicMaterial({ color: accent, transparent: true, opacity: 0.13 }))
  );
  world.add(shellA);
  world.add(shellB);

  const dust = new Float32Array(density * 3);
  for (let index = 0; index < density; index += 1) {
    const dustRadius = 3.4 + Math.random() * 3.4;
    const alpha = Math.random() * Math.PI * 2;
    const beta = Math.acos(2 * Math.random() - 1);
    dust[index * 3] = Math.sin(beta) * Math.cos(alpha) * dustRadius;
    dust[index * 3 + 1] = Math.cos(beta) * dustRadius * 0.8;
    dust[index * 3 + 2] = Math.sin(beta) * Math.sin(alpha) * dustRadius;
  }
  const dustGeometry = geometry(new THREE.BufferGeometry());
  dustGeometry.setAttribute("position", new THREE.Float32BufferAttribute(dust, 3));
  const cloud = new THREE.Points(
    dustGeometry,
    material(
      new THREE.PointsMaterial({
        color: ink,
        size: 0.03,
        transparent: true,
        opacity: 0.32,
        sizeAttenuation: true
      })
    )
  );
  world.add(cloud);

  const trailLength = 7;
  const pulseGeometry = geometry(new THREE.SphereGeometry(0.105, 18, 18));
  const trail: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>[] = [];
  for (let index = 0; index < trailLength; index += 1) {
    const pulse = new THREE.Mesh(
      pulseGeometry,
      material(
        new THREE.MeshBasicMaterial({
          color: brass,
          transparent: true,
          opacity: 1 - index / trailLength
        })
      )
    );
    pulse.scale.setScalar(1 - index / (trailLength * 1.35));
    world.add(pulse);
    trail.push(pulse);
  }

  const pointAt = (unit: number) => {
    const segment = Math.max(0, unit % (nodeCount - 1));
    const startIndex = Math.floor(segment);
    const start = points[startIndex] ?? points[0]!;
    const end = points[Math.min(nodeCount - 1, startIndex + 1)] ?? points[nodeCount - 1]!;
    return start.clone().lerp(end, segment - startIndex);
  };

  const render = () => renderer?.render(scene, camera);
  const recolor = () => {
    recolorFrame = 0;
    const nextAccent = validHex(css("--gid-accent", "#1F5FBF"), "#1F5FBF");
    const nextBrass = validHex(css("--gid-brass", "#8A6323"), "#8A6323");
    const nextInk = validHex(css("--gid-ink", "#14151F"), "#14151F");
    nodes.forEach((node, index) => node.material.color.set(index === 0 ? nextBrass : nextAccent));
    halos.forEach((halo, index) => halo.material.color.set(index === 0 ? nextBrass : nextAccent));
    lines.material.color.set(nextAccent);
    shellA.material.color.set(nextInk);
    shellB.material.color.set(nextAccent);
    cloud.material.color.set(nextInk);
    trail.forEach((pulse) => pulse.material.color.set(nextBrass));
    if (glowMaterial.map) {
      disposableTextures.delete(glowMaterial.map);
      glowMaterial.map.dispose();
    }
    glowMaterial.map = glowTexture(nextAccent);
    glowMaterial.needsUpdate = true;
    if (reducedMotion) render();
  };
  themeObserver = new MutationObserver(() => {
    if (recolorFrame) cancelAnimationFrame(recolorFrame);
    recolorFrame = requestAnimationFrame(recolor);
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-gid-theme", "data-gid-accent"]
  });
  const resize = () => {
    if (!renderer) return;
    const width = host.clientWidth || 1;
    const height = host.clientHeight || 1;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.fov = width < 620 ? 52 : height > width ? 46 : 40;
    camera.updateProjectionMatrix();
    if (reducedMotion) render();
  };

  if (typeof ResizeObserver === "function") {
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
  } else {
    windowResizeListener = resize;
    window.addEventListener("resize", resize, { passive: true });
  }
  resize();

  let mouseX = 0;
  let mouseY = 0;
  let targetX = 0;
  let targetY = 0;
  let scrollProgress = 0;
  if (!reducedMotion) {
    pointerListener = (event: PointerEvent) => {
      targetX = (event.clientX / window.innerWidth - 0.5) * 0.55;
      targetY = (event.clientY / window.innerHeight - 0.5) * 0.38;
    };
    window.addEventListener("pointermove", pointerListener, { passive: true });
  }

  const startedAt = performance.now();
  const frame = () => {
    const time = (performance.now() - startedAt) / 1000;
    mouseX += (targetX - mouseX) * 0.045;
    mouseY += (targetY - mouseY) * 0.045;
    const targetScroll = Math.min(1, window.scrollY / Math.max(1, window.innerHeight));
    scrollProgress += (targetScroll - scrollProgress) * 0.06;

    world.rotation.y = time * 0.11 + mouseX + scrollProgress * 0.6;
    world.rotation.x = Math.sin(time * 0.17) * 0.12 - mouseY;
    camera.position.z = 7.8 + scrollProgress * 2.4;
    camera.position.y = 0.15 + scrollProgress * 0.5;
    camera.lookAt(0, 0, 0);

    shellA.rotation.y = -time * 0.05;
    shellB.rotation.y = time * 0.035;
    shellB.rotation.x = time * 0.02;
    cloud.rotation.y = -time * 0.03;
    glowMaterial.opacity = 0.42 + Math.sin(time * 0.9) * 0.08;

    nodes.forEach((node, index) => {
      const pulse = Math.sin(time * 1.4 + index * 0.9);
      node.scale.setScalar(1 + pulse * 0.24);
      node.material.opacity = 0.6 + pulse * 0.35;
      const halo = halos[index];
      if (!halo) return;
      halo.scale.setScalar(1 + (pulse + 1) * 0.5);
      halo.material.opacity = 0.3 - (pulse + 1) * 0.12;
      halo.quaternion.copy(camera.quaternion);
    });

    const unit = time * 0.62;
    trail.forEach((pulse, index) => pulse.position.copy(pointAt(unit - index * 0.055)));
    render();
    animationFrame = requestAnimationFrame(frame);
  };

  if (reducedMotion) render();
  else frame();
}

function onMotionChange(): void {
  disposeScene();
  boot();
}

onMounted(() => {
  motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
  motionPreference.addEventListener("change", onMotionChange);
  boot();
});
onBeforeUnmount(() => {
  motionPreference?.removeEventListener("change", onMotionChange);
  disposeScene();
});
</script>

<template>
  <div ref="mount" class="seed-lattice" aria-hidden="true"></div>
</template>
