import vertexSrc from "./shaders/vertex.glsl?raw";
import fragmentSrc from "./shaders/fragment.glsl?raw";

const PIXEL_SIZE = 4;
const MAX_CLICKS = 10;
const RIPPLE_LIFETIME = 3;
const FRAME_INTERVAL = 1000 / 30;
const POINTER_FOLLOW_SPEED = 5;
const POINTER_FADE_SPEED = 4;
const WAKE_SPEED = 3;

function createProgram(gl: WebGL2RenderingContext) {
  const program = gl.createProgram();
  const sources = [
    [gl.VERTEX_SHADER, vertexSrc],
    [gl.FRAGMENT_SHADER, fragmentSrc],
  ] as const;
  for (const [type, source] of sources) {
    const shader = gl.createShader(type);
    if (!shader) {
      return null;
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      console.error("Background shader failed to compile:", gl.getShaderInfoLog(shader));
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}
// a css color as rgb, scaled so that its brightest channel is 1
function getTint(color: string) {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) {
    return [1, 1, 1];
  }
  // the canvas turns any opaque css color into #rrggbb
  context.fillStyle = "#ffffff";
  context.fillStyle = color;
  const channels = /^#(..)(..)(..)$/.exec(context.fillStyle)?.slice(1) ?? ["ff", "ff", "ff"];
  const rgb = channels.map((channel) => parseInt(channel, 16));
  const brightest = Math.max(...rgb, 1);
  return rgb.map((channel) => channel / brightest);
}
function initBackground(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
  const uniforms = {
    uResolution: [1, 1],
    uViewport: [1, 1],
    uTime: 0,
    uCoverage: 0.08,
    uContrast: 1.0,
    uTint: getTint(getComputedStyle(document.documentElement).getPropertyValue("--color-accent").trim()),
    uBrightness: 0.5,
    uRippleBrightness: 1.0,
    uRippleStrength: 0.8,
    uRippleLifetime: RIPPLE_LIFETIME,
    uClickPosition: new Float32Array(MAX_CLICKS * 2),
    uClickTimes: new Float32Array(MAX_CLICKS).fill(-RIPPLE_LIFETIME),
    uPointer: [0.5, 0.5],
    uPointerStrength: 0,
    uPointerRadius: 0.1,
    uPointerWarp: 0.35,
    uPointerCoverage: 0.1,
    uPointerBrightness: 0.1,
    uFlow: 0.2,
    uColorShift: 1.0,
    uColorFrom: getTint("#faeadc"),
    uColorTo: getTint("#deeeff"),
    uWake: 0.12,
    uWakeRadius: 0.2,
    uPointerVelocity: [0, 0],
  };
  type UniformName = keyof typeof uniforms;
  let uniformInfo: {
    name: UniformName;
    type: number;
    location: WebGLUniformLocation | null;
  }[] = [];

  // everything created here is lost with the context, so this runs again once it is restored
  function setup() {
    const program = createProgram(gl);
    if (!program) {
      return false;
    }
    gl.useProgram(program);
    uniformInfo = [];
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const info = gl.getActiveUniform(program, i);
      if (info) {
        // arrays are reported as "name[0]"
        const name = info.name.replace("[0]", "") as UniformName;
        uniformInfo.push({
          name,
          type: info.type,
          location: gl.getUniformLocation(program, info.name),
        });
      }
    }
    return true;
  }
  if (!setup()) {
    return;
  }

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let lastTimestamp: number | undefined;
  let contextLost = false;
  let clickIndex = 0;
  let pointerActive = false;
  let pointerTarget = [0.5, 0.5];

  function updatePointer(delta: number) {
    const follow = 1 - Math.exp(-POINTER_FOLLOW_SPEED * delta);
    const fade = 1 - Math.exp(-POINTER_FADE_SPEED * delta);
    const settle = 1 - Math.exp(-WAKE_SPEED * delta);
    const previous = uniforms.uPointer;
    uniforms.uPointer = previous.map((value, i) => value + (pointerTarget[i] - value) * follow);
    // in viewport heights per second, eased towards a limit of 1 so fast flicks do not tear the pattern
    const [width, height] = uniforms.uViewport;
    const vx = delta ? ((uniforms.uPointer[0] - previous[0]) * width) / height / delta : 0;
    const vy = delta ? (uniforms.uPointer[1] - previous[1]) / delta : 0;
    const limit = 1 + Math.hypot(vx, vy);
    uniforms.uPointerVelocity = uniforms.uPointerVelocity.map((value, i) => value + ([vx, vy][i] / limit - value) * settle);
    uniforms.uPointerStrength += (Number(pointerActive) - uniforms.uPointerStrength) * fade;
  }
  function render() {
    for (const { name, type, location } of uniformInfo) {
      const value = uniforms[name];
      const data = typeof value === "number" ? [value] : value;
      if (type === gl.FLOAT_VEC3) {
        gl.uniform3fv(location, data);
      } else if (type === gl.FLOAT_VEC2) {
        gl.uniform2fv(location, data);
      } else {
        gl.uniform1fv(location, data);
      }
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function animate(timestamp: number) {
    frame = 0;
    if (contextLost || document.hidden || reducedMotion.matches) {
      return;
    }
    if (lastTimestamp === undefined || timestamp - lastTimestamp >= FRAME_INTERVAL) {
      if (lastTimestamp !== undefined) {
        const delta = (timestamp - lastTimestamp) / 1000;
        uniforms.uTime += delta;
        updatePointer(delta);
      }
      lastTimestamp = timestamp;
      render();
    }
    frame = requestAnimationFrame(animate);
  }
  function updateAnimation() {
    cancelAnimationFrame(frame);
    frame = 0;
    lastTimestamp = undefined;
    if (contextLost || document.hidden) {
      return;
    }
    if (reducedMotion.matches) {
      uniforms.uClickTimes.fill(-RIPPLE_LIFETIME);
      uniforms.uPointerStrength = 0;
      uniforms.uPointerVelocity = [0, 0];
      render();
    } else {
      frame = requestAnimationFrame(animate);
    }
  }
  function resize() {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height || contextLost) {
      return;
    }
    const w = Math.max(1, Math.ceil(width / PIXEL_SIZE));
    const h = Math.max(1, Math.ceil(height / PIXEL_SIZE));
    canvas.width = w;
    canvas.height = h;
    gl.viewport(0, 0, w, h);
    uniforms.uResolution = [w, h];
    uniforms.uViewport = [width, height];
    if (!document.hidden) {
      render();
    }
  }
  function onPointerDown(event: PointerEvent) {
    if (reducedMotion.matches || document.hidden || contextLost || !event.isPrimary || event.button !== 0) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      return;
    }
    const x = (event.clientX - rect.left) / rect.width;
    const y = 1 - (event.clientY - rect.top) / rect.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) {
      return;
    }
    uniforms.uClickPosition.set([x, y], clickIndex * 2);
    uniforms.uClickTimes[clickIndex] = uniforms.uTime;
    clickIndex = (clickIndex + 1) % MAX_CLICKS;
  }
  function onPointerMove(event: PointerEvent) {
    // touch has no hovering cursor to follow
    if (event.pointerType === "touch") {
      return;
    }
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) {
      return;
    }
    pointerTarget = [(event.clientX - rect.left) / rect.width, 1 - (event.clientY - rect.top) / rect.height];
    // fade in at the cursor instead of sliding over from where it last left
    if (!pointerActive && uniforms.uPointerStrength < 0.05) {
      uniforms.uPointer = pointerTarget;
    }
    pointerActive = true;
  }
  function onPointerLeave() {
    pointerActive = false;
  }
  function onContextLost(event: Event) {
    event.preventDefault();
    contextLost = true;
    updateAnimation();
  }
  function onContextRestored() {
    if (!setup()) {
      return;
    }
    contextLost = false;
    resize();
    updateAnimation();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  window.addEventListener("pointerdown", onPointerDown, { capture: true });
  window.addEventListener("pointermove", onPointerMove, { passive: true });
  document.documentElement.addEventListener("pointerleave", onPointerLeave);
  document.addEventListener("visibilitychange", updateAnimation);
  reducedMotion.addEventListener("change", updateAnimation);
  canvas.addEventListener("webglcontextlost", onContextLost);
  canvas.addEventListener("webglcontextrestored", onContextRestored);
  resize();
  updateAnimation();
}
const canvas = document.getElementById("canvas");
if (canvas instanceof HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", { antialias: false, depth: false });
  // the CSS background stays visible when WebGL is unavailable
  if (gl) {
    initBackground(canvas, gl);
  }
}
