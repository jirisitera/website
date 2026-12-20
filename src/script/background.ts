import * as THREE from "three";
import vertexSrc from "./shaders/vertex.glsl?raw";
import fragmentSrc from "./shaders/fragment.glsl?raw";

const PIXEL_SIZE = 4;
const MAX_CLICKS = 10;
const RIPPLE_LIFETIME = 3;
const FRAME_INTERVAL = 1000 / 30;

function initBackground(canvas: HTMLCanvasElement) {
  let renderer: THREE.WebGLRenderer;
  try {
    const context = canvas.getContext("webgl2", { alpha: true, antialias: false });
    if (!context) return;
    renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true, antialias: false });
  } catch {
    // Keep the CSS background when WebGL is unavailable.
    return;
  }
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(1);
  const uniforms = {
    uResolution: { value: new THREE.Vector2() },
    uViewport: { value: new THREE.Vector2() },
    uTime: { value: 0 },
    uCoverage: { value: 0.08 },
    uContrast: { value: 1.0 },
    uBrightness: { value: 0.75 },
    uRippleStrength: { value: 0.8 },
    uRippleLifetime: { value: RIPPLE_LIFETIME },
    uClickPosition: { value: Array.from({ length: MAX_CLICKS }, () => new THREE.Vector2()) },
    uClickTimes: { value: new Float32Array(MAX_CLICKS).fill(-RIPPLE_LIFETIME) },
  };
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geometry = new THREE.PlaneGeometry(2, 2);
  const material = new THREE.ShaderMaterial({
    vertexShader: vertexSrc,
    fragmentShader: fragmentSrc,
    uniforms,
    glslVersion: THREE.GLSL3,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  scene.add(new THREE.Mesh(geometry, material));
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let lastTimestamp: number | undefined;
  let contextLost = false;
  let disposed = false;
  let clickIndex = 0;

  function animate(timestamp: number) {
    frame = 0;
    if (disposed || contextLost || document.hidden || reducedMotion.matches) return;
    if (lastTimestamp === undefined || timestamp - lastTimestamp >= FRAME_INTERVAL) {
      if (lastTimestamp !== undefined) uniforms.uTime.value += (timestamp - lastTimestamp) / 1000;
      lastTimestamp = timestamp;
      renderer.render(scene, camera);
    }
    frame = requestAnimationFrame(animate);
  }
  function updateAnimation() {
    cancelAnimationFrame(frame);
    frame = 0;
    lastTimestamp = undefined;
    if (disposed || contextLost || document.hidden) return;
    if (reducedMotion.matches) {
      uniforms.uClickTimes.value.fill(-RIPPLE_LIFETIME);
      renderer.render(scene, camera);
    } else {
      frame = requestAnimationFrame(animate);
    }
  }
  function resize() {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height || contextLost || disposed) return;
    const w = Math.max(1, Math.ceil(width / PIXEL_SIZE));
    const h = Math.max(1, Math.ceil(height / PIXEL_SIZE));
    renderer.setSize(w, h, false);
    uniforms.uResolution.value.set(w, h);
    uniforms.uViewport.value.set(width, height);
    if (!document.hidden) renderer.render(scene, camera);
  }
  function onPointerDown(event: PointerEvent) {
    if (reducedMotion.matches || document.hidden || contextLost || !event.isPrimary || event.button !== 0) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const x = (event.clientX - rect.left) / rect.width;
    const y = 1 - (event.clientY - rect.top) / rect.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    uniforms.uClickPosition.value[clickIndex].set(x, y);
    uniforms.uClickTimes.value[clickIndex] = uniforms.uTime.value;
    clickIndex = (clickIndex + 1) % MAX_CLICKS;
  }
  function onContextLost(event: Event) {
    event.preventDefault();
    contextLost = true;
    updateAnimation();
  }
  function onContextRestored() {
    contextLost = false;
    resize();
    updateAnimation();
  }
  function dispose() {
    disposed = true;
    cancelAnimationFrame(frame);
    observer.disconnect();
    window.removeEventListener("pointerdown", onPointerDown, true);
    document.removeEventListener("visibilitychange", updateAnimation);
    reducedMotion.removeEventListener("change", updateAnimation);
    canvas.removeEventListener("webglcontextlost", onContextLost);
    canvas.removeEventListener("webglcontextrestored", onContextRestored);
    geometry.dispose();
    material.dispose();
    renderer.dispose();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  window.addEventListener("pointerdown", onPointerDown, { capture: true });
  document.addEventListener("visibilitychange", updateAnimation);
  reducedMotion.addEventListener("change", updateAnimation);
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);
  document.addEventListener("astro:before-swap", dispose, { once: true });
  resize();
  updateAnimation();
}
const canvas = document.getElementById("canvas");
if (canvas instanceof HTMLCanvasElement) initBackground(canvas);
