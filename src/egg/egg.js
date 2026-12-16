// The interactive egg on the sign-in poster. three.js and the egg mesh are
// loaded only on this screen. If WebGL is not available, the still render stays.
let cleanup = null;

export function stopEgg() {
  cleanup?.();
  cleanup = null;
}
window.stopEgg = stopEgg;

export async function startEgg() {
  stopEgg();
  const stage = document.getElementById('stage');
  if (!stage) return;
  const canvas = stage.querySelector('canvas');
  const reduced = matchMedia('(prefers-reduced-motion:reduce)').matches;
  let paused = reduced;
  let targetX = 0;
  let targetY = 0;
  let dragging = false;

  const tilt = (x, y) => {
    targetX = Math.max(-1, Math.min(1, x));
    targetY = Math.max(-1, Math.min(1, y));
    stage.style.setProperty('--tilt', targetX * 12 + 'deg');
    stage.style.setProperty('--lift', targetY * 10 + 'px');
  };
  stage.onpointermove = (e) => {
    if (!dragging && e.pointerType !== 'mouse') return;
    const r = stage.getBoundingClientRect();
    tilt((2 * (e.clientX - r.left)) / r.width - 1, (2 * (e.clientY - r.top)) / r.height - 1);
  };
  stage.onpointerdown = (e) => {
    dragging = true;
    stage.setPointerCapture(e.pointerId);
    stage.onpointermove(e);
  };
  stage.onpointerleave = () => dragging || tilt(0, 0);
  stage.onpointerup = stage.onpointercancel = () => {
    dragging = false;
    tilt(0, 0);
  };
  stage.onkeydown = (e) => {
    if (e.key.startsWith('Arrow')) {
      e.preventDefault();
      tilt(
        targetX + (e.key === 'ArrowRight' ? 0.2 : e.key === 'ArrowLeft' ? -0.2 : 0),
        targetY + (e.key === 'ArrowDown' ? 0.2 : e.key === 'ArrowUp' ? -0.2 : 0),
      );
    }
    if (e.key === 'Home') tilt(0, 0);
  };
  const motion = document.getElementById('motion');
  const syncButton = () => {
    motion.textContent = paused ? '▶' : 'Ⅱ';
    motion.title = paused ? 'Play orbit' : 'Pause orbit';
    motion.setAttribute('aria-label', motion.title);
    stage.classList.toggle('pause', paused);
  };
  motion.onclick = () => {
    paused = !paused;
    syncButton();
  };
  syncButton();

  let renderer, frame, observer, scene;
  const dispose = () => {
    cancelAnimationFrame(frame);
    observer?.disconnect();
    scene?.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
    renderer?.dispose();
    renderer?.forceContextLoss();
  };
  cleanup = dispose;

  try {
    const [THREE, mesh] = await Promise.all([
      import('./three-parts.js'),
      fetch(import.meta.env.BASE_URL + 'egg-geometry.json').then((r) => r.json()),
    ]);
    if (!stage.isConnected || cleanup !== dispose) return;

    renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-2.39, 2.39, 2.39, -2.39, 0.1, 30);
    camera.position.z = 8;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(mesh.position, 3));
    geometry.setIndex(mesh.index);
    geometry.computeVertexNormals();
    const shell = new THREE.MeshStandardMaterial({ color: 16770758, roughness: 0.5 });
    // Fine speckled grain on the shell.
    shell.onBeforeCompile = (s) => {
      s.vertexShader = 'varying vec3 vShell;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vShell=position;');
      s.fragmentShader =
        'varying vec3 vShell;\n' +
        s.fragmentShader.replace(
          '#include <color_fragment>',
          '#include <color_fragment>\n float grain=fract(sin(dot(floor(vShell*190.),vec3(12.9898,78.233,34.49)))*43758.5453);diffuseColor.rgb*=0.966+grain*0.058-0.09*step(0.993,grain);',
        );
    };
    const egg = new THREE.Mesh(geometry, shell);
    scene.add(egg);

    const cream = new THREE.MeshStandardMaterial({ color: 16776175, roughness: 0.23, metalness: 0.15 });
    const red = new THREE.MeshStandardMaterial({ color: 15345684, roughness: 0.17, metalness: 0.28 });
    const gold = new THREE.MeshStandardMaterial({ color: 16757574, roughness: 0.2, metalness: 0.48 });
    const rings = [];
    [
      [1.56, 1.19, -0.37, 0.018, cream, [[-0.9, 0.135, red]]],
      [1.82, 1.28, -0.35, 0.009, gold, [[3.7, 0.095, cream], [0.32, 0.08, gold]]],
      [2.12, 1.35, -0.32, 0.006, cream, [[2.92, 0.17, gold], [-0.32, 0.19, red]]],
    ].forEach(([radius, tiltAngle, roll, tube, material, moons]) => {
      const group = new THREE.Group();
      const axis = new THREE.Group();
      scene.add(group);
      group.add(axis);
      axis.add(new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 10, 180), material));
      for (const [angle, size, m] of moons) {
        const moon = new THREE.Mesh(new THREE.SphereGeometry(size, 40, 28), m);
        moon.position.set(radius * Math.cos(angle), radius * Math.sin(angle), 0);
        axis.add(moon);
      }
      rings.push({ group, axis, tilt: tiltAngle, roll });
    });
    scene.add(new THREE.HemisphereLight(16774888, 16736316, 1.15));
    for (const [x, y, z, color, intensity] of [
      [-4, 5, 4, 16775410, 3.2],
      [4, 2, -3, 16768704, 4],
      [-3, -2, -2, 16738354, 2],
      [2, -3, 0, 16720384, 1.2],
    ]) {
      const light = new THREE.DirectionalLight(color, intensity);
      light.position.set(x, y, z);
      scene.add(light);
    }

    let time = 0;
    let last = 0;
    let x = 0;
    let y = 0;
    const tick = (now) => {
      if (!stage.isConnected) return dispose();
      const dt = Math.min(0.04, (now - last) / 1000);
      last = now;
      if (!paused) time += dt;
      x += (targetX - x) * 0.1;
      y += (targetY - y) * 0.1;
      egg.rotation.set(0.06 + y * 0.8, x * 1.6 + time * 0.12, -0.36 + x * 0.38 + Math.sin(time * 0.7) * 0.07, 'ZXY');
      egg.position.y = Math.sin(time * 1.1) * 0.056;
      rings.forEach(({ group, axis, tilt: t, roll }, i) => {
        group.rotation.set(t - 0.18 + y * 0.48 + Math.sin(time * 0.55 + i) * 0.075, x * 0.32, roll + x * 0.32, 'ZYX');
        axis.rotation.z = time * (i % 2 ? -0.15 : 0.18) + x * (i + 1) * 0.72;
      });
      renderer.render(scene, camera);
      frame = requestAnimationFrame(tick);
    };
    observer = new ResizeObserver(() => renderer.setSize(stage.clientWidth, stage.clientHeight, false));
    observer.observe(stage);
    renderer.setSize(stage.clientWidth, stage.clientHeight, false);
    tick(0);
    stage.classList.add('ready');
  } catch (err) {
    console.warn('Showing the still render of the egg', err);
    dispose();
    stage.classList.add('still');
  }
}
