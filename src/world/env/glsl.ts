// Shared GLSL snippets for world shaders (noise, wind, corruption response).
// Keep them small: these run on school-laptop iGPUs.

export const NOISE_GLSL = /* glsl */ `
float wHash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float wHash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 wHash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float wNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(wHash12(i), wHash12(i + vec2(1.0, 0.0)), u.x),
             mix(wHash12(i + vec2(0.0, 1.0)), wHash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float wNoise3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float a = wHash13(i), b = wHash13(i + vec3(1,0,0)), c = wHash13(i + vec3(0,1,0)), d = wHash13(i + vec3(1,1,0));
  float e = wHash13(i + vec3(0,0,1)), f1 = wHash13(i + vec3(1,0,1)), g = wHash13(i + vec3(0,1,1)), h = wHash13(i + vec3(1,1,1));
  return mix(mix(mix(a,b,u.x), mix(c,d,u.x), u.y), mix(mix(e,f1,u.x), mix(g,h,u.x), u.y), u.z);
}
float wFbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * wNoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return s;
}
`;

/** Wind sway offset for foliage. `h` = height factor (0 at the root, 1 at the tip). */
export const WIND_GLSL = /* glsl */ `
vec3 wWind(vec3 wp, float h, float stiffness) {
  float t = uTime;
  float gust = 0.55 + 0.45 * sin(t * 0.35 + wp.x * 0.012 + wp.z * 0.009);
  float ph = wp.x * 0.21 + wp.z * 0.17;
  vec3 o;
  o.x = sin(t * 1.7 + ph) * 0.6 + sin(t * 3.1 + ph * 1.7) * 0.25;
  o.z = cos(t * 1.3 + ph * 0.8) * 0.45 + sin(t * 2.7 + ph * 2.3) * 0.2;
  o.y = 0.0;
  return o * (h * h) * uWind * gust * stiffness;
}
`;

/** Foliage colour response to tungsten corruption: desaturate + cold silver tint. */
export const CORRUPT_GLSL = /* glsl */ `
vec3 wCorrupt(vec3 c, float amount) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  vec3 silver = vec3(l) * vec3(0.86, 0.95, 1.08) + vec3(0.012, 0.018, 0.028);
  return mix(c, silver, clamp(amount, 0.0, 1.0));
}
`;
