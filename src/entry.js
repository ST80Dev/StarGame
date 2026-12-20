/* Orion Empires — entry point Vite (Revisione 2026, Fase 1).
   I moduli in js/ restano script IIFE sul namespace ORION: qui sono importati
   come side-effect, NELLO STESSO ORDINE del vecchio index.html. L'ordine è
   letto anche da tests/harness.cjs (una riga import per modulo). */
import '../js/icons.js';
import '../js/rng.js';
import '../js/utils.js';
import '../js/id-seq.js';
import '../js/sim-config.js';
import '../js/calendar.js';
import '../js/stock.js';
import '../js/relations.js';
import '../js/names.js';
import '../js/galaxy.js';
import '../js/fleet-marker.js';
import '../js/galaxy-map.js';
import '../js/system.js';
import '../js/system-view.js';
import '../js/cinematics.js';
import '../js/structures.js';
import '../js/planet.js';
import '../js/planet-view.js';
import '../js/planet-overlay.js';
import '../js/colony-deck.js';
import '../js/empire-deck.js';
import '../js/fleet.js';
import '../js/commander.js';
import '../js/crew-roster.js';
import '../js/colony-figure.js';
import '../js/expedition.js';
import '../js/governor.js';
import '../js/capital.js';
import '../js/ai.js';
import '../js/factions.js';
import '../js/cohesion.js';
import '../js/federations.js';
import '../js/combat.js';
import '../js/garrison.js';
import '../js/station.js';
import '../js/diplomacy.js';
import '../js/trade.js';
import '../js/treasury.js';
import '../js/agreements.js';
import '../js/mekhari.js';
import '../js/research.js';
import '../js/council.js';
import '../js/dispatch.js';
import '../js/anomaly.js';
import '../js/phenomena.js';
import '../js/aifleet.js';
import '../js/fleet-target.js';
import '../js/fleet-naming.js';
import '../js/commands.js';
import '../js/victory.js';
import '../js/reputation.js';
import '../js/espionage.js';
import '../js/colony-pop.js';
import '../js/colony-econ.js';
import '../js/warfare.js';
import '../js/siege.js';
import '../js/time.js';
import '../js/app-loop.js';
import '../js/cloud.js';
import '../js/journal.js';
import '../js/chronicle-text.js';
import '../js/save.js';
import '../js/tutorial.js';
import '../js/newgame.js';
import '../js/music-catalog.js';
import '../js/music.js';
import '../js/main.js';

/* Fase 4: renderer GPU della sfera planetaria (WebGL2 diretto, passo A2),
   chunk separato di pochi kB caricato a richiesta. js/planet-view.js lo usa
   se pronto, altrimenti resta sul bake CPU. `?gpu=off` forza il bake CPU.
   L'init non blocca il main thread (compilazione attesa con fenceSync). */
{
  const O = window.ORION;
  const gpu = O.gpu || (O.gpu = {});
  let planetP = null;
  const off = /[?&]gpu=off\b/.test(location.search);
  gpu.loadPlanet = function () {
    if (off) return Promise.resolve(null);
    if (!planetP) {
      planetP = import('./gpu/planet-sphere.js')
        .then(m => m.init().then(() => { gpu.planet = m; return m; }))
        .catch(e => { gpu.planetError = String((e && e.message) || e); console.warn('[orion] GPU pianeta non disponibile, uso il bake CPU:', gpu.planetError); return null; });
    }
    return planetP;
  };
  /* precarico a riposo, così la prima apertura di un pianeta è già su GPU
     (A2: niente long task, quindi può restare al menu) */
  const idle = window.requestIdleCallback || (fn => setTimeout(fn, 1500));
  window.addEventListener('load', () => idle(() => gpu.loadPlanet(), { timeout: 4000 }));
}
