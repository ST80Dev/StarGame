/* Orion Empires — renderer GPU della sfera planetaria (Fase 4, pilota PixiJS v8).

   Caricato con import() dinamico (chunk separato, PixiJS compreso): il bundle
   iniziale non cresce. js/planet-view.js lo usa tramite ORION.gpu.planet (vedi
   src/entry.js) e, se WebGL2 manca o l'init fallisce, resta sul bake CPU.

   Un solo renderer WebGL per tutta la sessione, su un canvas fuori dal DOM:
   la vista pianeta si apre e chiude spesso e ricreare un contesto a ogni
   apertura costa (e i browser ne tengono vivi ~16). Ogni sfera si disegna
   nel canvas condiviso e il chiamante la copia subito (drawImage, stesso task)
   nella propria cache 2D: niente texture GPU per vista da liberare.
   Lo shader legge solo parametri già calcolati (seed, palette, crateri):
   nessun Math.random, nessuna dipendenza dallo stato di gioco (principio 3b). */
import { autoDetectRenderer, Mesh, Geometry, Shader, GlProgram, UniformGroup } from 'pixi.js';
import FRAG from './planet-sphere.frag.glsl?raw';

const VERT = `#version 300 es
in vec2 aPosition;
out vec2 vUV;
void main() {
  vUV = aPosition;
  gl_Position = vec4(aPosition.x, -aPosition.y, 0.0, 1.0);
}`;

const TYPE_ID = { terrestre: 0, desertico: 1, oceanico: 2, ghiacciato: 3, vulcanico: 4, forestale: 5, gassoso: 6, luna: 7, cintura: 8 };
export const MAX_SIDE = 2048;
/* Su un renderer software (SwiftShader/llvmpipe: GPU in blocklist, headless)
   lo shader gira sulla CPU: limito il lato per restare sotto il costo del
   vecchio bake (~25 ms a 768 px contro 60-100 ms del bake a 360 px). */
export const MAX_SIDE_SOFTWARE = 768;
let maxOverride = 0;
export function maxSide() { return maxOverride || (info && info.software ? MAX_SIDE_SOFTWARE : MAX_SIDE); }
/* Solo debug/screenshot: in headless (SwiftShader) simula il lato pieno di una GPU vera. */
export function overrideMaxSide(n) { maxOverride = Math.max(0, Math.min(MAX_SIDE, n | 0)); }

let renderer = null;
let mesh = null;
let uniforms = null;
let lost = false;
let info = null;

function rgb(a, fallback) { return a ? new Float32Array(a) : new Float32Array(fallback || [0, 0, 0]); }

export async function init() {
  const t0 = performance.now();
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  renderer = await autoDetectRenderer({
    preference: 'webgl', preferWebGLVersion: 2, canvas,
    width: 64, height: 64, resolution: 1, autoDensity: false,
    backgroundAlpha: 0, antialias: false, premultipliedAlpha: true,
    preserveDrawingBuffer: false, hello: false
  });
  const gl = renderer.gl;
  if (!gl || renderer.context.webGLVersion !== 2) {
    destroyRenderer();
    throw new Error('WebGL2 non disponibile');
  }
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const name = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  info = { renderer: String(name), software: /swiftshader|llvmpipe|software|basic render/i.test(String(name)) };
  canvas.addEventListener('webglcontextlost', () => { lost = true; });
  canvas.addEventListener('webglcontextrestored', () => { lost = false; });

  uniforms = new UniformGroup({
    uSeed: { value: 0, type: 'u32' },
    uType: { value: 0, type: 'i32' },
    uSea: { value: new Float32Array(3), type: 'vec3<f32>' },
    uLand: { value: new Float32Array(3), type: 'vec3<f32>' },
    uAccent: { value: new Float32Array(3), type: 'vec3<f32>' },
    uGasBase: { value: new Float32Array(3), type: 'vec3<f32>' },
    uGasAlt: { value: new Float32Array(3), type: 'vec3<f32>' },
    uGasSpot: { value: new Float32Array(3), type: 'vec3<f32>' },
    uTiltCS: { value: new Float32Array([1, 0]), type: 'vec2<f32>' },
    uLight: { value: new Float32Array([0, 0, 1]), type: 'vec3<f32>' },
    uFlags: { value: new Float32Array(4), type: 'vec4<f32>' },
    uNA0: { value: new Float32Array(4), type: 'vec4<f32>' },
    uNA1: { value: new Float32Array(4), type: 'vec4<f32>' },
    uNB0: { value: new Float32Array(4), type: 'vec4<f32>' },
    uNB1: { value: new Float32Array(4), type: 'vec4<f32>' },
    uCraterN: { value: 0, type: 'i32' },
    uCraters: { value: new Float32Array(64), type: 'vec4<f32>', size: 16 },
    uCraterR: { value: new Float32Array(16), type: 'vec4<f32>', size: 4 },
    uRadiusPx: { value: 100, type: 'f32' }
  });
  const shader = new Shader({
    glProgram: GlProgram.from({ vertex: VERT, fragment: FRAG, name: 'orion-planet-sphere' }),
    resources: { sphere: uniforms }
  });
  const geometry = new Geometry({
    attributes: { aPosition: [-1, -1, 1, -1, 1, 1, -1, 1] },
    indexBuffer: [0, 1, 2, 0, 2, 3]
  });
  mesh = new Mesh({ geometry, shader });
  /* compila lo shader subito (prima sfera senza scatto) */
  const t1 = performance.now();
  renderer.render({ container: mesh });
  gl.getError();   // attende la compilazione/link del programma
  info.initMs = Math.round(t1 - t0);
  info.compileMs = Math.round(performance.now() - t1);
  return info;
}

/* Disegna una sfera di lato `side` px nel canvas condiviso e lo restituisce.
   Il chiamante deve copiarlo SUBITO (drawImage) prima di un'altra chiamata. */
export function renderSphere(p, side) {
  if (!renderer || lost) return null;
  side = Math.max(16, Math.min(maxSide(), Math.round(side)));
  if (renderer.width !== side || renderer.height !== side) renderer.resize(side, side, 1);
  const u = uniforms.uniforms;
  u.uSeed = p.seedNum >>> 0;
  u.uType = TYPE_ID[p.type] != null ? TYPE_ID[p.type] : 0;
  u.uSea = rgb(p.sea); u.uLand = rgb(p.land); u.uAccent = rgb(p.accent || p.land);
  u.uGasBase = rgb(p.gasBase); u.uGasAlt = rgb(p.gasAlt); u.uGasSpot = rgb(p.gasSpot);
  u.uTiltCS = new Float32Array([Math.cos(p.tilt || 0), Math.sin(p.tilt || 0)]);
  u.uLight = new Float32Array(p.lightDir);
  u.uFlags = new Float32Array([p.iceCaps ? 1 : 0, p.craters.length ? 1 : 0, p.clouds ? 1 : 0, p.nightLights ? 1 : 0]);
  const A = p.noiseA, B = p.noiseB;
  u.uNA0 = new Float32Array([A[0], A[1], A[2], A[3]]); u.uNA1 = new Float32Array([A[4], A[5], A[6], A[7]]);
  u.uNB0 = new Float32Array([B[0], B[1], B[2], B[3]]); u.uNB1 = new Float32Array([B[4], B[5], B[6], B[7]]);
  const cr = new Float32Array(64), cc = new Float32Array(16);
  const n = Math.min(16, p.craters.length);
  for (let i = 0; i < n; i++) {
    const c = p.craters[i];
    cr[i * 4] = c.x; cr[i * 4 + 1] = c.y; cr[i * 4 + 2] = c.z; cr[i * 4 + 3] = c.cosOuter;
    cc[i] = c.r;
  }
  u.uCraters = cr; u.uCraterR = cc;
  u.uCraterN = n;
  u.uRadiusPx = side * 0.46;
  uniforms.update();
  renderer.render({ container: mesh, clear: true });
  return renderer.canvas;
}

export function getInfo() { return info && Object.assign({ lost: lost }, info); }
export function available() { return !!renderer && !lost; }

/* Rilascio completo (non usato nel flusso normale: il renderer vive per la
   sessione). Esposto per test e per un eventuale "disattiva GPU". */
export function destroyRenderer() {
  if (mesh) { mesh.destroy(); mesh = null; }
  if (renderer) {
    const gl = renderer.gl;
    renderer.destroy(true);
    const ext = gl && gl.getExtension && gl.getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
    renderer = null;
  }
  uniforms = null;
}
