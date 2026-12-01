(function (root) {
  'use strict';

  const MUTE_KEY = 'aether_isle_muted_v1';
  let ctx = null;
  let muted = false;

  try {
    muted = localStorage.getItem(MUTE_KEY) === '1';
  } catch (_) {}

  function ensureCtx() {
    if (muted) return null;
    if (!ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) ctx = new AudioCtx();
    }
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function tone(freq, duration, type, gainVal, delay) {
    const c = ensureCtx();
    if (!c) return;
    const now = c.currentTime + (delay || 0);
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(gainVal || 0.08, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(g);
    g.connect(c.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  function play(kind) {
    if (muted) return;
    switch (kind) {
      case 'place':
        tone(523.25, 0.12, 'triangle', 0.09, 0);
        tone(659.25, 0.14, 'sine', 0.07, 0.05);
        break;
      case 'upgrade':
        tone(523.25, 0.1, 'triangle', 0.08, 0);
        tone(659.25, 0.1, 'triangle', 0.08, 0.06);
        tone(783.99, 0.18, 'sine', 0.09, 0.12);
        break;
      case 'demolish':
        tone(240, 0.12, 'sawtooth', 0.04, 0);
        tone(165, 0.15, 'triangle', 0.05, 0.06);
        break;
      case 'reroll':
        tone(440, 0.06, 'sine', 0.06, 0);
        tone(587.33, 0.08, 'sine', 0.06, 0.05);
        break;
      case 'harvest':
        tone(392.0, 0.09, 'triangle', 0.07, 0);
        tone(523.25, 0.12, 'sine', 0.07, 0.05);
        break;
      case 'turnTick':
        tone(587.33, 0.1, 'sine', 0.06, 0);
        tone(880.0, 0.16, 'sine', 0.06, 0.07);
        break;
      case 'relic':
        tone(523.25, 0.14, 'sine', 0.08, 0);
        tone(659.25, 0.14, 'sine', 0.08, 0.08);
        tone(783.99, 0.16, 'sine', 0.08, 0.16);
        tone(1046.5, 0.28, 'triangle', 0.08, 0.24);
        break;
      case 'milestone':
        tone(659.25, 0.14, 'triangle', 0.08, 0);
        tone(783.99, 0.14, 'triangle', 0.08, 0.09);
        tone(1046.5, 0.26, 'sine', 0.09, 0.18);
        break;
      case 'victory':
        [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, idx) => {
          tone(f, 0.3, idx % 2 === 0 ? 'triangle' : 'sine', 0.08, idx * 0.09);
        });
        break;
      case 'error':
        tone(190, 0.12, 'square', 0.03, 0);
        break;
      default:
        tone(480, 0.06, 'sine', 0.05, 0);
    }
  }

  function isMuted() {
    return muted;
  }

  function toggleMute() {
    muted = !muted;
    try {
      localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch (_) {}
    return muted;
  }

  root.AetherIsle = root.AetherIsle || {};
  root.AetherIsle.Audio = {
    play,
    isMuted,
    toggleMute,
  };
})(typeof window !== 'undefined' ? window : globalThis);
