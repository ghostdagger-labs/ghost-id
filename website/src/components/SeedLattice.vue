<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import * as THREE from "three";

const props = defineProps<{ nodeCount: number }>();
const emit = defineEmits<{ activeNode: [index: number | null] }>();
const mount = ref<HTMLElement>();
const ready = ref(false);
const dragging = ref(false);

let animationFrame = 0;
let recolorFrame = 0;
let resizeObserver: ResizeObserver | undefined;
let themeObserver: MutationObserver | undefined;
let motionPreference: MediaQueryList | undefined;
let renderer: THREE.WebGLRenderer | undefined;
let removeListeners: (() => void) | undefined;
const disposableGeometries = new Set<THREE.BufferGeometry>();
const disposableMaterials = new Set<THREE.Material>();
const disposableTextures = new Set<THREE.Texture>();

function colorToken(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
}

function glowTexture(hex: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 256;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas 2D is unavailable");
  const gradient = context.createRadialGradient(128, 128, 0, 128, 128, 128);
  gradient.addColorStop(0, `${hex}55`);
  gradient.addColorStop(0.45, `${hex}18`);
  gradient.addColorStop(1, `${hex}00`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, 256, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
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
  cancelAnimationFrame(animationFrame);
  cancelAnimationFrame(recolorFrame);
  animationFrame = recolorFrame = 0;
  removeListeners?.();
  removeListeners = undefined;
  themeObserver?.disconnect();
  resizeObserver?.disconnect();
  themeObserver = resizeObserver = undefined;
  for (const item of disposableGeometries) item.dispose();
  for (const item of disposableMaterials) item.dispose();
  for (const item of disposableTextures) item.dispose();
  disposableGeometries.clear();
  disposableMaterials.clear();
  disposableTextures.clear();
  renderer?.dispose();
  renderer?.domElement.remove();
  renderer = undefined;
  ready.value = dragging.value = false;
  emit("activeNode", null);
}

function boot(): void {
  const host = mount.value;
  if (!host) return;
  let reducedMotion = motionPreference?.matches ?? false;
  const accentHex = colorToken("--gid-accent", "#1F5FBF");
  const accent = new THREE.Color(accentHex);
  const brass = new THREE.Color(colorToken("--gid-brass", "#8A6323"));
  const ink = new THREE.Color(colorToken("--gid-ink", "#14151F"));
  const scene = new THREE.Scene();
  // A fixed-scale projection keeps the sphere round at every viewport and orientation.
  const camera = new THREE.OrthographicCamera(-3, 3, 3, -3, 0.1, 30);
  camera.position.z = 10;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  } catch {
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.domElement.setAttribute("aria-hidden", "true");
  host.appendChild(renderer.domElement);
  ready.value = true;

  const world = new THREE.Group();
  world.rotation.set(0.28, -0.35, -0.22);
  const initialRotation = world.quaternion.clone();
  scene.add(world);
  const radius = 2.4;
  const shellRadius = 3.05;
  const glowMaterial = material(
    new THREE.SpriteMaterial({
      map: glowTexture(accentHex),
      transparent: true,
      depthWrite: false,
      opacity: 0.55
    })
  );
  const glow = new THREE.Sprite(glowMaterial);
  glow.scale.set(6.6, 6.6, 1);
  glow.position.z = -4;
  scene.add(glow);

  // Preserve the original distribution and straight connections through the sphere.
  const points = Array.from({ length: props.nodeCount }, (_, index) => {
    const y = 1 - (index / (props.nodeCount - 1)) * 2;
    const ringRadius = Math.sqrt(Math.max(0, 1 - y * y));
    const angle = index * 2.39996;
    return new THREE.Vector3(
      Math.cos(angle) * ringRadius,
      y,
      Math.sin(angle) * ringRadius
    ).multiplyScalar(radius);
  });
  const pointAt = (unit: number, target = new THREE.Vector3()) => {
    const wrapped = ((unit % props.nodeCount) + props.nodeCount) % props.nodeCount;
    const index = Math.floor(wrapped);
    return target
      .copy(points[index]!)
      .lerp(points[(index + 1) % props.nodeCount]!, wrapped - index);
  };
  const nodeGeometry = geometry(new THREE.SphereGeometry(0.075, 22, 22));
  const nodes = points.map((point) => {
    const node = new THREE.Mesh(
      nodeGeometry,
      material(
        new THREE.MeshBasicMaterial({
          color: accent,
          transparent: true,
          depthWrite: false
        })
      )
    );
    node.position.copy(point);
    world.add(node);
    return node;
  });
  const ringGeometry = geometry(new THREE.RingGeometry(0.12, 0.132, 64));
  const halos = points.map((point) => {
    const halo = new THREE.Mesh(
      ringGeometry,
      material(
        new THREE.MeshBasicMaterial({
          color: brass,
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide
        })
      )
    );
    halo.position.copy(point);
    world.add(halo);
    return halo;
  });

  const makeLine = (lineGeometry: THREE.BufferGeometry, opacity: number) => {
    geometry(lineGeometry);
    lineGeometry.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(
        new Float32Array(lineGeometry.getAttribute("position").count * 3).fill(1),
        3
      )
    );
    const line = new THREE.LineSegments(
      lineGeometry,
      material(
        new THREE.LineBasicMaterial({
          color: accent,
          transparent: true,
          opacity,
          vertexColors: true,
          depthWrite: false
        })
      )
    );
    world.add(line);
    return line;
  };
  const edges = new Set<string>();
  const connect = (start: number, end: number) => {
    const key = [start, end].sort((a, b) => a - b).join(":");
    if (edges.has(key) || !points[start] || !points[end]) return undefined;
    edges.add(key);
    return makeLine(new THREE.BufferGeometry().setFromPoints([points[start], points[end]]), 0.44);
  };
  const segments = points.map((_, index) => connect(index, (index + 1) % props.nodeCount)!);
  const crossLinks = [
    [0, 5],
    [1, 7],
    [2, 9],
    [3, 8],
    [4, 11],
    [6, 10]
  ].flatMap(([start, end]) => {
    const line = connect(start!, end!);
    return line ? [line] : [];
  });
  // One dense shell replaces the two overlaid shells. EdgesGeometry welds coincident
  // vertices and emits each shared triangle edge once, without coplanar diagonals.
  const lattice = makeLine(
    new THREE.EdgesGeometry(geometry(new THREE.IcosahedronGeometry(shellRadius, 2)), 1),
    0.24
  );
  const allLines = [...segments, ...crossLinks, lattice];

  const dust = new Float32Array(760 * 3);
  for (let index = 0; index < dust.length; index += 3) {
    const dustRadius = 1.8 + Math.random() * 1.45;
    const angle = Math.random() * Math.PI * 2;
    const y = Math.random() * 2 - 1;
    const ringRadius = Math.sqrt(1 - y * y);
    dust[index] = Math.cos(angle) * ringRadius * dustRadius;
    dust[index + 1] = y * dustRadius;
    dust[index + 2] = Math.sin(angle) * ringRadius * dustRadius;
  }
  const dustGeometry = geometry(new THREE.BufferGeometry());
  dustGeometry.setAttribute("position", new THREE.Float32BufferAttribute(dust, 3));
  const cloud = new THREE.Points(
    dustGeometry,
    material(
      new THREE.PointsMaterial({
        color: ink,
        size: 0.9,
        sizeAttenuation: false,
        transparent: true,
        opacity: 0.2,
        depthWrite: false
      })
    )
  );
  world.add(cloud);

  const pulseGeometry = geometry(new THREE.SphereGeometry(0.065, 18, 18));
  const trail = Array.from({ length: 7 }, (_, index) => {
    const pulse = new THREE.Mesh(
      pulseGeometry,
      material(
        new THREE.MeshBasicMaterial({
          color: brass,
          transparent: true,
          depthWrite: false,
          opacity: (1 - index / 7) * 0.9
        })
      )
    );
    pulse.scale.setScalar(1 - index / 9);
    world.add(pulse);
    return pulse;
  });

  let width = 1;
  let height = 1;
  let elapsed = 0;
  let activeNode: number | null = null;
  let pointerId: number | undefined;
  let pointerX = 0;
  let pointerY = 0;
  let pointerOver = false;
  let lastMove = 0;
  let releasedAt = 0;
  let angularSpeed = 0;
  let idleBlend = 1;
  const previousPoint = new THREE.Vector3();
  const currentPoint = new THREE.Vector3();
  const projectedPoint = new THREE.Vector3();
  const worldPoint = new THREE.Vector3();
  const rotationDelta = new THREE.Quaternion();
  const worldInverse = new THREE.Quaternion();
  const momentumAxis = new THREE.Vector3(0, 1, 0);
  const up = new THREE.Vector3(0, 1, 0);

  const hoveredNode = (): number | null => {
    if (!pointerOver || dragging.value) return null;
    let nearest: number | null = null;
    let nearestDistance = 16;
    for (const [index, node] of nodes.entries()) {
      projectedPoint.copy(node.position).applyMatrix4(world.matrixWorld).project(camera);
      const x = ((projectedPoint.x + 1) * width) / 2;
      const y = ((1 - projectedPoint.y) * height) / 2;
      const distance = Math.hypot(pointerX - x, pointerY - y);
      if (distance < nearestDistance) {
        nearest = index;
        nearestDistance = distance;
      }
    }
    return nearest;
  };

  const draw = () => {
    cloud.rotation.y = -elapsed * 0.02;
    glowMaterial.opacity = 0.5 + Math.sin(elapsed * 0.7) * 0.06;
    world.updateMatrixWorld(true);
    const hovered = hoveredNode();
    const unit = elapsed / 2.4;
    const step = Math.floor(unit) % props.nodeCount;
    const phase = unit % 1;
    const travel = Math.max(0, (phase - 0.25) / 0.75);
    const nextActive = hovered ?? (reducedMotion ? null : step);
    if (nextActive !== activeNode) {
      activeNode = nextActive;
      emit("activeNode", activeNode);
    }
    worldInverse.copy(world.quaternion).invert();
    nodes.forEach((node, index) => {
      const selected = index === activeNode;
      worldPoint.copy(node.position).applyMatrix4(world.matrixWorld);
      const depth = (worldPoint.z / radius + 1) / 2;
      node.material.color.copy(selected ? brass : accent);
      node.material.opacity = selected ? 1 : 0.38 + depth * 0.5;
      const breathing = reducedMotion ? 0 : Math.sin(elapsed * 1.1 + index * 0.9) * 0.1;
      node.scale.setScalar(selected ? 1.2 : 0.9 + depth * 0.15 + breathing);
      const halo = halos[index]!;
      halo.material.color.copy(selected ? brass : accent);
      // Cancel the parent's rotation before applying the camera's world orientation.
      halo.quaternion.copy(worldInverse).multiply(camera.quaternion);
      const ringPhase = reducedMotion ? 0.25 : (elapsed * 0.35 + index * 0.17) % 1;
      halo.scale.setScalar(selected && hovered !== null ? 1.25 : 1 + ringPhase * 0.9);
      halo.material.opacity = selected ? 0.48 : (1 - ringPhase) * 0.2;
    });
    segments.forEach((segment, index) => {
      segment.material.color.copy(index === activeNode ? brass : accent);
      segment.material.opacity = index === activeNode ? 0.65 : 0.44;
    });
    for (const line of allLines) {
      const positions = line.geometry.getAttribute("position");
      const colors = line.geometry.getAttribute("color");
      for (let index = 0; index < positions.count; index += 1) {
        worldPoint.fromBufferAttribute(positions, index).applyMatrix4(world.matrixWorld);
        const depth = (worldPoint.z / (line === lattice ? shellRadius : radius) + 1) / 2;
        // Rear edges remain visible but recede, avoiding the doubled foreground weight.
        const brightness = line === lattice ? 0.07 + depth * depth * 0.93 : 0.24 + depth * 0.76;
        colors.setXYZ(index, brightness, brightness, brightness);
      }
      colors.needsUpdate = true;
    }
    trail.forEach((pulse, index) => {
      pulse.visible = !reducedMotion && hovered === null;
      pointAt(step + travel * travel * (3 - 2 * travel) - index * 0.035, pulse.position);
    });
    renderer?.render(scene, camera);
  };

  const resize = () => {
    width = host.clientWidth || 1;
    height = host.clientHeight || 1;
    renderer?.setSize(width, height, false);
    // Fit the shell and surrounding dust, with breathing room on the shorter edge.
    const halfSpan = (shellRadius + 0.25) / 0.9;
    const aspect = width / height;
    camera.left = -halfSpan * Math.max(1, aspect);
    camera.right = -camera.left;
    camera.top = halfSpan * Math.max(1, 1 / aspect);
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    draw();
  };
  if (typeof ResizeObserver === "function") {
    resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
  } else window.addEventListener("resize", resize, { passive: true });
  resize();

  const recolor = () => {
    recolorFrame = 0;
    const hex = colorToken("--gid-accent", "#1F5FBF");
    accent.set(hex);
    brass.set(colorToken("--gid-brass", "#8A6323"));
    ink.set(colorToken("--gid-ink", "#14151F"));
    [...crossLinks, lattice].forEach((line) => line.material.color.copy(accent));
    cloud.material.color.copy(ink);
    trail.forEach((pulse) => pulse.material.color.copy(brass));
    if (glowMaterial.map) {
      disposableTextures.delete(glowMaterial.map);
      glowMaterial.map.dispose();
    }
    glowMaterial.map = glowTexture(hex);
    draw();
  };
  themeObserver = new MutationObserver(() => {
    cancelAnimationFrame(recolorFrame);
    recolorFrame = requestAnimationFrame(recolor);
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-gid-theme", "data-gid-accent"]
  });

  const locatePointer = (event: PointerEvent) => {
    const bounds = host.getBoundingClientRect();
    pointerX = event.clientX - bounds.left;
    pointerY = event.clientY - bounds.top;
    pointerOver = pointerX >= 0 && pointerX <= width && pointerY >= 0 && pointerY <= height;
  };
  const trackballPoint = (target: THREE.Vector3) => {
    const scale = Math.min(width, height) * 0.4;
    const x = (pointerX - width / 2) / scale;
    const y = (height / 2 - pointerY) / scale;
    return target.set(x, y, Math.sqrt(Math.max(0, 1 - x * x - y * y))).normalize();
  };
  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || pointerId !== undefined || !event.isPrimary) return;
    locatePointer(event);
    pointerId = event.pointerId;
    dragging.value = true;
    angularSpeed = idleBlend = 0;
    lastMove = performance.now();
    trackballPoint(previousPoint);
    host.setPointerCapture(event.pointerId);
    draw();
  };
  const onPointerMove = (event: PointerEvent) => {
    if (pointerId !== undefined && event.pointerId !== pointerId) return;
    locatePointer(event);
    if (dragging.value) {
      trackballPoint(currentPoint);
      rotationDelta.setFromUnitVectors(previousPoint, currentPoint);
      world.quaternion.premultiply(rotationDelta).normalize();
      const angle = 2 * Math.acos(THREE.MathUtils.clamp(rotationDelta.w, -1, 1));
      const now = performance.now();
      if (angle > 0.0001) {
        momentumAxis.set(rotationDelta.x, rotationDelta.y, rotationDelta.z).normalize();
        angularSpeed = Math.min(2, angle / Math.max(0.008, (now - lastMove) / 1000));
      } else angularSpeed = 0;
      lastMove = now;
      previousPoint.copy(currentPoint);
    }
    if (reducedMotion || dragging.value) draw();
  };
  const endDrag = (event: PointerEvent) => {
    if (event.pointerId !== pointerId) return;
    const captured = pointerId;
    pointerId = undefined;
    dragging.value = false;
    releasedAt = performance.now();
    if (reducedMotion || event.type !== "pointerup" || releasedAt - lastMove > 100)
      angularSpeed = 0;
    if (event.pointerType === "touch") pointerOver = false;
    if (host.hasPointerCapture(captured)) host.releasePointerCapture(captured);
    draw();
  };
  const onPointerLeave = () => {
    pointerOver = false;
    if (reducedMotion) draw();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const rotations: Record<string, [THREE.Vector3, number]> = {
      ArrowLeft: [up, -0.16],
      ArrowRight: [up, 0.16],
      ArrowUp: [new THREE.Vector3(1, 0, 0), -0.16],
      ArrowDown: [new THREE.Vector3(1, 0, 0), 0.16]
    };
    const rotation = rotations[event.key];
    if (!rotation && event.key !== "Home") return;
    event.preventDefault();
    angularSpeed = idleBlend = 0;
    releasedAt = performance.now();
    pointerOver = false;
    if (rotation)
      world.quaternion.premultiply(rotationDelta.setFromAxisAngle(...rotation)).normalize();
    else world.quaternion.copy(initialRotation);
    draw();
  };
  host.addEventListener("pointerdown", onPointerDown);
  host.addEventListener("pointermove", onPointerMove);
  host.addEventListener("pointerup", endDrag);
  host.addEventListener("pointercancel", endDrag);
  host.addEventListener("lostpointercapture", endDrag);
  host.addEventListener("pointerleave", onPointerLeave);
  host.addEventListener("keydown", onKeyDown);
  removeListeners = () => {
    host.removeEventListener("pointerdown", onPointerDown);
    host.removeEventListener("pointermove", onPointerMove);
    host.removeEventListener("pointerup", endDrag);
    host.removeEventListener("pointercancel", endDrag);
    host.removeEventListener("lostpointercapture", endDrag);
    host.removeEventListener("pointerleave", onPointerLeave);
    host.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("resize", resize);
    motionPreference?.removeEventListener("change", onMotionChange);
    if (pointerId !== undefined && host.hasPointerCapture(pointerId))
      host.releasePointerCapture(pointerId);
  };

  let previousTime = performance.now();
  const frame = (now: number) => {
    const delta = Math.min((now - previousTime) / 1000, 0.05);
    previousTime = now;
    const hovering = hoveredNode() !== null;
    if (!dragging.value && !hovering) {
      elapsed += delta;
      if (angularSpeed > 0.001) {
        world.quaternion.premultiply(
          rotationDelta.setFromAxisAngle(momentumAxis, angularSpeed * delta)
        );
        angularSpeed *= Math.exp(-3.8 * delta);
      }
      const idleTarget = now - releasedAt > 1200 ? 1 : 0;
      idleBlend += (idleTarget - idleBlend) * (1 - Math.exp(-2 * delta));
      world.quaternion
        .premultiply(rotationDelta.setFromAxisAngle(up, 0.035 * idleBlend * delta))
        .normalize();
    }
    draw();
    animationFrame = requestAnimationFrame(frame);
  };
  const onMotionChange = () => {
    reducedMotion = motionPreference?.matches ?? false;
    cancelAnimationFrame(animationFrame);
    angularSpeed = 0;
    previousTime = performance.now();
    draw();
    if (!reducedMotion) animationFrame = requestAnimationFrame(frame);
  };
  motionPreference?.addEventListener("change", onMotionChange);
  if (!reducedMotion) animationFrame = requestAnimationFrame(frame);
}

onMounted(() => {
  motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
  boot();
});
onBeforeUnmount(() => {
  disposeScene();
});
</script>

<template>
  <div
    ref="mount"
    class="seed-lattice"
    :class="{ 'seed-lattice--ready': ready, 'seed-lattice--dragging': dragging }"
    :tabindex="ready ? 0 : undefined"
    role="img"
    aria-label="Seed phrase constellation"
    aria-description="Use the arrow keys to rotate and Home to reset."
  ></div>
</template>
