(function (root) {
  'use strict';

  const SEED_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

  function hashString(str) {
    let h = 1779033703 ^ str.length;
    for (let i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    return function () {
      h = Math.imul(h ^ (h >>> 16), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      h ^= h >>> 16;
      return h >>> 0;
    };
  }

  function createRNGFromUint32(seedInt) {
    let state = seedInt >>> 0;

    function next() {
      state = (state + 0x6D2B79F5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    function int(min, max) {
      return Math.floor(next() * (max - min + 1)) + min;
    }

    function pick(arr) {
      if (!arr || arr.length === 0) return undefined;
      return arr[Math.floor(next() * arr.length)];
    }

    function shuffle(arr) {
      const copy = arr.slice();
      for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        const tmp = copy[i];
        copy[i] = copy[j];
        copy[j] = tmp;
      }
      return copy;
    }

    function weightedPick(items, weightFn) {
      if (!items || items.length === 0) return undefined;
      let total = 0;
      const weights = new Array(items.length);
      for (let i = 0; i < items.length; i++) {
        const w = Math.max(0, weightFn(items[i], i));
        weights[i] = w;
        total += w;
      }
      if (total <= 0) return pick(items);
      let r = next() * total;
      for (let i = 0; i < items.length; i++) {
        r -= weights[i];
        if (r <= 0) return items[i];
      }
      return items[items.length - 1];
    }

    function getState() {
      return state >>> 0;
    }

    return {
      next,
      int,
      pick,
      shuffle,
      weightedPick,
      getState,
    };
  }

  function createRNG(seedStr) {
    const seedFn = hashString(String(seedStr || 'STAR-0001'));
    return createRNGFromUint32(seedFn());
  }

  function fromState(uint32State) {
    return createRNGFromUint32(uint32State >>> 0);
  }

  function generateSeed() {
    let suffix = '';
    for (let i = 0; i < 4; i++) {
      suffix += SEED_CHARS[Math.floor(Math.random() * SEED_CHARS.length)];
    }
    return 'STAR-' + suffix;
  }

  const RNG = {
    hashString,
    createRNG,
    fromState,
    generateSeed,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = RNG;
  } else {
    root.AetherIsle = root.AetherIsle || {};
    root.AetherIsle.RNG = RNG;
  }
})(typeof window !== 'undefined' ? window : globalThis);
