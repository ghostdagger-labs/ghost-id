// <ghost-hero> — three.js "seed lattice": 12 nodes (one per seed word) wired into a DAG
// inside counter-rotating shells, with entropy dust, an additive glow, a travelling pulse
// with a trail, mouse parallax and a scroll-driven dolly.
// Colors come from CSS custom properties and re-apply live when data-gid-theme / data-gid-accent change.
const THREE_URL = 'https://unpkg.com/three@0.160.0/build/three.module.js';

const css = (name, fallback) => {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;
  } catch (e) { return fallback; }
};

function glowTexture(THREE, hex) {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, hex + 'cc');
  g.addColorStop(0.35, hex + '3d');
  g.addColorStop(1, hex + '00');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(c);
  t.needsUpdate = true;
  return t;
}

class GhostHero extends HTMLElement {
  connectedCallback() {
    if (this._booted) return;
    this._booted = true;
    this.style.display = 'block';
    this.style.width = '100%';
    this.style.height = '100%';
    this._boot();
  }

  disconnectedCallback() {
    cancelAnimationFrame(this._raf);
    if (this._ro) this._ro.disconnect();
    if (this._mo) this._mo.disconnect();
    if (this._onMove) removeEventListener('pointermove', this._onMove);
    if (this._renderer) { this._renderer.dispose(); this._renderer.domElement.remove(); }
  }

  async _boot() {
    let THREE;
    try { THREE = await import(THREE_URL); } catch (e) { return; }

    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const density = parseInt(this.getAttribute('density') || '760', 10);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    camera.position.set(0, 0.15, 7.8);

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.appendChild(renderer.domElement);
    renderer.domElement.style.display = 'block';
    const MASK = 'radial-gradient(closest-side at 50% 50%, #000 58%, rgba(0,0,0,.5) 80%, transparent 100%)';
    renderer.domElement.style.maskImage = MASK;
    renderer.domElement.style.webkitMaskImage = MASK;
    this._renderer = renderer;

    const world = new THREE.Group();
    scene.add(world);

    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.5
    }));
    glow.scale.set(9.5, 9.5, 1);
    glow.position.z = -2.2;
    scene.add(glow);

    const N = 12, R = 2.0, pts = [];
    for (let i = 0; i < N; i++) {
      const y = 1 - (i / (N - 1)) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const th = i * 2.39996;
      pts.push(new THREE.Vector3(Math.cos(th) * r * R, y * R, Math.sin(th) * r * R));
    }

    const nodeGeo = new THREE.SphereGeometry(0.066, 22, 22);
    const nodes = pts.map((p) => {
      const m = new THREE.Mesh(nodeGeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95 }));
      m.position.copy(p);
      world.add(m);
      return m;
    });

    const ringGeo = new THREE.RingGeometry(0.12, 0.135, 24);
    const halos = pts.map((p) => {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.4, side: THREE.DoubleSide }));
      m.position.copy(p);
      world.add(m);
      return m;
    });

    const edges = [];
    for (let i = 0; i < N - 1; i++) edges.push([i, i + 1]);
    [[0, 5], [1, 7], [2, 9], [3, 8], [4, 11], [6, 10], [0, 11]].forEach(e => edges.push(e));
    const ev = [];
    edges.forEach(([a, b]) => { ev.push(pts[a].x, pts[a].y, pts[a].z, pts[b].x, pts[b].y, pts[b].z); });
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(ev, 3));
    const lines = new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ transparent: true, opacity: 0.44 }));
    world.add(lines);

    const shellA = new THREE.LineSegments(
      new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(3.05, 1)),
      new THREE.LineBasicMaterial({ transparent: true, opacity: 0.1 })
    );
    const shellB = new THREE.LineSegments(
      new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(3.7, 1)),
      new THREE.LineBasicMaterial({ transparent: true, opacity: 0.13 })
    );
    world.add(shellA);
    world.add(shellB);

    const dust = new Float32Array(density * 3);
    for (let i = 0; i < density; i++) {
      const rr = 3.4 + Math.random() * 3.4, a = Math.random() * Math.PI * 2, b = Math.acos(2 * Math.random() - 1);
      dust[i * 3] = Math.sin(b) * Math.cos(a) * rr;
      dust[i * 3 + 1] = Math.cos(b) * rr * 0.8;
      dust[i * 3 + 2] = Math.sin(b) * Math.sin(a) * rr;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.Float32BufferAttribute(dust, 3));
    const cloud = new THREE.Points(dustGeo, new THREE.PointsMaterial({
      size: 0.03, transparent: true, opacity: 0.32, sizeAttenuation: true
    }));
    world.add(cloud);

    const TRAIL = 7;
    const pulseGeo = new THREE.SphereGeometry(0.105, 18, 18);
    const trail = [];
    for (let i = 0; i < TRAIL; i++) {
      const m = new THREE.Mesh(pulseGeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 1 - i / TRAIL }));
      m.scale.setScalar(1 - i / (TRAIL * 1.35));
      world.add(m);
      trail.push(m);
    }
    const at = (u) => {
      const seg = Math.max(0, u % (N - 1));
      const i0 = Math.floor(seg);
      return pts[i0].clone().lerp(pts[Math.min(N - 1, i0 + 1)], seg - i0);
    };

    // live recolor: reads tokens and pushes them into every material
    const recolor = () => {
      const accentHex = css('--gid-spruce', '#4B3FA8');
      const brassHex = css('--gid-brass', '#8A6323');
      const inkHex = css('--gid-ink', '#14151F');
      nodes.forEach((n, i) => n.material.color.set(i === 0 ? brassHex : accentHex));
      halos.forEach((h, i) => h.material.color.set(i === 0 ? brassHex : accentHex));
      lines.material.color.set(accentHex);
      shellA.material.color.set(inkHex);
      shellB.material.color.set(accentHex);
      cloud.material.color.set(inkHex);
      trail.forEach(m => m.material.color.set(brassHex));
      if (glow.material.map) glow.material.map.dispose();
      glow.material.map = glowTexture(THREE, accentHex);
      glow.material.needsUpdate = true;
      if (reduce) renderer.render(scene, camera);
    };
    recolor();
    this._mo = new MutationObserver(() => requestAnimationFrame(recolor));
    this._mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-gid-theme', 'data-gid-accent'] });

    const resize = () => {
      const w = this.clientWidth || 1, h = this.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.fov = w < 620 ? 52 : (h > w ? 46 : 40);
      camera.updateProjectionMatrix();
      if (reduce) renderer.render(scene, camera);
    };
    this._ro = new ResizeObserver(resize);
    this._ro.observe(this);
    resize();

    let mx = 0, my = 0, tx = 0, ty = 0, sc = 0;
    if (!reduce) {
      this._onMove = (e) => {
        tx = (e.clientX / innerWidth - 0.5) * 0.55;
        ty = (e.clientY / innerHeight - 0.5) * 0.38;
      };
      addEventListener('pointermove', this._onMove, { passive: true });
    }

    const t0 = performance.now();
    const frame = () => {
      const t = (performance.now() - t0) / 1000;
      mx += (tx - mx) * 0.045;
      my += (ty - my) * 0.045;
      const target = Math.min(1, (scrollY || 0) / Math.max(1, innerHeight));
      sc += (target - sc) * 0.06;

      world.rotation.y = t * 0.11 + mx + sc * 0.6;
      world.rotation.x = Math.sin(t * 0.17) * 0.12 - my;
      camera.position.z = 7.8 + sc * 2.4;
      camera.position.y = 0.15 + sc * 0.5;
      camera.lookAt(0, 0, 0);

      shellA.rotation.y = -t * 0.05;
      shellB.rotation.y = t * 0.035;
      shellB.rotation.x = t * 0.02;
      cloud.rotation.y = -t * 0.03;
      glow.material.opacity = 0.42 + Math.sin(t * 0.9) * 0.08;

      nodes.forEach((n, i) => {
        const p = Math.sin(t * 1.4 + i * 0.9);
        n.scale.setScalar(1 + p * 0.24);
        n.material.opacity = 0.6 + p * 0.35;
        const h = halos[i];
        h.scale.setScalar(1 + (p + 1) * 0.5);
        h.material.opacity = 0.3 - (p + 1) * 0.12;
        h.quaternion.copy(camera.quaternion);
      });

      const u = t * 0.62;
      trail.forEach((m, i) => m.position.copy(at(u - i * 0.055)));

      renderer.render(scene, camera);
      this._raf = requestAnimationFrame(frame);
    };

    if (reduce) { renderer.render(scene, camera); } else { frame(); }
  }
}

if (!customElements.get('ghost-hero')) customElements.define('ghost-hero', GhostHero);
