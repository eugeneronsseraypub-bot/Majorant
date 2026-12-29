/** Programmes de la puce graphique. Tout ce qui est lourd se passe ici : lumière, eau, ciel, halos, étalonnage. */

export const plainVertex = `#version 300 es
in vec2 spot;
void main() { gl_Position = vec4(spot, 0., 1.); }`

export const spriteVertex = `#version 300 es
in vec2 spot;
in vec2 place;
in vec4 color;
in vec4 mode;
uniform vec2 size;
out vec2 uv;
out vec4 tint;
out vec4 how;
void main() {
  gl_Position = vec4(spot.x / size.x * 2. - 1., 1. - spot.y / size.y * 2., 0., 1.);
  uv = place;
  tint = color;
  how = mode;
}`

/** `how` : part de lumière reçue, fenêtres allumées, lumière ajoutée, reflet dans l'eau. */
export const spriteFragment = `#version 300 es
precision highp float;
uniform sampler2D colors;
uniform sampler2D facts;
uniform vec3 ambient;
uniform vec3 sun;
uniform vec3 dir;
uniform vec3 water;
uniform float night;
uniform float time;
uniform float grain;
in vec2 uv;
in vec4 tint;
in vec4 how;
out vec4 result;
vec3 grade(vec3 c) {
  float luma = dot(c, vec3(.3, .59, .11));
  float pull = luma - .42;
  vec3 v = c + vec3(pull * 16., pull * 3. + 1., 2. - pull * 20.) / 255.;
  v = clamp(vec3(luma) + (v - luma) * 1.1, 0., 1.);
  return mix(v, v * v * (3. - 2. * v), .28);
}
void main() {
  vec2 at = uv;
  float y = gl_FragCoord.y * grain;
  if (how.w > 0.) at.x += (sin(y * .19 + time * 1.9) + .6 * sin(y * .067 - time * 1.1)) * 3.2 / float(textureSize(colors, 0).x);
  vec4 ink = texture(colors, at);
  vec4 fact = texture(facts, at);
  float glows = clamp((1. - fact.a) * 2., 0., 1.);
  vec3 way = fact.rgb / fact.a;
  vec3 c = ink.rgb / max(ink.a, .004) * tint.rgb;
  c = mix(c, vec3(.35, .2, .14), glows * (1. - how.y) * how.x);
  vec3 shone = grade(c * (ambient * (.94 + .1 * way.b) + sun * dot(way, dir)));
  shone = mix(mix(c, shone, how.x), c, glows * how.y);
  float alpha = ink.a * tint.a;
  vec3 light = shone * alpha;
  if (night > .05 && how.x > 0.) light += vec3(1., .68, .32) * (1. - textureLod(facts, at, 3.2).a) * 1.5 * night * how.y * tint.a;
  if (how.w > 0.) {
    light = mix(light, water * alpha, .34);
    float band = .62 * (.86 + .14 * sin(y * .31 - time * 1.3)) * how.w;
    light *= band;
    alpha *= band;
  }
  result = vec4(light, alpha * (1. - how.z));
}`

/** Ombres posées sur le sol. */
export const shadeFragment = `#version 300 es
precision highp float;
uniform sampler2D colors;
uniform float strength;
in vec2 uv;
in vec4 tint;
in vec4 how;
out vec4 result;
void main() {
  vec2 dark = texture(colors, uv).rg;
  float thrown = dark.r * strength;
  float close = dark.g * .5;
  float alpha = (thrown + close * (1. - thrown)) * tint.a;
  result = vec4(mix(vec3(.063, .055, .149), vec3(.055, .035, .07), close / max(thrown + close, .001)) * alpha, alpha);
}`
export const castFragment = `#version 300 es
precision mediump float;
in vec4 tint;
out vec4 result;
void main() { result = tint; }`
/** Flou en un sens : serré pour les ombres, large pour l'occlusion. */
export const blurFragment = `#version 300 es
precision highp float;
uniform sampler2D colors;
uniform vec2 toward;
out vec4 result;
void main() {
  vec2 at = gl_FragCoord.xy / vec2(textureSize(colors, 0));
  vec2 sum = vec2(0.);
  vec2 total = vec2(0.);
  for (int i = -8; i <= 8; i++) {
    float d = float(i);
    vec2 k = exp(-d * d / vec2(3.6, 26.));
    sum += texture(colors, at + toward * d).rg * k;
    total += k;
  }
  result = vec4(sum / total, 0., 1.);
}`

const scene = `
uniform vec2 size;
uniform float dpr;
uniform float time;
uniform float night;
uniform vec3 glow;
uniform vec3 orb;
vec2 pixel() { return vec2(gl_FragCoord.x, size.y * dpr - gl_FragCoord.y) / dpr; }
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }`

/** Ciel et mer, d'un seul passage. */
export const skyFragment = `#version 300 es
precision highp float;
${scene}
uniform vec2 origin;
uniform float unit;
uniform float horizon;
uniform float side;
uniform float aurora;
uniform vec3 top;
uniform vec3 mid;
uniform vec3 low;
uniform vec3 water;
uniform vec3 deep;
uniform sampler2D swell;
uniform sampler2D clouds;
out vec4 result;
vec3 sky(vec2 p) {
  float k = p.y / horizon;
  vec3 c = k < .55 ? mix(top, mid, k / .55) : mix(mid, low, (k - .55) / .45);
  if (night > .35) {
    vec2 cell = floor(p / 24.);
    float on = step(.66, hash(cell + 7.));
    vec2 star = (cell + .2 + .6 * vec2(hash(cell), hash(cell + 3.))) * 24.;
    c += vec3(.95, .92, .85) * on * (night - .35) * (.35 + .65 * abs(sin(time * .6 + hash(cell) * 30.))) * smoothstep(1.4, .3, distance(p, star));
  }
  if (aurora > 0.) for (int i = 0; i < 3; i++) {
    float n = float(i);
    float line = size.y * (.08 + n * .05) + 18. * sin(p.x * .024 + time * .3 + n) + 9. * sin(p.x * .061 - time * .21 + n * 2.);
    float d = (p.y - line) / (size.y * .11);
    float band = exp(-d * d) * (.7 + .3 * sin(p.x * .13 + time * .8 + n));
    c += mix(vec3(.43, .88, .72), vec3(.7, .6, .88), step(.5, n) * step(n, 1.5)) * band * .3 * aurora;
  }
  float d = distance(p, orb.xy);
  float r = d / max(90., size.x * .42);
  c = mix(c, glow, clamp(r < .12 ? mix(.82, .38, r / .12) : .38 * (1. - (r - .12) / .88), 0., 1.));
  float disc = orb.z > .5 ? 11. : 14.;
  c = mix(c, orb.z > .5 ? vec3(.95, .925, .855) : mix(vec3(1., .78, .35), vec3(1., .98, .94), clamp((horizon * .75 - orb.y) / 60., 0., 1.)), smoothstep(disc + .7, disc - .7, d));
  vec2 at = vec2((p.x + time * 2.6) / max(size.x * 1.6, 620.), (k + .1) / 1.12);
  float here = texture(clouds, at).r;
  float beside = texture(clouds, at + vec2(side * 9. / 512., (orb.y < horizon * .5 ? -7. : 4.) / 160.)).r;
  float thick = clamp((here - .47) / .2, 0., 1.);
  float veil = min(1., at.y * 5.) * clamp((1. - at.y) * 7., 0., 1.);
  c = mix(c, mix(mid * .75 + low * .25, glow, clamp(.5 + (here - beside) * 6., 0., 1.)), .92 * thick * thick * (3. - 2. * thick) * veil * (.9 - .45 * night));
  return c;
}
vec3 sea(vec2 p, float far) {
  float k = (p.y - far) / max(1., size.y - far);
  vec3 first = horizon > 0. ? low : water;
  vec3 c = k < .1 ? mix(first, horizon > 0. ? mid : water, k / .1) : k < .34 ? mix(horizon > 0. ? mid : water, water, (k - .1) / .24) : mix(water, deep, (k - .34) / .66);
  vec2 q = vec2((p.x - origin.x) / (.866 * unit), (p.y - origin.y) / (.5 * unit));
  vec2 w = vec2(q.x + q.y, q.y - q.x) * .5;
  w += .22 * vec2(sin(w.y * .9 + time * .55), sin(w.x * .8 - time * .47));
  float calm = min(1., unit / 14.) * (1. - .55 * night);
  float a = texture(swell, (w - time * vec2(.12, .05)) / 11.).r;
  float b = texture(swell, (w + time * vec2(.09, -.07)) / 6.3).r;
  c = mix(c, vec3(1.), (a * .17 + b * .1) * calm);
  c = mix(c, deep, (1. - a) * .1 * calm);
  float down = clamp(k, 0., 1.);
  float column = (p.x - orb.x) / (22. + down * size.x * .34);
  float spark = texture(swell, (w + time * vec2(.16, .1)) / 3.7).r * texture(swell, (w - time * vec2(.11, .17)) / 2.9).r;
  c += glow * smoothstep(.16, .5, spark) * exp(-column * column) * (.95 - .6 * down) * (horizon > 0. ? 1. : .4);
  return c;
}
void main() {
  vec2 p = pixel();
  float far = max(0., horizon);
  vec3 c = p.y < horizon ? sky(p) : sea(p, far);
  if (horizon > 0.) {
    float mist = p.y < horizon + 1.5 ? (p.y - horizon + 26.) / 27.5 : 1. - (p.y - horizon - 1.5) / 58.5;
    c = mix(c, low, clamp(mist, 0., 1.) * .75);
  }
  result = vec4(c, 1.);
}`

/** Rayons dans l'air, coins assombris, grain : posés par-dessus la ville. */
export const veilFragment = `#version 300 es
precision highp float;
${scene}
uniform float side;
uniform float beams;
out vec4 result;
void main() {
  vec2 p = pixel();
  float down = (p.y + 20.) / size.y;
  float ray = 0.;
  for (int i = 0; i < 5; i++) {
    float n = float(i);
    float wide = size.x * (.22 + .12 * mod(n, 3.));
    float x = (mod(n * .23 + time * .004 * (1. + mod(n, 2.)), 1.3) - .15 + side * .4) * size.x - side * .62 * (p.y + 20.);
    float s = clamp((p.x - x) / wide, -.5, .5);
    float soft = cos(s * 3.14159);
    ray += soft * soft * (.13 + .07 * sin(time * .23 + n * 1.9));
  }
  ray *= beams * pow(max(0., 1. - down), 1.3);
  float corner = clamp((length((p / size - .5) * vec2(48., 96.)) - 16.8) / 42.7, 0., 1.) * (.24 + .16 * night);
  float speck = fract(52.98 * fract(dot(gl_FragCoord.xy + floor(time * 12.) * vec2(5.6, 3.1), vec2(.0671, .00584)))) - .5;
  float dark = clamp(corner + max(0., -speck) * .045, 0., 1.);
  result = vec4(glow * ray + vec3(.03, .06, .1) * dark + max(0., speck) * .035, dark);
}`
