/*
 * stage.js: the living lion behind Nexus.
 *
 * Plain WebGL2, no libraries, so the same file runs in Chrome and inside an Android WebView.
 *
 * How one frame is made:
 *   1. light pass    one pixel per splat: works out its colour from the lights (cheap, 127k pixels)
 *   2. background    soft haze, drawn small and stretched
 *   3. splat pass    127k soft ellipses, drawn back to front (a worker keeps them sorted)
 *   4. dust          floating specks with camera blur
 *   5. bloom + film  glow around bright parts, vignette, grain
 *
 * Lion: "Panthera spelaea" by Joanna Kobierska, lion base by Ken Barthelmey (CC BY).
 */
(() => {
'use strict';

const W = 512; // width of the data image: splat i sits at (i % 512, i / 512)

/* ---------- shared GLSL ---------- */

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
`;

// Reads one splat out of the packed image. Every "plane" holds 3 bytes per splat.
const DATA = `
uniform sampler2D uData; uniform int uRows; uniform vec3 uLo, uHi; uniform vec2 uLs;
vec3 plane(int k, ivec2 c){ return texelFetch(uData, ivec2(c.x, c.y + k * uRows), 0).rgb; }
vec3 getPos(ivec2 c){ return mix(uLo, uHi, (plane(0, c) * 65280. + plane(1, c) * 255.) / 65535.); }
vec4 getQuat(ivec2 c, int big){           // "smallest three": the largest part is rebuilt from the others
  vec3 r = (plane(2, c) * 2. - 1.) * .70710678; float m = sqrt(max(0., 1. - dot(r, r)));
  return big == 0 ? vec4(m, r) : big == 1 ? vec4(r.z, m, r.xy) : big == 2 ? vec4(r.yz, m, r.x) : vec4(r, m);
}
mat3 toMat(vec4 q){ float w = q.x, x = q.y, y = q.z, z = q.w; return mat3(
  1. - 2. * (y*y + z*z), 2. * (x*y + w*z), 2. * (x*z - w*y),
  2. * (x*y - w*z), 1. - 2. * (x*x + z*z), 2. * (y*z + w*x),
  2. * (x*z + w*y), 2. * (y*z - w*x), 1. - 2. * (x*x + y*y)); }
float rand(int id, uint k){ uint v = uint(id) * 747796405u + k * 2891336453u + 1u; v = ((v >> ((v >> 28u) + 4u)) ^ v) * 277803737u; return float(((v >> 22u) ^ v) >> 8) / 16777215.; }
`;

const NOISE = `
float h3(vec3 p){ p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
`;

/* ---------- 1. light pass ---------- */

const LIGHT_FS = HEAD + DATA + `
uniform vec3 uCam, uKeyD, uKeyC, uFillD, uFillC, uRimD, uRimC, uRim2D, uRim2C, uSky, uGround, uGlow;
uniform vec2 uVis; uniform float uMelt, uPoints, uExpo, uEye, uEyeLit, uFloorY, uFloorS, uSat; uniform vec4 uCut;
out vec4 o;
float sh[9];
float open(vec3 d){                       // how much of this light reaches the splat (soft shadow)
  float v = sh[0] * .282095 + (sh[1] * d.y + sh[2] * d.z + sh[3] * d.x) * .488603
    + (sh[4] * d.x * d.y + sh[5] * d.y * d.z + sh[7] * d.x * d.z) * 1.092548
    + sh[6] * .315392 * (3. * d.z * d.z - 1.) + sh[8] * .546274 * (d.x * d.x - d.y * d.y);
  return smoothstep(.04, .92, v);
}
vec3 film(vec3 x){ return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
void main(){
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec3 p = getPos(c), on = plane(5, c), fl = plane(9, c);
  int flag = int(fl.r * 255. + .5) >> 4, big = flag & 3, eye = flag >> 2;
  mat3 M = toMat(getQuat(c, big));
  vec2 e = on.gb * 2. - 1.; vec3 n = vec3(e, 1. - abs(e.x) - abs(e.y));
  if (n.z < 0.) n.xy = (1. - abs(n.yx)) * vec2(n.x >= 0. ? 1. : -1., n.y >= 0. ? 1. : -1.);
  n = normalize(n);
  vec3 a = plane(6, c), b = plane(7, c), d = plane(8, c);
  sh[0] = a.x * 1.0119 * uVis.x;
  sh[1] = (a.y * 2.0238 - 1.) * uVis.y; sh[2] = (a.z * 2.0238 - 1.) * uVis.y; sh[3] = (b.x * 2.0238 - 1.) * uVis.y;
  sh[4] = (b.y * 2.0238 - 1.) * uVis.y; sh[5] = (b.z * 2.0238 - 1.) * uVis.y; sh[6] = (d.x * 2.0238 - 1.) * uVis.y;
  sh[7] = (d.y * 2.0238 - 1.) * uVis.y; sh[8] = (d.z * 2.0238 - 1.) * uVis.y;
  vec3 alb = pow(plane(4, c), vec3(2.2)); float ao = fl.g;
  float lum = dot(alb, vec3(.3, .59, .11));
  vec3 v = normalize(uCam - p), t = M[0];                  // t = the direction this hair grows

  float kv = open(uKeyD), kd = clamp((dot(n, uKeyD) + .32) / 1.32, 0., 1.);
  float hairD = mix(.72, 1., sqrt(max(0., 1. - pow(dot(t, uKeyD), 2.))));
  vec3 col = alb * uKeyC * kd * sqrt(kd) * kv * hairD;
  vec3 h = normalize(uKeyD + v); float th = dot(t, h);     // hair shine runs along the strand
  col += uKeyC * (.045 + alb * .32) * pow(max(0., 1. - th * th), 28.) * kv * kd;

  float fv = open(uFillD), fd = clamp((dot(n, uFillD) + .55) / 1.55, 0., 1.);
  col += alb * uFillC * fd * mix(.35, 1., fv);

  float edge = 1. - max(0., dot(n, v));
  float r1 = open(uRimD) * smoothstep(-.25, .75, dot(n, uRimD)), r2 = open(uRim2D) * smoothstep(-.25, .75, dot(n, uRim2D));
  col += (alb * 1.3 + .03) * (uRimC * r1 + uRim2C * r2) * (.22 + 1.9 * edge * edge * edge);

  col += alb * mix(uGround, uSky, n.y * .5 + .5) * ao * ao;

  if (eye > 0) {                                           // wet eyes: lit softly, plus their own glow
    float iris = smoothstep(.012, .22, lum);
    col = alb * (uKeyC * (.25 + .5 * kd) * .7 + uFillC * .5 + uSky) * uEyeLit * vec3(1.25, 1.02, .62);
    col += uGlow * uEye * (iris * 1.15 + .02);
  }
  float dark = smoothstep(uFloorY, uFloorY + uFloorS, p.y);  // the chest falls away into the dark
  float cut = clamp(-(dot(p, uCut.xyz) + uCut.w) / .36, 0., 1.);
  col *= mix(mix(dark, 1., eye > 0 ? 1. : 0.) * smoothstep(0., 1., cut), 1., uMelt);
  col *= uExpo; float g = dot(col, vec3(.3, .59, .11)); col = max(vec3(0.), mix(vec3(g), col, uSat));
  float face = mix(1., smoothstep(-.05, .22, dot(n, v)), uPoints);
  o = vec4(pow(film(col), vec3(1. / 2.2)), face * on.r * smoothstep(0., mix(.45, 1., uMelt), cut) * smoothstep(mix(-.02, .0, uMelt), mix(.5, 1., uMelt), dark + (eye > 0 ? 1. : 0.)));
}`;

/* ---------- 3. splat pass ---------- */

const SPLAT_VS = HEAD + DATA + NOISE + `
layout(location=0) in uint aId;
uniform sampler2D uLit, uShape; uniform float uMorph, uPoints; uniform mat4 uView; uniform vec2 uVp, uFoc, uOff;
uniform vec3 uHead, uPivot; uniform vec2 uGaze; uniform float uT, uBlink, uBreath, uGrow, uSpark, uDis, uLevel, uPart;
uniform vec4 uEar; uniform vec4 uRing; uniform mat3 uCamR; uniform vec3 uSparkA, uSparkB;
uniform vec4 uEyeX[2], uEyeU[2], uEyeL[2];
out vec2 vQ; out vec4 vC; out float vAdd;
mat3 rot(vec3 a){ float g = length(a); if (g < 1e-5) return mat3(1.); vec3 u = a / g; float s = sin(g), c = cos(g), k = 1. - c;
  return mat3(c + u.x*u.x*k, u.y*u.x*k + u.z*s, u.z*u.x*k - u.y*s, u.x*u.y*k - u.z*s, c + u.y*u.y*k, u.z*u.y*k + u.x*s, u.x*u.z*k + u.y*s, u.y*u.z*k - u.x*s, c + u.z*u.z*k); }
float cub(vec4 k, float u){ return ((k.x * u + k.y) * u + k.z) * u + k.w; }
void main(){
  int id = int(aId); ivec2 c = ivec2(id & 511, id >> 9);
  vec4 lit = texelFetch(uLit, c, 0); float al = lit.a;
  gl_Position = vec4(0., 0., 2., 1.); vQ = vec2(0.); vC = vec4(0.); vAdd = 0.;
  float rnd = rand(id, 1u);
  if (al < .004) return;
  vec3 p = getPos(c), p0 = p; vec3 s = exp(mix(vec3(uLs.x), vec3(uLs.y), plane(3, c)));
  int flag = int(plane(9, c).r * 255. + .5) >> 4, big = flag & 3, eye = flag >> 2;
  mat3 M = toMat(getQuat(c, big));

  // eyelids: the upper lid is stretched down over the eye along a measured curve
  float stretch = 0.;
  if (p.z > .08 && p.y > -.02 && p.y < .29) {
    int e = p.x < 0. ? 0 : 1; float xc = uEyeX[e].x, hw = uEyeX[e].y, u = p.x - xc;
    if (abs(u) < hw * 1.5) {
      float uu = clamp(u, -hw, hw), yu = cub(uEyeU[e], uu), yl = cub(uEyeL[e], uu), gap = max(0., yu - yl);
      float side = 1. - smoothstep(.95, 1.5, abs(u) / hw);
      if (eye > 0) {
        float line = yu - uBlink * gap; al *= 1. - smoothstep(line - .005, line + .003, p.y);
        vec3 q = p - vec3(uEyeX[e].zw, uEyeU[e].w * 0. + (e == 0 ? .275 : .235)); p += rot(vec3(-uGaze.y, uGaze.x, 0.)) * q - q;
      } else {
        float up = (p.y - yu) / .085, dn = (yl - p.y) / .05;
        if (up > -.12) { float f = 1. - smoothstep(0., 1., max(up, 0.)); p.y -= uBlink * gap * f * side; p.z += uBlink * .010 * f * side; stretch = uBlink * f * side * .75; }
        else if (dn > -.1) { float f = 1. - smoothstep(0., 1., max(dn, 0.)); p.y += uBlink * gap * .06 * f * side; }
      }
    }
  }
  // ears flick on their own
  float wl = smoothstep(.30, .46, p.y) * smoothstep(-.20, -.30, p.x), wr = smoothstep(.28, .44, p.y) * smoothstep(.20, .30, p.x);
  if (wl > 0.) { mat3 r = rot(vec3(uEar.y * .5, uEar.x * .6, uEar.x) * wl); vec3 q = vec3(-.30, .33, -.02); p = r * (p - q) + q; M = r * M; }
  if (wr > 0.) { mat3 r = rot(vec3(uEar.w * .5, -uEar.z * .6, -uEar.z) * wr); vec3 q = vec3(.30, .32, -.02); p = r * (p - q) + q; M = r * M; }
  // head turns on the neck; the shoulders stay
  float wh = smoothstep(-.95, -.12, p.z * .8 + p.y * .35 + .1);
  mat3 H = rot(uHead * wh); p = H * (p - uPivot) + uPivot; M = H * M;
  p.y += uBreath * .006 * (1. - wh * .55); p += vec3(p0.x, 0., p0.z) * uBreath * .010 * (1. - wh);

  // dissolve: each hair lets go, drifts, and flows to the ring around your finger
  float add = 0., tiny = 0., tone = rand(id, 8u);
  if (uDis > 0.001) {
    float ord = mix(clamp(.5 - p0.y * .75, 0., 1.), rnd, .30);
    float k = clamp(uDis * 1.9 - ord * .9, 0., 1.), e = k * k * (3. - 2. * k), arc = sin(3.14159 * e);
    float r2 = rand(id, 2u), r3 = rand(id, 3u), r4 = rand(id, 4u), th = 6.28318 * r2 + uT * (.35 + .5 * r3);
    float wave = uLevel * (sin(th * 5. + uT * 7.) * .5 + sin(th * 9. - uT * 11.) * .3 + sin(th * 3. + uT * 4.) * .4);
    float rr = uRing.w * (1. + (r3 + r4 - 1.) * .17 + (r4 > .93 ? (r3 - .3) * .45 : 0.) + wave * .30);
    vec3 g = uRing.xyz + uCamR * vec3(cos(th) * rr, sin(th) * rr, (rnd - .5) * .08);
    if (uMorph > 0.) { vec3 q = texelFetch(uShape, c, 0).xyz; q.xy += vec2(sin(uT * 1.3 + rnd * 40.), cos(uT * 1.1 + r2 * 40.)) * .003; g = mix(g, uRing.xyz + uCamR * (q * uRing.w * 2.), uMorph); }
    vec3 cu = vec3(vn(p0 * 3. + uT * .3) - .5, vn(p0.yzx * 3. + 7. + uT * .25) - .5, vn(p0.zxy * 3. + 13. - uT * .2) - .5);
    float hue = uMorph > .5 ? clamp((dot(g - uRing.xyz, uCamR[0]) / uRing.w) * .62 + .5, 0., 1.) : .5 + .5 * sin(th - uT * .9); // warm on one side, cool on the other
    tone = mix(tone, clamp(hue + (tone - .5) * .35, 0., 1.), e);
    p = mix(p, g, e) + cu * arc * .9 + uCamR * vec3(sin(th) * .22, .10, .05) * arc;
    tiny = smoothstep(0., .10, k); add = smoothstep(.05, .16, k); al *= mix(1., .45, smoothstep(0., .05, k));
    if (rnd > uPart) al *= 1. - smoothstep(.1, .75, k);
  }
  vec3 pv = (uView * vec4(p, 1.)).xyz; float z = -pv.z; if (z < .2) return;
  vec3 col = lit.rgb;
  mat3 A = mat3(uView) * mat3(M[0] * s.x, M[1] * s.y, M[2] * s.z);
  if (stretch > 0.) A += mat3(uView)[1].y * mat3(vec3(0., A[0].y, 0.), vec3(0., A[1].y, 0.), vec3(0., A[2].y, 0.)) * stretch;
  vec2 f = uFoc / z; vec2 q0 = pv.xy / z;
  vec2 a0 = f * (A[0].xy + q0 * A[0].z), a1 = f * (A[1].xy + q0 * A[1].z), a2 = f * (A[2].xy + q0 * A[2].z);
  float xx = a0.x*a0.x + a1.x*a1.x + a2.x*a2.x, yy = a0.y*a0.y + a1.y*a1.y + a2.y*a2.y, xy = a0.x*a0.y + a1.x*a1.y + a2.x*a2.y;
  float pt = uPoints * (1. - tiny);
  if (pt > 0.) {                                           // points mode: the same lion, drawn as specks of light
    float h2 = rand(id, 5u), px = uSpark * (.62 + .75 * h2 * h2), i = px * px;
    xx = mix(xx, i, pt); yy = mix(yy, i, pt); xy *= 1. - pt;
    col = mix(col, min(col * (1.25 + 1.6 * pow(h2, 6.)) + uSparkB * .012, vec3(1.)), pt); al = mix(al, step(.02, al) * smoothstep(.02, .16, al) * .92, pt);
  }
  if (tiny > 0.) {                                         // loose sparks: many faint ones, a few bright ones
    float h5 = rand(id, 6u), tw = .55 + .9 * rand(id, 7u), px = uSpark * tw, i = px * px;
    xx = mix(xx, i, tiny); yy = mix(yy, i, tiny); xy *= 1. - tiny;
    vec3 sc = mix(uSparkA, uSparkB, smoothstep(.28, .72, tone));
    float glint = pow(h5, 9.) * (.55 + .45 * sin(uT * (2. + 5. * rnd) + rnd * 60.));
    col = mix(col, mix(sc, vec3(1.), glint * .45), add * .92); al = mix(al * (1. - .5 * tiny), (.030 + .80 * glint) * (1. + uLevel * .7), add);
  }
  float d0 = max(1e-6, xx * yy - xy * xy); xx += .28; yy += .28; float d1 = xx * yy - xy * xy;
  al *= mix(1., sqrt(clamp(d0 / d1, 0., 1.)), tiny > 0. ? .6 : .55);
  float m = .5 * (xx + yy), dd = sqrt(max(1e-6, .25 * (xx - yy) * (xx - yy) + xy * xy)); float l1 = m + dd, l2 = max(m - dd, .05);
  vec2 v1 = abs(xy) > 1e-5 ? normalize(vec2(l1 - yy, xy)) : (xx > yy ? vec2(1., 0.) : vec2(0., 1.));
  vec2 k = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2. - 1.;
  float R = min(2.75, sqrt(2. * log(max(1.01, al * 255. * 1.4)))); vQ = k * R;
  vec2 off = (v1 * k.x * min(sqrt(l1), 260.) + vec2(-v1.y, v1.x) * k.y * min(sqrt(l2), 260.)) * R * uGrow;
  vec2 ndc = (pv.xy / z * uFoc + uOff + off) / uVp * 2.;
  gl_Position = vec4(ndc, 0., 1.); vC = vec4(col, al); vAdd = add;
}`;
const SPLAT_FS = `#version 300 es
precision mediump float; in vec2 vQ; in vec4 vC; in float vAdd; out vec4 o;
void main(){ float a = exp(-.5 * dot(vQ, vQ)) * vC.a; if (a < .003) discard; o = vec4(vC.rgb * a, a * (1. - vAdd * .85)); }`;

/* ---------- 2. background, 4. dust, 5. film ---------- */

const QUAD_VS = `#version 300 es
out vec2 v; void main(){ v = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(v * 2. - 1., 0., 1.); }`;

const BACK_FS = HEAD + NOISE + `
in vec2 v; out vec4 o; uniform vec3 uBgA, uBgB, uHaze, uHaze2; uniform vec4 uBeam; uniform vec3 uDisc; uniform float uT, uAsp, uFog; uniform vec2 uPar;
void main(){
  vec2 q = vec2((v.x - .5) * uAsp, v.y - .5) + uPar;
  float up = smoothstep(-.55, .6, q.y); vec3 c = mix(uBgB, uBgA, up);
  vec2 L = uBeam.xy, d = q - L; float r = length(d);
  float f = vn(vec3(q * 2.6 + vec2(uT * .03, -uT * .02), uT * .05)) * .6 + vn(vec3(q * 5.8 - vec2(uT * .05, 0.), uT * .07 + 4.)) * .4;
  c += uHaze * exp(-r * r * uBeam.z) * mix(1., .35 + 1.3 * f, uFog);
  float g = uBeam.w; if (g > 0.) { c = 1. - (1. - c) * (1. - uDisc * clamp((exp(-r * 7.) * .55 + exp(-r * r * 110.) * .45) * g, 0., 1.)); c = mix(c, mix(uDisc, vec3(1.), .72), smoothstep(.034, .022, r) * g); }  // the sun or moon itself
  vec2 d2 = q - vec2(-L.x * 1.1, -.28); c += uHaze2 * exp(-dot(d2, d2) * 4.5) * mix(1., .3 + 1.4 * f, uFog);
  
  o = vec4(max(c, 0.), 1.);
}`;

const DUST_VS = HEAD + `
uniform mat4 uView; uniform vec2 uVp, uFoc, uOff; uniform float uT, uPx, uAmt; uniform vec3 uDustA, uDustB; uniform vec2 uTouch; uniform float uPush;
out vec2 vQ; out vec4 vC; out float vSoft;
float h(float n){ return fract(sin(n * 78.233 + 1.7) * 43758.5453); }
void main(){
  float i = float(gl_InstanceID); vec3 r = vec3(h(i), h(i + 31.7), h(i + 77.1));
  vec3 box = vec3(2.6, 3.2, 3.4), dr = vec3(.020 + .03 * h(i + 5.), -.018 - .028 * h(i + 9.), .012 * (h(i + 3.) - .5));
  vec3 p = fract(r + dr * uT * .55 + vec3(sin(uT * .23 + i) * .012, cos(uT * .19 + i * 1.3) * .012, 0.)) * box - box * vec3(.5, .52, .48);
  vec3 pv = (uView * vec4(p, 1.)).xyz; float z = -pv.z;
  vec2 k = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2. - 1.; vQ = k;
  float big = pow(h(i + 13.), 5.), size = (.0014 + .0052 * big) * uFoc.x / z;
  float blur = abs(z - uPx) * .0062 * uFoc.x / z; float R = size + blur;
  float fade = smoothstep(.6, 1.6, z) * smoothstep(0., .08, min(min(fract(r.x + dr.x * uT * .55), 1. - fract(r.x + dr.x * uT * .55)), min(fract(r.y + dr.y * uT * .55), 1. - fract(r.y + dr.y * uT * .55))));
  float tw = .45 + .55 * pow(abs(sin(uT * (.4 + h(i + 21.)) + i)), 3.);
  float a = clamp(size * size / (R * R) * 1.6, .025, 1.) * fade * tw * step(h(i + 55.), uAmt);
  vec2 s = pv.xy / z * uFoc + uOff, d = s - uTouch; float g = exp(-dot(d, d) / (uVp.x * uVp.x * .03)) * uPush; s += normalize(d + .001) * g * uVp.x * .09;
  gl_Position = vec4((s + k * max(R, .8)) / uVp * 2., 0., 1.);
  vC = vec4(mix(uDustA, uDustB, smoothstep(-.5, .5, p.x + (h(i + 8.) - .5) * .5)), a); vSoft = clamp(blur / max(R, .001), 0., 1.);
}`;
const DUST_FS = `#version 300 es
precision mediump float; in vec2 vQ; in vec4 vC; in float vSoft; out vec4 o;
void main(){ float r = length(vQ); if (r > 1.) discard; float disc = smoothstep(1., .78, r) * (.75 + .35 * r), dot_ = exp(-r * r * 3.5);
  float a = mix(dot_, disc, vSoft) * vC.a; o = vec4(vC.rgb * a, 0.); }`;

const MIST_VS = HEAD + `
uniform mat4 uView; uniform vec2 uVp, uFoc, uOff; uniform vec3 uHead, uPivot; uniform float uPhase, uT, uMist;
out vec2 vQ; out float vA, vS;
float h(float n){ return fract(sin(n * 91.7 + 3.1) * 43758.5453); }
void main(){                                 // one breath = 18 soft puffs leaving the two nostrils
  float i = float(gl_InstanceID), side = mod(i, 2.) < .5 ? -1. : 1., a = (uPhase - floor(i / 2.) * .10) / 2.7;
  gl_Position = vec4(0., 0., 2., 1.); vQ = vec2(0.); vA = 0.; vS = i; if (a <= 0. || a >= 1.) return;
  float e = 1. - pow(1. - a, 2.4); vec3 d = normalize(vec3(side * (.30 + .25 * h(i)), -.50 - .2 * h(i + 3.), .55));
  vec3 p = vec3(side * .052, -.235, .64) + d * e * (.30 + .16 * h(i + 7.)) + vec3(sin(uT * .7 + i) * .02 * a, a * a * .17, 0.);
  vec3 c = p - uPivot; c += cross(uHead, c); p = c + uPivot;
  vec3 pv = (uView * vec4(p, 1.)).xyz; float z = -pv.z, R = mix(.030, .24 + .10 * h(i + 9.), pow(a, .6)) * uFoc.x / z;
  vec2 k = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1)) * 2. - 1.; vQ = k;
  gl_Position = vec4((pv.xy / z * uFoc + uOff + k * R) / uVp * 2., 0., 1.); vA = smoothstep(.02, .24, a) * pow(1. - a, 1.5) * uMist;
}`;
const MIST_FS = HEAD + NOISE + `in vec2 vQ; in float vA, vS; out vec4 o; uniform vec3 uMistC; uniform float uT;
void main(){ float r = length(vQ); if (r > 1.) discard; float n = vn(vec3(vQ * 1.9 + vS * 3.7, uT * .5 + vS)) * .65 + vn(vec3(vQ * 4.3 - vS, uT * .7)) * .35;
  float m = smoothstep(1., .0, r) * smoothstep(.22, .80, n * .8 + (1. - r) * .35); o = vec4(uMistC * m * vA, 0.); }`;

const DOWN_FS = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uTex; uniform vec2 uStep; uniform float uCutoff;
void main(){ vec3 c = texture(uTex, v).rgb * 4.; c += texture(uTex, v + uStep * vec2(1,1)).rgb + texture(uTex, v + uStep * vec2(-1,1)).rgb + texture(uTex, v + uStep * vec2(1,-1)).rgb + texture(uTex, v + uStep * vec2(-1,-1)).rgb; c /= 8.;
  if (uCutoff > 0.) { float m = max(c.r, max(c.g, c.b)); c *= smoothstep(uCutoff, uCutoff + .35, m); } o = vec4(c, 1.); }`;
const UP_FS = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uTex; uniform vec2 uStep;
void main(){ vec3 c = vec3(0.); vec2 s = uStep; c += texture(uTex, v + vec2(-2,0)*s).rgb + texture(uTex, v + vec2(2,0)*s).rgb + texture(uTex, v + vec2(0,2)*s).rgb + texture(uTex, v + vec2(0,-2)*s).rgb;
  c += 2. * (texture(uTex, v + vec2(-1,1)*s).rgb + texture(uTex, v + vec2(1,1)*s).rgb + texture(uTex, v + vec2(1,-1)*s).rgb + texture(uTex, v + vec2(-1,-1)*s).rgb); o = vec4(c / 12., 1.); }`;
const FILM_FS = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uTex, uGlowTex; uniform float uT, uBloom, uFade, uVig, uGrain; uniform vec2 uVp;
float h(vec2 p){ uvec3 q = uvec3(p, uT * 60.) * uvec3(1597334673u, 3812015801u, 2798796415u); uint n = (q.x ^ q.y ^ q.z) * 1597334673u; n ^= n >> 15; n *= 2246822519u; return float(n >> 8) / 16777215.; }
void main(){ vec2 q = v - .5; vec2 ca = q * dot(q, q) * .006;
  vec3 c = vec3(texture(uTex, v + ca).r, texture(uTex, v).g, texture(uTex, v - ca).b);
  vec3 b = texture(uGlowTex, v).rgb; c = 1. - (1. - c) * (1. - clamp(b * uBloom, 0., 1.));
  c *= 1. - uVig * smoothstep(.25, .95, length(q * vec2(.9, 1.05)) * 1.25);
  float gr = h(gl_FragCoord.xy) + h(gl_FragCoord.yx + 71.) - 1.; c += gr * uGrain * (.35 + .65 * sqrt(max(c.g, 0.))); o = vec4(c * uFade, 1.); }`;

/* ---------- worker: keeps the splats in back-to-front order ---------- */

const SORTER = `let P,n;onmessage=e=>{const d=e.data;if(d.P){P=d.P;n=P.length/3;return}
const [a,b,c]=d.v,N=65535,k=new Uint16Array(n),cnt=new Uint32Array(N+2),out=new Uint32Array(n);let lo=1e9,hi=-1e9;const z=new Float32Array(n);
for(let i=0,j=0;i<n;i++,j+=3){const t=P[j]*a+P[j+1]*b+P[j+2]*c;z[i]=t;if(t<lo)lo=t;if(t>hi)hi=t}
const s=N/(hi-lo||1);for(let i=0;i<n;i++){const q=(z[i]-lo)*s|0;k[i]=q;cnt[q+1]++}
for(let i=0;i<=N;i++)cnt[i+1]+=cnt[i];for(let i=0;i<n;i++)out[cnt[k[i]]++]=i;postMessage(out,[out.buffer])}`;

/* ---------- little maths ---------- */

const V = {
  norm: a => { const l = Math.hypot(...a) || 1; return a.map(x => x / l); },
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
};
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const mix = (a, b, k) => Array.isArray(a) ? a.map((x, i) => x + (b[i] - x) * k) : a + (b - a) * k;

/* ---------- light rigs: change these to change the mood ---------- */

const BASE = {
  keyD: [.74, .50, .46], keyC: [1.9, 1.10, .53], fillD: [-.8, .15, .55], fillC: [.07, .135, .28],
  rimD: [-.72, .45, -.5], rimC: [.25, .54, 1.08], rim2D: [.85, .3, -.45], rim2C: [1.05, .48, .16],
  sky: [.026, .043, .074], ground: [.016, .011, .009], glow: [1.5, .46, .045], eye: .16, eyeLit: 1, expo: 1.0, sat: 1.06,
  floorY: -1.04, floorS: .52, bgA: [.012, .040, .075], bgB: [.002, .004, .009], haze: [.03, .085, .15], haze2: [.09, .035, .012],
  beam: [-.18, .34, 3.2, 0], fog: .8, dustA: [.62, .80, 1.0], dustB: [1.0, .72, .42], dust: .9, bloom: .35, vig: .5, grain: .036,
  sparkA: [1.0, .50, .15], sparkB: [.28, .58, 1.0], lids: 0, mist: .16, flicker: 0, melt: 0, disc: [1, 1, 1], cutoff: .52, ink: 1,
};
const RIGS = { night: BASE };
const rig = (name, over) => { RIGS[name] = { ...BASE, ...over }; };

/* sunlight through the day. Each key is an hour; times between two keys are blended. */
const DAY = {
  5.4: { keyD: [.95, .02, -.45], keyC: [.75, .36, .28], fillD: [-.3, .6, .6], fillC: [.13, .19, .33], rimD: [.8, .35, -.6], rimC: [1.1, .55, .42], rim2D: [-.7, .5, -.5], rim2C: [.10, .16, .30], sky: [.05, .07, .12], ground: [.03, .02, .02], bgA: [.075, .105, .20], mist: .10, bgB: [.36, .22, .22], haze: [.42, .20, .10], haze2: [.02, .02, .03], beam: [.42, -.12, 3.0, 0], ink: 1, bloom: .28, cutoff: .62, melt: .55, vig: .32 },
  6.8: { mist: 0, keyD: [.93, .16, -.12], keyC: [2.7, 1.42, .66], fillD: [-.3, .5, .7], fillC: [.34, .33, .36], rimD: [.8, .4, -.6], rimC: [2.6, 1.35, .6], rim2D: [-.7, .6, -.4], rim2C: [.20, .24, .34], sky: [.12, .14, .20], ground: [.10, .07, .05], bgA: [.56, .62, .71], bgB: [.97, .80, .62], haze: [.05, .05, .03], haze2: [0, 0, 0], beam: [.44, .02, 2.2, 0], ink: 0, bloom: .16, cutoff: .90, melt: 1, vig: .12 },
  9: { mist: 0, keyD: [.66, .56, .46], keyC: [3.1, 2.25, 1.42], fillD: [-.5, .3, .7], fillC: [.40, .39, .37], rimD: [.6, .6, -.6], rimC: [1.3, 1.05, .75], rim2D: [-.7, .6, -.4], rim2C: [.25, .30, .38], sky: [.18, .22, .28], ground: [.13, .11, .08], bgA: [.72, .80, .86], bgB: [.95, .90, .81], haze: [.10, .08, .03], haze2: [0, 0, 0], beam: [.40, .30, 2.0, 0], ink: 0, bloom: .12, cutoff: .93, melt: 1, vig: .10 },
  13: { mist: 0, keyD: [.16, .90, .50], keyC: [3.0, 2.55, 1.95], fillD: [0, -.1, 1], fillC: [.50, .46, .40], rimD: [.3, .8, -.6], rimC: [.9, .85, .75], rim2D: [-.5, .7, -.5], rim2C: [.5, .5, .48], sky: [.22, .26, .32], ground: [.19, .16, .12], bgA: [.66, .77, .86], bgB: [.93, .92, .86], haze: [.10, .09, .05], haze2: [0, 0, 0], beam: [.05, .5, 2.4, 0], ink: 0, bloom: .12, cutoff: .93, melt: 1, vig: .10 },
  17: { mist: 0, keyD: [-.80, .34, .42], keyC: [2.9, 1.65, .78], fillD: [.7, .3, .5], fillC: [.32, .30, .32], rimD: [-.7, .45, -.6], rimC: [2.3, 1.2, .5], rim2D: [.8, .4, -.4], rim2C: [.35, .30, .30], sky: [.14, .14, .17], ground: [.14, .09, .06], bgA: [.86, .75, .62], bgB: [.99, .84, .63], haze: [.12, .05, .0], haze2: [0, 0, 0], beam: [-.40, .12, 2.0, 0], ink: 0, bloom: .16, cutoff: .92, melt: 1, vig: .12 },
  18.4: { mist: 0, keyD: [-.92, .10, .05], keyC: [2.0, .82, .42], fillD: [.6, .5, .5], fillC: [.13, .13, .22], rimD: [-.8, .3, -.6], rimC: [2.3, .85, .38], rim2D: [.8, .5, -.4], rim2C: [.14, .17, .32], sky: [.06, .06, .11], ground: [.05, .03, .03], bgA: [.17, .15, .27], bgB: [.62, .30, .24], haze: [.34, .12, .04], haze2: [0, 0, 0], beam: [-.42, -.05, 2.6, 0], ink: 1, bloom: .28, cutoff: .66, melt: .5, vig: .28 },
  20: { mist: .13, keyD: [-.50, .74, .42], keyC: [.52, .72, 1.05], fillD: [.8, 0, .5], fillC: [.05, .07, .12], rimD: [-.8, .5, -.5], rimC: [.35, .62, 1.1], rim2D: [.85, .3, -.45], rim2C: [.16, .24, .42], sky: [.022, .034, .06], ground: [.012, .012, .016], bgA: [.030, .052, .100], bgB: [.006, .010, .022], haze: [.03, .06, .12], haze2: [.01, .02, .04], beam: [-.25, .38, 3.2, 0], ink: 1, bloom: .35, cutoff: .52, melt: 0, vig: .45 },
};
function sunRig(hour) {
  const keys = Object.keys(DAY).map(Number).sort((a, b) => a - b), h = ((hour % 24) + 24) % 24;
  let a = keys[keys.length - 1], b = keys[0], span = b + 24 - a, k = ((h - a + 24) % 24) / span;
  if (h >= a || h < b) k = h >= a || h < 4 ? 0 : (h - 4) / (b - 4); // the whole night looks the same until 4:00
  else { let i = 0; while (keys[i + 1] <= h) i++; a = keys[i]; b = keys[i + 1]; k = (h - a) / (b - a); }
  const out = { ...BASE, eye: .05, expo: 1, sat: 1.16, dustA: [1, .9, .72], dustB: [1, .84, .6], floorY: -1.10, floorS: .5 }; for (const q in DAY[a]) out[q] = mix(DAY[a][q], DAY[b][q], k);
  const s = clamp((h < 4 ? 20 : h - 5.4) / 14.6, 0, 1) * Math.PI, low = 1 - Math.sin(s), moon = h > 19.2 || h < 5; // the disc travels right to left behind the lion
  out.beam = moon ? [-.15, .34, 3.2, .8] : [.196 * Math.cos(s), .165 + .20 * Math.sin(s), 2.4, clamp(1.15 - Math.max(0, h - 18.2) * 1.0, 0, 1)]; out.disc = moon ? [.62, .72, .92] : mix([1, .97, .88], [1, .70, .38], low * low); return out;
}

/* ---------- the stage ---------- */

async function create(canvas, { image, meta, onReady } = {}) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  if (!gl) throw new Error('WebGL2 is not available');

  const compile = (vs, fs) => {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(o)); gl.attachShader(p, o); }
    gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const a = gl.getActiveUniform(p, i), name = a.name.replace('[0]', ''); u[name] = { at: gl.getUniformLocation(p, a.name), t: a.type }; }
    return { p, u };
  };
  const set = (prog, vals) => { // sends every value whose name the program knows
    let unit = 0; gl.useProgram(prog.p);
    for (const k in vals) { const u = prog.u[k]; if (!u) continue; const v = vals[k];
      switch (u.t) {
        case gl.SAMPLER_2D: gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v); gl.uniform1i(u.at, unit++); break;
        case gl.INT: gl.uniform1i(u.at, v); break; case gl.FLOAT: gl.uniform1f(u.at, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(u.at, v); break; case gl.FLOAT_VEC3: gl.uniform3fv(u.at, v); break; case gl.FLOAT_VEC4: gl.uniform4fv(u.at, v); break;
        case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.at, false, v); break; case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.at, false, v); break;
      } }
  };
  const P = { light: compile(QUAD_VS, LIGHT_FS), splat: compile(SPLAT_VS, SPLAT_FS), back: compile(QUAD_VS, BACK_FS), dust: compile(DUST_VS, DUST_FS), mist: compile(MIST_VS, MIST_FS), down: compile(QUAD_VS, DOWN_FS), up: compile(QUAD_VS, UP_FS), film: compile(QUAD_VS, FILM_FS) };

  /* lion data -> texture, and positions -> sorter */
  const { count: n, rows } = meta;
  const data = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, data);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST);
  const pos = new Float32Array(n * 3);
  { // read the first two planes back from the GPU, so the bytes are exactly what the shader sees
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, data, 0);
    const px = new Uint8Array(W * rows * 2 * 4); gl.readPixels(0, 0, W, rows * 2, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.deleteFramebuffer(fb);
    const b = W * rows * 4; for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) pos[i * 3 + a] = meta.lo[a] + (meta.hi[a] - meta.lo[a]) * (px[i * 4 + a] * 256 + px[b + i * 4 + a]) / 65535;
  }
  const worker = new Worker(URL.createObjectURL(new Blob([SORTER], { type: 'text/javascript' })));
  worker.postMessage({ P: pos });
  const vao = gl.createVertexArray(), ids = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, ids);
  gl.bufferData(gl.ARRAY_BUFFER, Uint32Array.from({ length: n }, (_, i) => i), gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribIPointer(0, 1, gl.UNSIGNED_INT, 0, 0); gl.vertexAttribDivisor(0, 1); gl.bindVertexArray(null);
  const empty = gl.createVertexArray();

  /* a shape for the particles to form, for example "82%" */
  const shape = gl.createTexture(), order = Uint32Array.from({ length: n }, (_, i) => i).sort((a, b) => pos[a * 3] - pos[b * 3]);
  const putShape = arr => { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, shape); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, W, rows, 0, gl.RGBA, gl.FLOAT, arr); for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); };
  putShape(new Float32Array(W * rows * 4));
  function drawShape(paint, w = 640, h = 400) { // paint(ctx, w, h) draws white on black; the drawing becomes 127k target points
    const cv = Object.assign(document.createElement('canvas'), { width: w, height: h }), x = cv.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.strokeStyle = '#fff'; paint(x, w, h);
    const a = x.getImageData(0, 0, w, h).data, on = []; for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) if (a[(j * w + i) * 4 + 3] > 120) on.push(i, j); // column by column, left to right
    const arr = new Float32Array(W * rows * 4), m = on.length / 2; if (!m) return;
    for (let k = 0; k < n; k++) { const q = Math.min(m - 1, Math.floor((k + Math.random() * 900) / (n + 900) * m)) * 2, i = order[k] * 4; arr[i] = (on[q] + Math.random()) / w - .5; arr[i + 1] = (h / 2 - on[q + 1] - Math.random()) / w; arr[i + 2] = (Math.random() - .5) * .05; }
    putShape(arr);
  }
  let sorting = false, sortedFor = null, sorted = 0, waiters = [];
  worker.onmessage = e => { gl.bindBuffer(gl.ARRAY_BUFFER, ids); gl.bufferSubData(gl.ARRAY_BUFFER, 0, e.data); sorting = false; sorted++; waiters.splice(0).forEach(f => f()); };
  const sort = dir => { if (sorting || (sortedFor && V.dot(dir, sortedFor) > .99995)) return; sorting = true; sortedFor = dir; worker.postMessage({ v: dir }); };

  /* render targets */
  const target = (w, h, filter = gl.LINEAR) => { const tex = gl.createTexture(), fb = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); return { tex, fb, w, h }; };
  const free = t => { if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); } };
  const lit = target(W, rows, gl.NEAREST); let scene, back, chain = [], vw = 0, vh = 0, scale = 1;
  const resize = () => {
    const r = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, S.maxDpr) * scale;
    const w = Math.max(2, Math.round((r.width || canvas.width) * dpr)), h = Math.max(2, Math.round((r.height || canvas.height) * dpr));
    if (w === vw && h === vh) return; vw = canvas.width = w; vh = canvas.height = h;
    [scene, back, ...chain].forEach(free); scene = target(w, h); back = target(Math.max(32, w >> 3), Math.max(32, h >> 3)); chain = [];
    for (let i = 0, a = w >> 1, b = h >> 1; i < 5 && a > 8 && b > 8; i++, a >>= 1, b >>= 1) chain.push(target(a, b));
  };

  /* what the outside can change */
  const S = {
    maxDpr: 2, time: 0, still: false, paused: false,
    cam: { yaw: 0, pitch: 0, dist: 5.2, w: 1.06, h: 1.7, x: 0, y: -.02 }, camTo: null,
    rig: { ...BASE }, rigTo: { ...BASE }, rigK: 2.2,
    wake: 0, wakeTo: 1, dis: 0, disTo: 0, level: 0, levelTo: 0, blink: 0, fade: 1, part: .55,
    look: [0, 0], lookTo: [0, 0], head: [0, 0], gaze: [0, 0], ring: { x: 0, y: .12, r: .30 }, morph: 0, morphTo: 0, points: 0, pointsTo: 0, touch: [0, 0], push: 0, pushTo: 0, headBias: [0, 0], biasTo: [0, 0], calm: 0, calmTo: 0, onStep: null, eco: 0,
  };
  const life = { breath: 0, nextBlink: 5, blinkT: -1, nextEar: 4, ear: 0, earT: -1, nextGlance: 5, glance: [0, 0] };

  function step(dt) { // moves everything a little towards its goal
    if (!S.still) S.time += dt; const t = S.time, ease = k => 1 - Math.exp(-k * dt); if (S.onStep) S.onStep(performance.now() / 1000);
    S.headBias = mix(S.headBias, S.biasTo, ease(1.5)); S.calm = mix(S.calm, S.calmTo, ease(3));
    for (const k in S.rigTo) S.rig[k] = mix(S.rig[k], S.rigTo[k], ease(S.rigK));
    if (S.camTo) for (const k in S.camTo) S.cam[k] = mix(S.cam[k], S.camTo[k], ease(2.4));
    S.wake += clamp(S.wakeTo - S.wake, -dt / 1.2, dt / 3.4); S.dis = mix(S.dis, S.disTo, ease(S.disTo > S.dis ? 2.0 : 1.7)); if (Math.abs(S.dis - S.disTo) < .002) S.dis = S.disTo;
    S.morph = mix(S.morph, S.morphTo, ease(3.2)); S.points = mix(S.points, S.pointsTo, ease(2.2)); S.level = mix(S.level, S.levelTo, ease(14)); S.push = mix(S.push, S.pushTo, ease(5));
    // small signs of life
    if (S.still) { S.look = S.gaze = S.head = [0, 0]; return; }
    life.breath += dt * (1.25 - .45 * S.rig.lids);
    if (t > life.nextBlink) { life.blinkT = t; life.nextBlink = t + 2.6 + Math.random() * 4.5; }
    const b = t - life.blinkT; let bl = 0; if (life.blinkT >= 0 && b < .42) bl = b < .11 ? b / .11 : b < .17 ? 1 : 1 - (b - .17) / .25;
    S.blink = bl * bl * (3 - 2 * bl);
    if (t > life.nextEar) { life.earT = t; life.ear = Math.random() < .5 ? 0 : 1; life.nextEar = t + 3 + Math.random() * 6; }
    if (t > life.nextGlance) { life.glance = Math.random() < .45 ? [0, 0] : [(Math.random() - .5) * .9, (Math.random() - .5) * .4]; life.nextGlance = t + 2.5 + Math.random() * 4; }
    S.look = mix(S.look, S.lookTo, ease(6));
    const aim = [S.look[0] + life.glance[0] * .35, S.look[1] + life.glance[1] * .35];
    S.gaze = mix(S.gaze, aim, ease(11)); S.head = mix(S.head, aim, ease(1.9)); // eyes move first, the head follows
  }

  function camera() {
    const c = S.cam, t = S.time, sway = S.still ? 0 : 1;
    const yaw = c.yaw + (S.look[0] * -.05 + Math.sin(t * .23) * .012 * sway), pit = c.pitch + (S.look[1] * -.025 + Math.sin(t * .19 + 1) * .008 * sway);
    const d = [Math.sin(yaw) * Math.cos(pit), Math.sin(pit), Math.cos(yaw) * Math.cos(pit)], foc = c.dist * Math.min(vw / c.w, vh / c.h);
    const f = d.map(x => -x), r = V.norm(V.cross(f, [0, 1, 0])), u = V.cross(r, f), e = d.map(x => x * c.dist);
    const view = [r[0], u[0], d[0], 0, r[1], u[1], d[1], 0, r[2], u[2], d[2], 0, -V.dot(r, e), -V.dot(u, e), -V.dot(d, e), 1];
    return { d, r, u, e, view, foc, ppu: foc / c.dist, off: [c.x * vw, c.y * vh] };
  }

  const full = (prog, vals, dst) => { gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.fb : null); gl.viewport(0, 0, dst ? dst.w : vw, dst ? dst.h : vh); set(prog, vals); gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3); };
  const shared = { uData: data, uRows: rows, uLo: meta.lo, uHi: meta.hi, uLs: meta.ls };
  const eyeX = new Float32Array(meta.eyes.flatMap((e, i) => [(e.x0 + e.x1) / 2, (e.x1 - e.x0) / 2, i ? .205 : -.1915, i ? .131 : .137]));
  const eyeU = new Float32Array(meta.eyes.flatMap(e => e.fu)), eyeL = new Float32Array(meta.eyes.flatMap(e => e.fl));

  function draw() {
    resize(); const g = S.rig, c = camera(), t = S.time, w = S.wake;
    // waking up: eyes glow first, then the rim light, then the full light
    const sm = (a, b, x) => { const k = clamp((x - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
    const kEye = sm(.02, .22, w), kRim = sm(.22, .58, w), kKey = sm(.42, 1, w), glowK = mix(1.7, g.eye, sm(.45, 1, w)) * kEye;
    const lids = Math.max(S.blink, g.lids, S.calm * .86, 1 - sm(.0, .16, w) * .5 - sm(.26, .5, w) * .5);
    const H = [(-S.head[1] * .10 + S.headBias[1]) + Math.sin(t * .8) * .004, S.head[0] * .17 + S.headBias[0] + Math.sin(t * .31) * .010, Math.sin(t * .27 + 2) * .008 - S.head[0] * .02];
    const mul = (a, k) => a.map(x => x * k), dir = a => V.norm([0, 1, 2].map(i => c.r[i] * a[0] + c.u[i] * a[1] + c.d[i] * a[2]));
    gl.disable(gl.BLEND);
    full(P.light, { ...shared, uVis: meta.vis, uPoints: S.points, uMelt: g.melt, uCam: c.e, uKeyD: dir(g.keyD), uKeyC: mul(g.keyC, kKey), uFillD: dir(g.fillD), uFillC: mul(g.fillC, .15 * kRim + .85 * kKey),
      uRimD: dir(g.rimD), uRimC: mul(g.rimC, kRim), uRim2D: dir(g.rim2D), uRim2C: mul(g.rim2C, kRim), uSky: mul(g.sky, .2 * kRim + .8 * kKey), uGround: mul(g.ground, kKey),
      uGlow: g.glow, uEye: glowK, uEyeLit: g.eyeLit * kKey, uExpo: g.expo * (1 + g.flicker * (Math.sin(t * 23) * .4 + Math.sin(t * 37 + 1) * .35 + Math.sin(t * 7.3) * .5)), uFloorY: g.floorY, uFloorS: g.floorS, uSat: g.sat, uCut: meta.cut }, lit);
    const hz = .12 + .88 * sm(.3, 1, w);
    full(P.back, { uBgA: mul(g.bgA, hz), uBgB: g.bgB, uHaze: mul(g.haze, hz), uHaze2: mul(g.haze2, hz), uBeam: g.beam, uDisc: g.disc, uT: t, uAsp: vw / vh, uFog: g.fog, uPar: [S.look[0] * -.012 + c.off[0] / vh * 0, S.look[1] * -.008] }, back);

    // sort along the direction the head is really seen from
    const ch = Math.cos(H[1]), shh = Math.sin(H[1]); sort([c.d[0] * ch - c.d[2] * shh, c.d[1], c.d[0] * shh + c.d[2] * ch]);

    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fb); gl.viewport(0, 0, vw, vh);
    set(P.up, { uTex: back.tex, uStep: [.5 / back.w, .5 / back.h] }); gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const view = { uView: c.view, uVp: [vw, vh], uFoc: [c.foc, c.foc], uOff: c.off, uT: t };
    const ringAt = [0, 1, 2].map(i => c.r[i] * ((S.ring.x * vw - c.off[0]) / c.ppu) + c.u[i] * ((S.ring.y * vh - c.off[1]) / c.ppu) + c.d[i] * .9);
    const earA = (e => { const x = t - life.earT; return life.ear === e && x < .5 ? Math.sin(x / .5 * Math.PI) * Math.sin(x * 30) * .20 : 0; });
    set(P.splat, { ...shared, ...view, uLit: lit.tex, uHead: H, uPivot: [0, -.12, -.42], uGaze: [clamp(S.gaze[0] * .13, -.1, .1), clamp(-S.gaze[1] * .09, -.07, .07)], uBlink: lids, uBreath: Math.sin(life.breath) * (1 + .6 * g.lids), uGrow: 1,
      uSpark: Math.max(.55, vw / 412 * .62), uDis: S.dis, uLevel: S.level, uPart: S.part, uShape: shape, uMorph: S.morph, uPoints: S.points, uEar: [earA(0), earA(0), earA(1), earA(1)], uRing: [...ringAt, S.ring.r * vw / c.ppu * (c.foc / (c.dist - .9) > 0 ? (c.dist - .9) / c.dist : 1)], uCamR: [...c.r, ...c.u, ...c.d],
      uSparkA: g.sparkA, uSparkB: g.sparkB, uEyeX: eyeX, uEyeU: eyeU, uEyeL: eyeL });
    gl.bindVertexArray(vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.blendFunc(gl.ONE, gl.ONE);
    set(P.dust, { ...view, uPx: c.e && S.cam.dist - .25, uAmt: g.dust, uDustA: mul(g.dustA, .1 + .9 * kRim), uDustB: mul(g.dustB, .1 + .9 * kKey), uTouch: [(S.touch[0] - .5) * vw, (.5 - S.touch[1]) * vh], uPush: S.push });
    gl.bindVertexArray(empty); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 900);
    const mist = g.mist * kRim * (1 - S.points) * clamp(1 - S.dis * 6, 0, 1);
    if (mist > .004 && !S.still) { set(P.mist, { ...view, uHead: H, uPivot: [0, -.12, -.42], uPhase: ((life.breath - Math.PI / 2) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) / 1.25, uMist: mist, uMistC: [0, 1, 2].map(i => [.34, .40, .48][i] + g.rimC[i] * .28 + g.keyC[i] * .05 * kKey) }); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 18); }
    gl.disable(gl.BLEND);

    let src = scene; for (const [i, d] of chain.entries()) { full(P.down, { uTex: src.tex, uStep: [1 / src.w, 1 / src.h], uCutoff: i ? 0 : g.cutoff }, d); src = d; }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = chain.length - 1; i > 0; i--) full(P.up, { uTex: chain[i].tex, uStep: [1 / chain[i].w, 1 / chain[i].h] }, chain[i - 1]);
    gl.disable(gl.BLEND);
    full(P.film, { uTex: scene.tex, uGlowTex: chain[0].tex, uT: S.still ? 1 : t % 10, uBloom: g.bloom, uFade: S.fade, uVig: g.vig, uGrain: g.grain, uVp: [vw, vh] }, null);
  }

  /* the loop, with a guard that lowers sharpness if the phone can't keep up */
  let raf = 0, last = 0, slow = 0, fast = 0, frames = 0, skip = 0;
  const loop = now => { raf = requestAnimationFrame(loop); if (S.paused || document.hidden) { last = now; return; } const ms = last ? now - last : 16; last = now;
    step(Math.min(ms / 1000, .05)); if (S.eco && (skip = (skip + 1) % S.eco)) return; // nobody is touching: only every 2nd or 3rd frame, to save battery
    draw(); frames++; if (S.eco) return;
    if (frames > 40) { if (ms > 26) { slow++; fast = 0; } else if (ms < 18) { fast++; slow = Math.max(0, slow - 1); } if (slow > 24 && scale > .45) { scale = Math.max(.45, scale * .85); slow = 0; frames = 20; } if (fast > 600 && scale < 1) { scale = Math.min(1, scale * 1.1); fast = 0; frames = 20; } } };
  return {
    S, RIGS, step, draw, gl, drawShape,
    start() { cancelAnimationFrame(raf); last = 0; raf = requestAnimationFrame(loop); }, stop() { cancelAnimationFrame(raf); },
    setRig(name, k = 2.2) { S.rigTo = { ...(typeof name === 'string' ? RIGS[name] : name) }; S.rigK = k; }, jumpRig(name) { const g = typeof name === 'string' ? RIGS[name] : name; S.rigTo = { ...g }; S.rig = { ...g }; },
    settle: () => new Promise(r => { sortedFor = null; sorting = false; draw(); waiters.push(r); }), quality: () => ({ scale, vw, vh }),
  };
}

async function load(url, onProgress) { // downloads the lion with real progress
  const r = await fetch(url); if (!r.ok) throw new Error('Could not load the lion'); const size = +r.headers.get('content-length') || 2310812;
  const parts = []; let got = 0; if (r.body && r.body.getReader) { const rd = r.body.getReader(); for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onProgress && onProgress(Math.min(1, got / size)); } } else parts.push(await r.arrayBuffer());
  return createImageBitmap(new Blob(parts, { type: 'image/webp' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}

window.NexusStage = { create, load, rig, RIGS, sunRig };
})();
