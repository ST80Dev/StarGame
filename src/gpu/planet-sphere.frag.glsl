#version 300 es
/* Orion Empires — sfera planetaria procedurale (Fase 4, pilota PixiJS).
   Porting 1:1 della logica di js/planet-view.js (sampleSurface + bakeSphere):
   stessi tipi, palette, frequenze, ottave, soglie e illuminazione.
   Differenza voluta: l'hash del value noise è intero a 32 bit esatto (uint),
   mentre in JS la seconda moltiplicazione perde precisione in double →
   il disegno delle macchie non è identico pixel per pixel al bake CPU,
   ma resta deterministico dal seed del corpo (stesso seed → stessa sfera). */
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
uniform float uTilt;
uniform vec3  uLight;
uniform vec4  uFlags;      // x iceCaps · y craters · z clouds · w nightLights
uniform int   uCraterN;
uniform vec4  uCraters[16];// lat, lon, r, rim
uniform float uRadiusPx;   // raggio del disco in pixel (antialias del bordo)

const float PI = 3.14159265358979;

float hash3(int ix, int iy, int iz, uint seed) {
  uint h = uint(ix) * 374761393u + uint(iy) * 668265263u + uint(iz) * 2147483647u;
  h ^= seed;
  h = (h ^ (h >> 13u)) * 1274126177u;
  h = h ^ (h >> 16u);
  return float(h >> 8u) / 16777216.0;
}
float sm(float t) { return t * t * (3.0 - 2.0 * t); }
float vnoise3(vec3 p, uint seed) {
  vec3 fi = floor(p);
  int ix = int(fi.x), iy = int(fi.y), iz = int(fi.z);
  vec3 f = p - fi;
  float u = sm(f.x), v = sm(f.y), w = sm(f.z);
  float c000 = hash3(ix,     iy,     iz,     seed);
  float c100 = hash3(ix + 1, iy,     iz,     seed);
  float c010 = hash3(ix,     iy + 1, iz,     seed);
  float c110 = hash3(ix + 1, iy + 1, iz,     seed);
  float c001 = hash3(ix,     iy,     iz + 1, seed);
  float c101 = hash3(ix + 1, iy,     iz + 1, seed);
  float c011 = hash3(ix,     iy + 1, iz + 1, seed);
  float c111 = hash3(ix + 1, iy + 1, iz + 1, seed);
  float x00 = mix(c000, c100, u), x10 = mix(c010, c110, u);
  float x01 = mix(c001, c101, u), x11 = mix(c011, c111, u);
  return mix(mix(x00, x10, v), mix(x01, x11, v), w);
}
float fbm3(vec3 p, uint seed, int octaves) {
  float amp = 0.5, freq = 1.0, sum = 0.0, norm = 0.0;
  for (int o = 0; o < 4; o++) {
    if (o >= octaves) break;
    sum += amp * vnoise3(p * freq, seed + uint(o * 131));
    norm += amp;
    amp *= 0.5; freq *= 2.04;
  }
  return sum / norm;
}

struct Surf { vec3 rgb; float kSpec; float emissive; };

/* rgb in 0-255 come nel codice JS, per tenere identiche le costanti. */
Surf sampleSurface(vec3 n) {
  float cs = cos(uTilt), sn = sin(uTilt);
  float ty = n.y * cs - n.z * sn;
  float tz = n.y * sn + n.z * cs;
  float tx = n.x;
  float lat = asin(clamp(ty, -1.0, 1.0));
  float lon = atan(tx, tz);
  float u = (lon / PI) * 2.5;
  float v = (lat / PI) * 2.5;
  uint S = uSeed;

  if (uType == 6) {               // gassoso
    float band = 0.5 + 0.5 * sin(lat * 8.0 + fbm3(vec3(u * 1.2, v * 4.0, 0.2), S, 3) * 2.2);
    vec3 col = mix(uGasBase, uGasAlt, band);
    float blob = fbm3(vec3(u * 1.3, v * 1.3, 1.7), S + 999u, 3);
    if (blob > 0.72) col = mix(col, uGasSpot, (blob - 0.72) * 3.0);
    return Surf(col, 0.05, 0.0);
  }
  if (uType == 8) return Surf(vec3(182.0, 168.0, 136.0), 0.0, 0.0);   // cintura

  float cont = fbm3(vec3(u, v, 0.0), S, 4);
  float detail = fbm3(vec3(u * 4.0, v * 4.0, 1.3), S + 51u, 3);
  float h = cont * 0.8 + detail * 0.2;

  if (uType == 2) {               // oceanico
    if (h < 0.62) return Surf(mix(uSea, vec3(0.0, 8.0, 32.0), 0.4 * (0.62 - h)), 0.55, 0.0);
    if (h < 0.7) return Surf(mix(uSea, uAccent, 0.6), 0.25, 0.0);
    return Surf(mix(uLand, uAccent, 0.3), 0.05, 0.0);
  }
  if (uType == 1) {               // desertico
    vec3 dune = mix(uSea, uLand, 0.4 + 0.6 * h);
    float streak = sin(lat * 18.0 + fbm3(vec3(u * 3.0, v * 3.0, 4.0), S, 2) * 4.0) * 0.08;
    return Surf(mix(dune, uAccent, clamp(0.2 + streak, 0.0, 0.5)), 0.04, 0.0);
  }
  if (uType == 3) {               // ghiacciato
    vec3 ice = mix(vec3(200.0, 220.0, 240.0), vec3(240.0, 248.0, 255.0), 0.4 + 0.6 * h);
    float crack = fbm3(vec3(u * 6.0, v * 6.0, 2.0), S + 13u, 2);
    return Surf(mix(ice, vec3(120.0, 160.0, 200.0), crack > 0.65 ? 0.3 : 0.0), 0.45, 0.0);
  }
  if (uType == 4) {               // vulcanico
    vec3 crust = mix(vec3(20.0, 8.0, 4.0), vec3(80.0, 30.0, 20.0), h);
    float lava = fbm3(vec3(u * 7.0, v * 7.0, 3.0), S + 71u, 3);
    if (lava > 0.78) {
      vec3 glow = mix(vec3(255.0, 140.0, 40.0), vec3(255.0, 220.0, 120.0), (lava - 0.78) * 5.0);
      return Surf(glow, 0.0, (lava - 0.78) * 2.4);
    }
    return Surf(crust, 0.04, 0.0);
  }
  if (uType == 5) {               // forestale
    if (h < 0.45) return Surf(mix(uSea, uLand, 0.3), 0.35, 0.0);
    vec3 dense = mix(vec3(30.0, 60.0, 36.0), vec3(80.0, 130.0, 60.0), h);
    float veins = fbm3(vec3(u * 8.0, v * 8.0, 5.0), S + 19u, 2);
    if (veins > 0.74) return Surf(mix(dense, vec3(50.0, 110.0, 160.0), 0.5), 0.25, 0.0);
    return Surf(mix(dense, uAccent, 0.2), 0.05, 0.0);
  }
  if (uType == 7) {               // luna
    vec3 regolith = mix(vec3(90.0, 92.0, 98.0), vec3(180.0, 184.0, 192.0), h);
    float maria = fbm3(vec3(u * 1.5, v * 1.5, 0.5), S + 5u, 3);
    if (maria > 0.62) return Surf(mix(regolith, vec3(55.0, 56.0, 64.0), 0.5), 0.02, 0.0);
    return Surf(regolith, 0.05, 0.0);
  }
  // terrestre (default)
  if (h < 0.52) return Surf(mix(uSea, vec3(0.0, 16.0, 40.0), (0.52 - h) * 0.6), 0.55, 0.0);
  if (h < 0.58) return Surf(mix(uSea, uAccent, 0.45), 0.2, 0.0);
  return Surf(mix(uLand, uAccent, clamp(0.3 + (h - 0.58) * 1.4, 0.0, 0.6)), 0.05, 0.0);
}

void main() {
  /* stesso mappaggio del bake: disco di raggio 0.46 del lato */
  vec2 d = vUV / 0.92;
  float dx = d.x, dy = d.y;
  float d2 = dx * dx + dy * dy;
  if (d2 >= 1.0) { finalColor = vec4(0.0); return; }
  float dz = sqrt(1.0 - d2);
  vec3 n = vec3(dx, dy, dz);

  Surf s = sampleSurface(n);
  vec3 rgb = s.rgb;
  float kSpec = s.kSpec;

  if (uFlags.y > 0.5 && uCraterN > 0) {
    float cs = cos(uTilt), sn = sin(uTilt);
    float ty = dy * cs - dz * sn, tz = dy * sn + dz * cs, tx = dx;
    float lat = asin(clamp(ty, -1.0, 1.0)), lon = atan(tx, tz);
    for (int i = 0; i < 16; i++) {
      if (i >= uCraterN) break;
      vec4 c = uCraters[i];
      float dLat = lat - c.x;
      float dLon = lon - c.y;
      if (dLon > PI) dLon -= 2.0 * PI;
      if (dLon < -PI) dLon += 2.0 * PI;
      float dd = sqrt(dLat * dLat + dLon * dLon);
      if (dd < c.z * c.w) {
        float t = dd / c.z;
        if (t < 0.85) rgb = mix(rgb, vec3(40.0, 42.0, 50.0), 0.55 * (1.0 - t));
        else rgb = mix(rgb, vec3(220.0, 222.0, 230.0), 0.45);
        break;
      }
    }
  }

  if (uFlags.x > 0.5) {           // calotte polari
    float polar = abs(dy);
    if (polar > 0.78) {
      rgb = mix(rgb, vec3(245.0, 250.0, 255.0), clamp((polar - 0.78) / 0.22, 0.0, 1.0));
      kSpec = 0.35;
    }
  }

  if (uFlags.z > 0.5) {           // nuvole
    float cl = fbm3(vec3(dx * 3.2, dy * 3.2, 5.7), uSeed + 217u, 3);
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
    float lights = fbm3(vec3(dx * 12.0, dy * 12.0, 9.0), uSeed + 333u, 3);
    if (lights > 0.66) {
      float ll = (lights - 0.66) * 3.5 * (0.15 - diffuse) * 6.0;
      night = vec3(220.0, 180.0, 90.0) * ll;
    }
  }
  vec3 col = rgb * light + specular * vec3(255.0, 240.0, 255.0) + s.emissive * vec3(220.0, 140.0, 60.0) + night;
  col *= 0.55 + 0.45 * dz;                   // limb darkening
  col = clamp(col, 0.0, 255.0) / 255.0;
  /* antialias del bordo: ~1 px a qualunque risoluzione (il bake usava una
     fascia fissa dell'1%, che a 360 px valeva ~1,6 px). */
  float a = clamp((1.0 - sqrt(d2)) * uRadiusPx, 0.0, 1.0);
  finalColor = vec4(col * a, a);             // alpha premoltiplicata
}
