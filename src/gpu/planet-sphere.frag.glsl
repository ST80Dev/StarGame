#version 300 es
/* Orion Empires — sfera planetaria procedurale (Fase 4, passo A2).
   Gemello esatto di shadePixel() in js/planet-view.js (bake CPU di ripiego):
   stessa formula, stessi parametri (sphereParams), stesso hash intero a 32 bit
   (in JS con Math.imul) → stesso pianeta su GPU e CPU, salvo l'arrotondamento
   float32 vs double ai bordi delle celle del rumore.

   A2: il rumore si campiona sulla POSIZIONE 3D del punto sul guscio sferico
   (ruotata dell'inclinazione dell'asse), non più in lat/lon: niente girandola
   ai poli né giuntura lungo un meridiano. Solo bande dei gassosi e striature
   dei desertici usano la latitudine (sono bande per natura).
   Tutto il rumore passa da QUATTRO chiamate a fbm (A, B, nuvole, luci) i cui
   parametri per tipo arrivano dalle uniform: shader corto → compilazione
   rapida, al massimo 4+2+2+2 = 10 ottave per pixel (prima fino a 13). */
precision highp float;
precision highp int;

in vec2 vUV;              // [-1,1] sul quadrato della texture
out vec4 finalColor;

uniform uint  uSeed;
uniform int   uType;       // 0 terrestre 1 desertico 2 oceanico 3 ghiacciato 4 vulcanico 5 forestale 6 gassoso 7 luna 8 cintura
uniform vec3  uSea;
uniform vec3  uLand;
uniform vec3  uAccent;
uniform vec3  uGasBase;
uniform vec3  uGasAlt;
uniform vec3  uGasSpot;
uniform vec2  uTiltCS;     // cos, sin dell'inclinazione dell'asse
uniform vec3  uLight;
uniform vec4  uFlags;      // x iceCaps · y craters · z clouds · w nightLights
uniform vec4  uNA0;        // rumore A: scala xyz, ottave
uniform vec4  uNA1;        //           offset xyz, seed aggiuntivo
uniform vec4  uNB0;        // rumore B (secondario per tipo)
uniform vec4  uNB1;
uniform int   uCraterN;
uniform vec4  uCraters[16];// centro xyz (unitario, sistema del pianeta), cos(raggio × bordo) = soglia del test
uniform vec4  uCraterR[4]; // raggio angolare (letto solo dentro un cratere)
uniform float uRadiusPx;   // raggio del disco in pixel (antialias del bordo)

/* hash di un vertice: b = ix·HX + iy·HY + iz·HZ (mod 2^32) una volta per
   cella, i vertici vicini sommano le costanti (2 moltiplicazioni in meno
   per vertice). Identico a hashU() in js/planet-view.js. */
const uint HX = 374761393u, HY = 668265263u, HZ = 2147483647u;
float hashU(uint h, uint seed) {
  h ^= seed;
  h = (h ^ (h >> 13u)) * 1274126177u;
  h ^= h >> 16u;
  return float(h >> 8u) / 16777216.0;
}
float vnoise3(vec3 p, uint seed) {
  vec3 fi = floor(p);
  ivec3 i = ivec3(fi);
  vec3 f = p - fi;
  vec3 w = f * f * (3.0 - 2.0 * f);
  uint b = uint(i.x) * HX + uint(i.y) * HY + uint(i.z) * HZ;
  uint bx = b + HX, by = b + HY, bxy = bx + HY;
  float x00 = mix(hashU(b, seed),        hashU(bx, seed), w.x);
  float x10 = mix(hashU(by, seed),       hashU(bxy, seed), w.x);
  float x01 = mix(hashU(b + HZ, seed),   hashU(bx + HZ, seed), w.x);
  float x11 = mix(hashU(by + HZ, seed),  hashU(bxy + HZ, seed), w.x);
  return mix(mix(x00, x10, w.y), mix(x01, x11, w.y), w.z);
}
float fbm3(vec3 p, uint seed, int octaves) {
  float amp = 0.5, freq = 1.0, sum = 0.0, norm = 0.0;
  for (int o = 0; o < 4; o++) {
    if (o >= octaves) break;
    sum += amp * vnoise3(p * freq, seed + uint(o * 131));
    norm += amp;
    amp *= 0.5; freq *= 2.04;
  }
  return norm > 0.0 ? sum / norm : 0.5;
}
float noiseAt(vec3 q, vec4 n0, vec4 n1) {
  return fbm3(q * n0.xyz + n1.xyz, uSeed + uint(n1.w), int(n0.w));
}

void main() {
  /* disco di raggio 0.46 del lato, come il bake */
  vec2 d = vUV / 0.92;
  float d2 = dot(d, d);
  if (d2 >= 1.0) { finalColor = vec4(0.0); return; }
  float dz = sqrt(1.0 - d2);
  vec3 n = vec3(d, dz);
  /* sistema del pianeta: rotazione attorno a x dell'inclinazione */
  vec3 q = vec3(n.x, n.y * uTiltCS.x - n.z * uTiltCS.y, n.y * uTiltCS.y + n.z * uTiltCS.x);

  float A = noiseAt(q, uNA0, uNA1);
  float B = noiseAt(q, uNB0, uNB1);
  vec3 rgb;
  float kSpec = 0.05, emissive = 0.0;
  /* rgb in 0-255 come nel codice JS, per tenere identiche le costanti. */
  if (uType == 6) {               // gassoso: bande in latitudine + turbolenza A, macchia B
    float lat = asin(clamp(q.y, -1.0, 1.0));
    rgb = mix(uGasBase, uGasAlt, 0.5 + 0.5 * sin(lat * 8.0 + A * 2.2));
    if (B > 0.72) rgb = mix(rgb, uGasSpot, (B - 0.72) * 3.0);
  } else if (uType == 8) {        // cintura
    rgb = vec3(182.0, 168.0, 136.0); kSpec = 0.0;
  } else if (uType == 2) {        // oceanico
    if (A < 0.62) { rgb = mix(uSea, vec3(0.0, 8.0, 32.0), 0.4 * (0.62 - A)); kSpec = 0.55; }
    else if (A < 0.7) { rgb = mix(uSea, uAccent, 0.6); kSpec = 0.25; }
    else rgb = mix(uLand, uAccent, 0.3);
  } else if (uType == 1) {        // desertico: dune A + striature in latitudine (B)
    float lat = asin(clamp(q.y, -1.0, 1.0));
    float streak = sin(lat * 18.0 + B * 4.0) * 0.08;
    rgb = mix(mix(uSea, uLand, 0.4 + 0.6 * A), uAccent, clamp(0.2 + streak, 0.0, 0.5)); kSpec = 0.04;
  } else if (uType == 3) {        // ghiacciato: crepe B
    rgb = mix(vec3(200.0, 220.0, 240.0), vec3(240.0, 248.0, 255.0), 0.4 + 0.6 * A);
    if (B > 0.65) rgb = mix(rgb, vec3(120.0, 160.0, 200.0), 0.3);
    kSpec = 0.45;
  } else if (uType == 4) {        // vulcanico: lava B
    if (B > 0.78) { rgb = mix(vec3(255.0, 140.0, 40.0), vec3(255.0, 220.0, 120.0), (B - 0.78) * 5.0); kSpec = 0.0; emissive = (B - 0.78) * 2.4; }
    else { rgb = mix(vec3(20.0, 8.0, 4.0), vec3(80.0, 30.0, 20.0), A); kSpec = 0.04; }
  } else if (uType == 5) {        // forestale: fiumi B
    if (A < 0.45) { rgb = mix(uSea, uLand, 0.3); kSpec = 0.35; }
    else {
      vec3 dense = mix(vec3(30.0, 60.0, 36.0), vec3(80.0, 130.0, 60.0), A);
      if (B > 0.74) { rgb = mix(dense, vec3(50.0, 110.0, 160.0), 0.5); kSpec = 0.25; }
      else rgb = mix(dense, uAccent, 0.2);
    }
  } else if (uType == 7) {        // luna: mari B
    rgb = mix(vec3(90.0, 92.0, 98.0), vec3(180.0, 184.0, 192.0), A);
    if (B > 0.62) { rgb = mix(rgb, vec3(55.0, 56.0, 64.0), 0.5); kSpec = 0.02; }
  } else {                        // terrestre
    if (A < 0.52) { rgb = mix(uSea, vec3(0.0, 16.0, 40.0), (0.52 - A) * 0.6); kSpec = 0.55; }
    else if (A < 0.58) { rgb = mix(uSea, uAccent, 0.45); kSpec = 0.2; }
    else rgb = mix(uLand, uAccent, clamp(0.3 + (A - 0.58) * 1.4, 0.0, 0.6));
  }

  /* crateri: distanza angolare sul guscio (prodotto scalare), niente asin/atan */
  for (int i = 0; i < 16; i++) {
    if (i >= uCraterN) break;
    vec4 c = uCraters[i];
    float cd = dot(q, c.xyz);
    if (cd > c.w) {
      float t = acos(clamp(cd, -1.0, 1.0)) / uCraterR[i >> 2][i & 3];
      if (t < 0.85) rgb = mix(rgb, vec3(40.0, 42.0, 50.0), 0.55 * (1.0 - t));
      else rgb = mix(rgb, vec3(220.0, 222.0, 230.0), 0.45);
      break;
    }
  }

  if (uFlags.x > 0.5 && abs(n.y) > 0.78) {   // calotte polari (in alto/basso sullo schermo)
    rgb = mix(rgb, vec3(245.0, 250.0, 255.0), clamp((abs(n.y) - 0.78) / 0.22, 0.0, 1.0));
    kSpec = 0.35;
  }

  if (uFlags.z > 0.5) {           // nuvole, ancorate al pianeta
    float cl = fbm3(q * 2.6 + vec3(5.7, 0.0, 0.0), uSeed + 217u, 2);
    if (cl > 0.6) {
      rgb = mix(rgb, vec3(250.0, 252.0, 255.0), clamp((cl - 0.6) * 2.0, 0.0, 0.85));
      kSpec = max(kSpec - 0.1, 0.0);
    }
  }

  float ndotl = dot(n, uLight);
  float diffuse = pow(max(0.0, ndotl), 0.9);
  float light = 0.12 + 0.95 * diffuse;
  float specular = 0.0;
  if (kSpec > 0.0 && diffuse > 0.0) {
    vec3 hv = uLight + vec3(0.0, 0.0, 1.0);
    float ndh = max(0.0, dot(n, hv) / max(length(hv), 1e-6));
    specular = pow(ndh, 24.0) * kSpec;
  }
  vec3 night = vec3(0.0);
  if (uFlags.w > 0.5 && diffuse < 0.15 && uType != 6) {
    float lights = fbm3(q * 9.0 + vec3(0.0, 0.0, 9.0), uSeed + 333u, 2);
    if (lights > 0.66) night = vec3(220.0, 180.0, 90.0) * ((lights - 0.66) * 3.5 * (0.15 - diffuse) * 6.0);
  }
  vec3 col = rgb * light + specular * vec3(255.0, 240.0, 255.0) + emissive * vec3(220.0, 140.0, 60.0) + night;
  col *= 0.55 + 0.45 * dz;                   // limb darkening
  col = clamp(col, 0.0, 255.0) / 255.0;
  /* antialias del bordo: ~1 px a qualunque risoluzione */
  float a = clamp((1.0 - sqrt(d2)) * uRadiusPx, 0.0, 1.0);
  finalColor = vec4(col * a, a);             // alpha premoltiplicata
}
