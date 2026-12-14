/* Orion Empires — renderer GPU della sfera planetaria (Fase 4, passo A2).

   WebGL2 diretto, senza PixiJS: per disegnare un solo quadrato con uno
   shader PixiJS costava ~118 kB gzip di chunk e ~55-85 ms di init sul main
   thread; qui il chunk è di pochi kB e l'init fa solo contesto + programma.
   Caricato con import() dinamico (src/entry.js); js/planet-view.js lo usa
   tramite ORION.gpu.planet e, se WebGL2 manca o l'init fallisce, resta sul
   bake CPU.

   Un solo contesto WebGL per tutta la sessione, su un canvas fuori dal DOM:
   la vista pianeta si apre e chiude spesso e ricreare un contesto a ogni
   apertura costa (e i browser ne tengono vivi ~16). Ogni sfera si disegna
   nel canvas condiviso e il chiamante la copia subito (drawImage, stesso
   task) nella propria cache 2D: niente texture GPU per vista da liberare.

   Niente long task all'avvio. Misurato (Chromium/ANGLE, SwiftShader): link
   e LINK_STATUS costano pochi ms, la compilazione vera avviene al PRIMO
   DISEGNO nel processo GPU, e la prima lettura sincrona (readPixels,
   getError, drawImage del canvas) blocca il main thread finché non finisce
   (120-240 ms). Quindi init() fa un primo disegno minimo, mette un
   fenceSync e lo interroga ogni 16 ms (getSyncParameter non blocca): la
   compilazione corre nel processo GPU mentre il main thread resta libero.
   Con KHR_parallel_shader_compile anche l'attesa del link è asincrona.

   Lo shader legge solo parametri già calcolati (sphereParams: seed, palette,
   rumore, crateri): nessun Math.random, nessuna dipendenza dallo stato di
   gioco (principio 3b). */
import FRAG from './planet-sphere.frag.glsl?raw';

const VERT = `#version 300 es
in vec2 aPosition;
out vec2 vUV;
void main() {
  vUV = aPosition;
  gl_Position = vec4(aPosition.x, -aPosition.y, 0.0, 1.0);
}`;

const TYPE_ID = { terrestre: 0, desertico: 1, oceanico: 2, ghiacciato: 3, vulcanico: 4, forestale: 5, gassoso: 6, luna: 7, cintura: 8 };
const UNIFORMS = ['uSeed', 'uType', 'uSea', 'uLand', 'uAccent', 'uGasBase', 'uGasAlt', 'uGasSpot', 'uTiltCS', 'uLight', 'uFlags',
  'uNA0', 'uNA1', 'uNB0', 'uNB1', 'uCraterN', 'uCraters', 'uCraterR', 'uRadiusPx'];
export const MAX_SIDE = 2048;
/* Su un renderer software (SwiftShader/llvmpipe: GPU in blocklist, headless)
   lo shader gira sulla CPU: limito il lato per restare sotto il costo del
   bake CPU. */
export const MAX_SIDE_SOFTWARE = 768;
let maxOverride = 0;
export function maxSide() { return maxOverride || (info && info.software ? MAX_SIDE_SOFTWARE : MAX_SIDE); }
/* Solo debug/screenshot: in headless (SwiftShader) simula il lato pieno di una GPU vera. */
export function overrideMaxSide(n) { maxOverride = Math.max(0, Math.min(MAX_SIDE, n | 0)); }

let canvas = null;
let gl = null;
let prog = null;
let loc = null;
let vao = null;
let lost = false;
let info = null;

const nextTask = () => new Promise(r => setTimeout(r, 0));
const ZERO3 = [0, 0, 0];

/* Prepara programma, uniform e quadrato. Con `parallel` (estensione
   KHR_parallel_shader_compile) attende la compilazione senza bloccare. */
async function buildProgram(parallel) {
  const vs = gl.createShader(gl.VERTEX_SHADER);
  gl.shaderSource(vs, VERT); gl.compileShader(vs);
  const fs = gl.createShader(gl.FRAGMENT_SHADER);
  gl.shaderSource(fs, FRAG); gl.compileShader(fs);
  const p = gl.createProgram();
  gl.attachShader(p, vs); gl.attachShader(p, fs);
  gl.bindAttribLocation(p, 0, 'aPosition');
  gl.linkProgram(p);
  gl.flush();
  if (parallel) {
    const t0 = performance.now();
    while (!gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR) && performance.now() - t0 < 10000) {
      await new Promise(r => setTimeout(r, 16));
    }
  } else {
    await nextTask();   // il driver compila mentre il main thread è libero
  }
  const tLink = performance.now();
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    const msg = gl.getShaderInfoLog(fs) || gl.getShaderInfoLog(vs) || gl.getProgramInfoLog(p) || 'link fallito';
    gl.deleteProgram(p); gl.deleteShader(vs); gl.deleteShader(fs);
    throw new Error('shader pianeta: ' + msg);
  }
  gl.detachShader(p, vs); gl.detachShader(p, fs);
  gl.deleteShader(vs); gl.deleteShader(fs);
  prog = p;
  loc = {};
  for (const n of UNIFORMS) loc[n] = gl.getUniformLocation(p, n);
  vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  return performance.now() - tLink;
}

export async function init() {
  const t0 = performance.now();
  canvas = document.createElement('canvas');
  canvas.width = canvas.height = 16;
  gl = canvas.getContext('webgl2', {
    alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
    preserveDrawingBuffer: false, powerPreference: 'low-power'
  });
  if (!gl) { canvas = null; throw new Error('WebGL2 non disponibile'); }
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  info = { renderer: name, software: /swiftshader|llvmpipe|software|basic render/i.test(name), parallelCompile: !!parallel };
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; });
  canvas.addEventListener('webglcontextrestored', () => {
    buildProgram(null).then(() => { lost = false; }, () => { /* resta sul bake CPU */ });
  });
  const t1 = performance.now();
  await nextTask();
  const t2 = performance.now();
  info.linkWaitMs = Math.round(await buildProgram(parallel));
  const t3 = performance.now();
  /* primo disegno minimo + attesa NON bloccante del suo completamento:
     è qui che il driver compila davvero (vedi testa del file) */
  draw(16);
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  let polls = 0;
  if (fence) {
    while (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED && polls < 600 && !gl.isContextLost()) {
      polls++;
      await new Promise(r => setTimeout(r, 16));
    }
    gl.deleteSync(fence);
  }
  const t4 = performance.now();
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));   // ormai immediato
  const t5 = performance.now();
  info.contextMs = Math.round(t1 - t0);
  info.linkMs = Math.round(t3 - t2);       // invio + link (attesa asincrona con l'estensione)
  info.compileMs = Math.round(t4 - t3);    // primo disegno: tempo trascorso, main thread libero
  info.readMs = Math.round(t5 - t4);       // blocco residuo dopo l'attesa
  info.initMs = Math.round(t5 - t0);
  return info;
}

function draw(side) {
  if (canvas.width !== side) canvas.width = side;
  if (canvas.height !== side) canvas.height = side;
  gl.viewport(0, 0, side, side);
  gl.useProgram(prog);
  gl.bindVertexArray(vao);
  gl.disable(gl.BLEND);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  gl.bindVertexArray(null);
}

/* Disegna una sfera di lato `side` px nel canvas condiviso e lo restituisce.
   Il chiamante deve copiarlo SUBITO (drawImage) prima di un'altra chiamata. */
export function renderSphere(p, side) {
  if (!gl || !prog || lost || gl.isContextLost()) return null;
  side = Math.max(16, Math.min(maxSide(), Math.round(side)));
  gl.useProgram(prog);
  gl.uniform1ui(loc.uSeed, p.seedNum >>> 0);
  gl.uniform1i(loc.uType, TYPE_ID[p.type] != null ? TYPE_ID[p.type] : 0);
  gl.uniform3fv(loc.uSea, p.sea || ZERO3);
  gl.uniform3fv(loc.uLand, p.land || ZERO3);
  gl.uniform3fv(loc.uAccent, p.accent || p.land || ZERO3);
  gl.uniform3fv(loc.uGasBase, p.gasBase || ZERO3);
  gl.uniform3fv(loc.uGasAlt, p.gasAlt || ZERO3);
  gl.uniform3fv(loc.uGasSpot, p.gasSpot || ZERO3);
  gl.uniform2f(loc.uTiltCS, Math.cos(p.tilt || 0), Math.sin(p.tilt || 0));
  gl.uniform3fv(loc.uLight, p.lightDir);
  gl.uniform4f(loc.uFlags, p.iceCaps ? 1 : 0, p.craters.length ? 1 : 0, p.clouds ? 1 : 0, p.nightLights ? 1 : 0);
  const A = p.noiseA, B = p.noiseB;
  gl.uniform4f(loc.uNA0, A[0], A[1], A[2], A[3]); gl.uniform4f(loc.uNA1, A[4], A[5], A[6], A[7]);
  gl.uniform4f(loc.uNB0, B[0], B[1], B[2], B[3]); gl.uniform4f(loc.uNB1, B[4], B[5], B[6], B[7]);
  const n = Math.min(16, p.craters.length);
  gl.uniform1i(loc.uCraterN, n);
  if (n) {
    const cr = new Float32Array(64), rr = new Float32Array(16);
    for (let i = 0; i < n; i++) {
      const c = p.craters[i];
      cr[i * 4] = c.x; cr[i * 4 + 1] = c.y; cr[i * 4 + 2] = c.z; cr[i * 4 + 3] = c.cosOuter;
      rr[i] = c.r;
    }
    gl.uniform4fv(loc.uCraters, cr);
    gl.uniform4fv(loc.uCraterR, rr);
  }
  gl.uniform1f(loc.uRadiusPx, side * 0.46);
  draw(side);
  return canvas;
}

export function getInfo() { return info && Object.assign({ lost: lost }, info); }
export function available() { return !!prog && !lost; }

/* Rilascio completo (non usato nel flusso normale: il contesto vive per la
   sessione). Esposto per test e per un eventuale "disattiva GPU". */
export function destroyRenderer() {
  if (gl) {
    if (prog) gl.deleteProgram(prog);
    if (vao) gl.deleteVertexArray(vao);
    const ext = gl.getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
  }
  gl = null; prog = null; vao = null; loc = null; canvas = null;
}
