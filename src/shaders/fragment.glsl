#version 300 es
precision highp float;

#define Bayer4(a) (Bayer2(0.5 * a) * 0.25 + Bayer2(a))
#define Bayer8(a) (Bayer4(0.5 * a) * 0.25 + Bayer2(a))
#define FBM_OCTAVES 3
#define FBM_LACUNARITY 2.0
#define FBM_GAIN 0.5
#define FBM_SCALE 4.0
#define MAX_CLICKS 10

uniform vec2 uResolution;
uniform vec2 uViewport;
uniform float uTime;
uniform float uCoverage;
uniform float uContrast;
uniform vec3 uTint;
uniform float uBrightness;
uniform float uRippleBrightness;
uniform float uRippleStrength;
uniform float uRippleLifetime;
uniform vec2 uClickPosition[MAX_CLICKS];
uniform float uClickTimes[MAX_CLICKS];
uniform vec2 uPointer;
uniform float uPointerStrength;
uniform float uPointerRadius;
uniform float uPointerWarp;
uniform float uPointerCoverage;
uniform float uPointerBrightness;
uniform float uFlow;
uniform float uColorShift;
uniform vec3 uColorFrom;
uniform vec3 uColorTo;
uniform float uWake;
uniform float uWakeRadius;
uniform vec2 uPointerVelocity;

out vec4 fragColor;

float Bayer2(vec2 a) {
  a = floor(a);
  return fract(a.x / 2.0 + a.y * a.y * 0.75);
}
float hash11(float n) {
  return fract(sin(n) * 43758.5453);
}
float vnoise(vec3 p) {
  vec3 ip = floor(p);
  vec3 fp = fract(p);
  float n000 = hash11(dot(ip + vec3(0.0, 0.0, 0.0), vec3(1.0, 57.0, 113.0)));
  float n100 = hash11(dot(ip + vec3(1.0, 0.0, 0.0), vec3(1.0, 57.0, 113.0)));
  float n010 = hash11(dot(ip + vec3(0.0, 1.0, 0.0), vec3(1.0, 57.0, 113.0)));
  float n110 = hash11(dot(ip + vec3(1.0, 1.0, 0.0), vec3(1.0, 57.0, 113.0)));
  float n001 = hash11(dot(ip + vec3(0.0, 0.0, 1.0), vec3(1.0, 57.0, 113.0)));
  float n101 = hash11(dot(ip + vec3(1.0, 0.0, 1.0), vec3(1.0, 57.0, 113.0)));
  float n011 = hash11(dot(ip + vec3(0.0, 1.0, 1.0), vec3(1.0, 57.0, 113.0)));
  float n111 = hash11(dot(ip + vec3(1.0, 1.0, 1.0), vec3(1.0, 57.0, 113.0)));
  vec3 w = fp * fp * fp * (fp * (fp * 6.0 - 15.0) + 10.0);
  float x00 = mix(n000, n100, w.x);
  float x10 = mix(n010, n110, w.x);
  float x01 = mix(n001, n101, w.x);
  float x11 = mix(n011, n111, w.x);
  float y0  = mix(x00, x10, w.y);
  float y1  = mix(x01, x11, w.y);
  return mix(y0, y1, w.z) * 2.0 - 1.0;
}
float fbm2(vec2 uv, float t) {
  vec3 p = vec3(uv * FBM_SCALE, t);
  float amp = 1.0;
  float freq = 1.0;
  float sum = 0.0;
  float weight = 0.0;
  for (int i = 0; i < FBM_OCTAVES; ++i) {
    sum += amp * vnoise(p * freq);
    weight += amp;
    freq *= FBM_LACUNARITY;
    amp *= FBM_GAIN;
  }
  return sum / weight * 0.5 + 0.5;
}
void main() {
  vec2 fragCoord = gl_FragCoord.xy - uResolution * 0.5;
  float aspectRatio = uViewport.x / uViewport.y;

  float cellPixelSize = 4.0;
  vec2 cellId = floor(fragCoord / cellPixelSize);
  vec2 cellCoord = (cellId + 0.5) * cellPixelSize;

  vec2 uv = cellCoord / uResolution * vec2(aspectRatio, 1.0);

  // glow around the cursor
  vec2 pointerOffset = uv - (uPointer - 0.5) * vec2(aspectRatio, 1.0);
  float glow = uPointerStrength * exp(-dot(pointerOffset, pointerOffset) / (uPointerRadius * uPointerRadius));

  vec2 patternUv = uv - pointerOffset * uPointerWarp * glow;

  // hover effect
  float wakeFalloff = 1.0 / (uWakeRadius * uWakeRadius);
  float side = uPointerVelocity.x * pointerOffset.y - uPointerVelocity.y * pointerOffset.x;
  vec2 swirl = uPointerVelocity + 2.0 * wakeFalloff * side * vec2(-pointerOffset.y, pointerOffset.x);
  patternUv -= uWake * uPointerStrength * exp(-dot(pointerOffset, pointerOffset) * wakeFalloff) * swirl;

  // time-based flow
  float time = uTime * 0.05;
  vec2 bend = vec2(fbm2(patternUv, time), fbm2(patternUv + vec2(5.2, 1.3), time)) - 0.5;
  float noise = fbm2(patternUv + bend * uFlow, time);
  float feed = (noise - 0.5) * uContrast + uCoverage + uPointerCoverage * glow;

  const float speed = 0.25;
  const float thickness = 0.025;
  const float dampenTime = 1.0;
  const float dampenRadius = 15.0;

  float ripple = 0.0;
  for (int i = 0; i < MAX_CLICKS; ++i) {
    vec2 position = uClickPosition[i];
    float age = uTime - uClickTimes[i];
    if (age < 0.0 || age >= uRippleLifetime) {
      continue;
    }
    float radius = distance(uv, (position - 0.5) * vec2(aspectRatio, 1.0));

    float waveRadius = speed * age;

    float ringDistance = (radius - waveRadius) / thickness;
    float ring = exp(-ringDistance * ringDistance);
    float attenuation = exp(-dampenTime * age - dampenRadius * radius);

    ripple += uRippleStrength * ring * attenuation;
  }
  feed += ripple;

  float brightness = uBrightness * (1.0 + uPointerBrightness * glow);
  brightness = mix(brightness, uRippleBrightness, clamp(ripple * 4.0, 0.0, 1.0));

  vec3 shifted = mix(uColorFrom, uColorTo, smoothstep(-0.2, 0.2, bend.x));
  vec3 color = mix(uTint, shifted, uColorShift);

  fragColor = vec4(color * brightness, 1.0) * step(1.0, clamp(feed, 0.0, 1.0) + Bayer8(fragCoord));
}
