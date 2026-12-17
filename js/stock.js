/* =====================================================================
   ORION EMPIRES — stock.js
   Pagamenti in risorse di colonia (met/en/food/water): un'unica API al posto
   delle varianti sparse (Revisione 2026, passo D1, AUDIT §2/§7b).

   ORION.stock
     canPay(colony, cost)          true se lo stock copre ogni voce del costo.
                                   cost assente → true; colonia/stock assente → false.
     pay(colony, cost, opts)       sottrae il costo. Default: lo stock può andare
                                   sotto zero (come i vecchi planet.pay, trade, ricerca);
                                   opts.clamp = true → minimo 0 (stazioni, colonizzazione).
     refund(colony, cost, rate)    restituisce il costo. rate omesso → importo esatto
                                   (rollback, ricerca); con rate → Math.floor(cost × rate)
                                   per voce (annullamenti 50% / 80%, smantellamento 50-70%).
     payerKey(game, opts)          colonia che paga/riceve per l'Impero: capitale del
                                   gruppo natale, poi il ripiego scelto:
                                   opts.fallback 'operational' (default, dispacci):
                                     prima colonia operativa non in Insediamento,
                                     poi qualunque colonia colonizzata;
                                   opts.fallback 'home' (ricerca): la home se esiste,
                                     poi la prima colonia colonizzata.

   Restano FUORI di proposito (semantiche diverse, unificarle cambierebbe gli esiti):
     - treasury.spendCredits / mekhari.spend: crediti sull'intero cluster, conversione
       a prezzi di riferimento e arrotondamento a 2 decimali;
     - fleet.refuel (viveri): consumo proporzionale con carico parziale, non un costo;
     - saccheggio d'assedio (siege.applyLoot) e flussi passivi (trade, agreements):
       frazioni dello stock, non costi;
     - diplomacy.payTribute: distribuzione proporzionale su tutte le colonie
       (usa pay con clamp per colonia; receiveTribute usa payerKey + refund).
   ===================================================================== */
'use strict';

(function (root) {
  const ORION = root.ORION = root.ORION || {};

  function canPay(colony, cost) {
    if (!cost) return true;
    if (!colony || !colony.stock) return false;
    const keys = Object.keys(cost);
    for (let i = 0; i < keys.length; i++) {
      if ((colony.stock[keys[i]] || 0) < cost[keys[i]]) return false;
    }
    return true;
  }

  function pay(colony, cost, opts) {
    if (!cost) return;
    const clamp = !!(opts && opts.clamp);
    const stock = colony.stock;
    const keys = Object.keys(cost);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const v = (stock[k] || 0) - cost[k];
      stock[k] = (clamp && v < 0) ? 0 : v;
    }
  }

  function refund(colony, cost, rate) {
    if (!cost || !colony || !colony.stock) return;
    const stock = colony.stock;
    const keys = Object.keys(cost);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const amt = (rate == null) ? cost[k] : Math.floor((cost[k] || 0) * rate);
      stock[k] = (stock[k] || 0) + amt;
    }
  }

  function payerKey(game, opts) {
    const cols = (game && game.colonies) || {};
    if (ORION.capital && ORION.capital.getOf && game && game.galaxy) {
      const cap = ORION.capital.getOf(game, game.galaxy.homeGroupId);
      if (cap && cols[cap] && cols[cap].colonized) return cap;
    }
    const keys = Object.keys(cols);
    if (opts && opts.fallback === 'home') {
      if (game.homePlanetKey && cols[game.homePlanetKey]) return game.homePlanetKey;
    } else {
      for (let i = 0; i < keys.length; i++) {
        const c = cols[keys[i]];
        if (c && c.colonized && c.phase !== 'settling') return keys[i];
      }
    }
    for (let i = 0; i < keys.length; i++) {
      const c = cols[keys[i]];
      if (c && c.colonized) return keys[i];
    }
    return null;
  }

  ORION.stock = { canPay: canPay, pay: pay, refund: refund, payerKey: payerKey };
})(typeof window !== 'undefined' ? window : this);
