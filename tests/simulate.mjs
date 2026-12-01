import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const RNG = require('../js/rng.js');
const DATA = require('../js/data.js');
const Engine = require('../js/engine.js');

function resolvePendingModals(state, strategy) {
  let guard = 0;
  while (state.pendingModal && guard < 20) {
    guard++;
    const m = state.pendingModal;
    if (m.type === 'leader') {
      const choice = strategy === 'synergy' ? m.choices[0] : m.choices[Math.floor(Math.random() * m.choices.length)];
      Engine.pickLeader(state, choice);
    } else if (m.type === 'relic') {
      const pref = [
        'royal_charter',
        'stardust_surge',
        'mirror_crystal',
        'arcane_echo',
        'starlight_lens',
        'harmonic_convergence',
        'sanctuary_blessing',
        'core_resonance',
        'golden_alchemy',
        'masterwork_blueprint',
        'rapid_assembly',
      ];
      let chosen = m.choices[0];
      if (strategy === 'synergy') {
        for (const p of pref) {
          if (m.choices.includes(p)) {
            chosen = p;
            break;
          }
        }
      }
      Engine.pickRelic(state, chosen);
    } else if (m.type === 'event') {
      const ev = DATA.EVENTS.find((e) => e.id === m.eventId);
      const opt = strategy === 'synergy' ? ev.options[0] : ev.options[Math.floor(Math.random() * ev.options.length)];
      Engine.pickEventOption(state, opt.id);
    } else if (m.type === 'victory') {
      break;
    }
  }
}

function assertValidState(state) {
  for (const k of ['wood', 'ore', 'gold', 'aether']) {
    assert.ok(Number.isFinite(state.resources[k]), `Invalid resource ${k}: ${state.resources[k]}`);
  }
  const prod = Engine.calculateIslandProduction(state);
  for (const k of ['wood', 'ore', 'gold', 'aether']) {
    assert.ok(Number.isFinite(prod.total[k]), `Invalid prod ${k}: ${prod.total[k]}`);
  }
}

// 1. Unit tests: determinism, undo, demolish, overdrive
{
  const s1 = Engine.createNewGame('TEST-7777');
  const s2 = Engine.createNewGame('TEST-7777');
  assert.deepEqual(s1.grid, s2.grid, 'Seeded map must be deterministic');
  assert.deepEqual(s1.market, s2.market, 'Seeded initial market must be deterministic');
  assert.equal(s1.traitId, s2.traitId, 'Seeded trait must be deterministic');

  Engine.pickLeader(s1, s1.pendingModal.choices[0]);
  const beforeRes = { ...s1.resources };
  const beforeAp = s1.ap;
  const hRes = Engine.quickHarvest(s1);
  assert.ok(hRes.ok);
  assert.notEqual(s1.ap, beforeAp);
  const uRes = Engine.undo(s1);
  assert.ok(uRes.ok);
  assert.deepEqual(s1.resources, beforeRes, 'Undo must restore resources');
  assert.equal(s1.ap, beforeAp, 'Undo must restore AP');

  // Build & Demolish refund check
  let builtPos = null;
  for (let r = 0; r < DATA.GRID_SIZE && !builtPos; r++) {
    for (let c = 0; c < DATA.GRID_SIZE && !builtPos; c++) {
      const pv = Engine.previewPlacement(s1, s1.market[0].id, r, c);
      if (pv.valid) {
        builtPos = { r, c, cost: pv.cost };
      }
    }
  }
  assert.ok(builtPos, 'Should find valid placement for first market card');
  const preBuildGold = s1.resources.gold;
  const bRes = Engine.buildAt(s1, 0, builtPos.r, builtPos.c);
  assert.ok(bRes.ok);
  const dRes = Engine.demolishAt(s1, builtPos.r, builtPos.c);
  assert.ok(dRes.ok);
  assert.equal(s1.grid[builtPos.r][builtPos.c].building, null, 'Demolish removes building');
  const expectedGoldAfter = preBuildGold - builtPos.cost.gold + Math.floor(builtPos.cost.gold * 0.5) + (Engine.hasRelic(s1, 'twin_blueprint') ? 6 : 0);
  assert.equal(s1.resources.gold, expectedGoldAfter, 'Demolish must refund 50%');

  // Overdrive check
  s1.resources.aether = DATA.GOAL_AETHER + 5;
  Engine.endTurn(s1);
  assert.ok(s1.clearSnapshot, 'Should lock clearSnapshot upon winning');
  const snapCopy = JSON.parse(JSON.stringify(s1.clearSnapshot));
  Engine.enterOverdrive(s1);
  assert.equal(s1.status, 'overdrive');
  for (let t = 0; t < 5; t++) {
    const er = Engine.endTurn(s1);
    assert.ok(er.ok);
    if (t < 4) assert.equal(er.overdriveEnded, false);
    else assert.equal(er.overdriveEnded, true);
  }
  assert.deepEqual(s1.clearSnapshot, snapCopy, 'Overdrive must not mutate clearSnapshot');

  // Stardust Surge unit tests
  const s3 = Engine.createNewGame('TEST-SURGE');
  Engine.pickLeader(s3, s3.pendingModal.choices[0]);
  s3.resources.aether = 250;
  s3.pendingModal = { type: 'relic', reason: 'test', choices: ['stardust_surge'] };
  Engine.pickRelic(s3, 'stardust_surge');
  assert.equal(s3.surgeHundredsClaimed, 2, 'Mid-run pickup at 250 aether sets surgeHundredsClaimed=2');

  // Mid-turn transmute crossing 300 aether grants +1 AP immediately
  s3.resources.aether = 290;
  s3.resources.wood = 20;
  s3.resources.ore = 20;
  const apBeforeTransmute = s3.ap;
  Engine.transmute(s3, 'materials'); // +18 -> 308
  assert.equal(s3.resources.aether, 308);
  assert.equal(s3.ap, apBeforeTransmute + 1, 'Mid-turn crossing 300 grants +1 AP immediately');

  // Turn-end production crossing 400 aether grants +1 AP on next turn
  s3.pendingModal = null;
  s3.modalQueue = [];
  s3.milestonesClaimed[100] = true;
  s3.grid[0][0].terrain = 'crystal';
  s3.grid[0][0].building = { id: 'aether_extractor', level: 3, growth: 0, totalProduced: 0, builtTurn: 1 };
  s3.resources.aether = 399;
  const woodBeforeEnd = s3.resources.wood;
  const oreBeforeEnd = s3.resources.ore;
  const goldBeforeEnd = s3.resources.gold;
  const prodBeforeEnd = Engine.calculateIslandProduction(s3);
  assert.ok(prodBeforeEnd.total.aether >= 2 && prodBeforeEnd.total.aether < 100);
  const end1 = Engine.endTurn(s3);
  assert.ok(end1.ok);
  assert.equal(s3.ap, s3.maxAp + 1, 'Crossing 400 at endTurn grants +1 AP on next turn');
  assert.equal(s3.resources.wood, woodBeforeEnd + prodBeforeEnd.total.wood + 12);
  assert.equal(s3.resources.ore, oreBeforeEnd + prodBeforeEnd.total.ore + 12);
  assert.equal(s3.resources.gold, goldBeforeEnd + prodBeforeEnd.total.gold + 15);
  assert.ok(
    s3.logs.slice(0, 4).some((l) => l.includes('星屑の奔流発動')),
    'Surge log appears at top of logs'
  );

  // Double threshold cross at endTurn (495 -> 600+)
  s3.pendingModal = null;
  s3.modalQueue = [];
  s3.milestonesClaimed[400] = true;
  s3.resources.aether = 495;
  s3.grid[0][1].terrain = 'crystal';
  s3.grid[0][1].building = { id: 'astral_cathedral', level: 3, growth: 0, totalProduced: 0, builtTurn: 1 };
  s3.grid[0][2].terrain = 'crystal';
  s3.grid[0][2].building = { id: 'elder_grove', level: 3, growth: 0, totalProduced: 0, builtTurn: 1 };
  s3.grid[0][3].terrain = 'crystal';
  s3.grid[0][3].building = { id: 'orbital_foundry', level: 3, growth: 0, totalProduced: 0, builtTurn: 1 };
  s3.grid[1][2].terrain = 'plains';
  s3.grid[1][2].building = { id: 'resonance_prism', level: 3, growth: 0, totalProduced: 0, builtTurn: 1 };
  const prodDouble = Engine.calculateIslandProduction(s3);
  assert.ok(prodDouble.total.aether >= 105 && prodDouble.total.aether < 200, `Expected 105..199 aether/turn, got ${prodDouble.total.aether}`);
  const end2 = Engine.endTurn(s3);
  assert.ok(end2.ok);
  assert.equal(s3.ap, s3.maxAp + 2, 'Crossing 500 & 600 at endTurn grants +2 AP on next turn');

  console.log('✅ Unit tests (determinism, undo, demolish, overdrive, stardust_surge) passed!');
}

// 2. Casual Bot simulation (50 runs)
function runCasualBot(seed) {
  const state = Engine.createNewGame(seed);
  resolvePendingModals(state, 'casual');

  const maxTurns = 60;
  while (state.turn <= maxTurns && !state.clearSnapshot) {
    resolvePendingModals(state, 'casual');
    if (state.clearSnapshot) break;

    let actions = 0;
    while (state.ap > 0 && !state.pendingModal && !state.clearSnapshot && actions < 12) {
      actions++;
      // Find affordable builds
      const buildOptions = [];
      for (let m = 0; m < state.market.length; m++) {
        const card = state.market[m];
        for (let r = 0; r < DATA.GRID_SIZE; r++) {
          for (let c = 0; c < DATA.GRID_SIZE; c++) {
            const pv = Engine.previewPlacement(state, card.id, r, c);
            if (pv.valid) buildOptions.push({ m, r, c });
          }
        }
      }

      if (buildOptions.length > 0 && Math.random() < 0.78) {
        const pick = buildOptions[Math.floor(Math.random() * buildOptions.length)];
        Engine.buildAt(state, pick.m, pick.r, pick.c);
      } else {
        // Try random upgrade
        const upgs = [];
        for (let r = 0; r < DATA.GRID_SIZE; r++) {
          for (let c = 0; c < DATA.GRID_SIZE; c++) {
            if (Engine.previewUpgrade(state, r, c).valid) upgs.push({ r, c });
          }
        }
        if (upgs.length > 0 && Math.random() < 0.65) {
          const u = upgs[Math.floor(Math.random() * upgs.length)];
          Engine.upgradeAt(state, u.r, u.c);
        } else {
          Engine.quickHarvest(state);
        }
      }
      resolvePendingModals(state, 'casual');
    }

    if (state.clearSnapshot) break;
    Engine.endTurn(state);
    assertValidState(state);
    resolvePendingModals(state, 'casual');
  }

  return {
    cleared: Boolean(state.clearSnapshot),
    turns: state.clearSnapshot ? state.clearSnapshot.clearTurn : state.turn,
    score: state.clearSnapshot ? state.clearSnapshot.totalScore : 0,
  };
}

// 3. Synergy Bot simulation (50 runs)
function runSynergyBot(seed) {
  const state = Engine.createNewGame(seed);
  resolvePendingModals(state, 'synergy');

  const maxTurns = 50;
  while (state.turn <= maxTurns && !state.clearSnapshot) {
    resolvePendingModals(state, 'synergy');
    if (state.clearSnapshot) break;

    let safety = 0;
    while (state.ap > 0 && !state.pendingModal && !state.clearSnapshot && safety < 15) {
      safety++;
      const prodNow = Engine.calculateIslandProduction(state);
      const turnsRemainingEst = Math.max(1, (DATA.GOAL_AETHER - state.resources.aether) / Math.max(8, prodNow.total.aether));

      let bestAction = null;
      let bestScore = -1;

      // Evaluate Ruin Excavations (high priority early/mid)
      for (let r = 0; r < DATA.GRID_SIZE; r++) {
        for (let c = 0; c < DATA.GRID_SIZE; c++) {
          const tile = state.grid[r][c];
          if (tile.terrain === 'ruin') {
            const isFree = state.leaderId === 'archaeologist';
            const canEx = isFree || (state.ap >= 1 && state.resources.wood >= 5 && state.resources.ore >= 5);
            if (canEx) {
              const val = isFree ? 200 : 48;
              if (val > bestScore) {
                bestScore = val;
                bestAction = { type: 'excavate', r, c };
              }
            }
          }
        }
      }

      // Evaluate Placements
      for (let m = 0; m < state.market.length; m++) {
        const card = state.market[m];
        const def = DATA.BUILDING_MAP[card.id];
        for (let r = 0; r < DATA.GRID_SIZE; r++) {
          for (let c = 0; c < DATA.GRID_SIZE; c++) {
            const pv = Engine.previewPlacement(state, card.id, r, c);
            if (!pv.valid) continue;
            const d = pv.delta;
            // Weight resources early, aether heavily mid/late
            const resWeight = state.turn <= 4 ? 1.4 : state.turn <= 8 ? 0.7 : 0.25;
            let val =
              d.aether * (turnsRemainingEst > 5 ? 2.4 : 3.2) +
              (d.wood + d.ore) * resWeight +
              d.gold * (resWeight * 0.7);
            if (def.id === 'automaton_hub') val += 36;
            if (def.id === 'worldtree_sapling' && state.turn <= 8) val += 18;
            if (def.id === 'resonance_prism') val += 8;
            if (pv.apCost === 0) val += 14;
            if (val > bestScore) {
              bestScore = val;
              bestAction = { type: 'build', m, r, c };
            }
          }
        }
      }

      // Evaluate Upgrades
      for (let r = 0; r < DATA.GRID_SIZE; r++) {
        for (let c = 0; c < DATA.GRID_SIZE; c++) {
          const pv = Engine.previewUpgrade(state, r, c);
          if (!pv.valid) continue;
          const d = pv.delta;
          const resWeight = state.turn <= 5 ? 1.1 : 0.25;
          let val = d.aether * 2.7 + (d.wood + d.ore) * resWeight + d.gold * (resWeight * 0.7);
          if (pv.apCost === 0) val += 14;
          if (val > bestScore) {
            bestScore = val;
            bestAction = { type: 'upgrade', r, c };
          }
        }
      }

      // Reroll if best option is weak and we have free reroll or gold
      const rerollCost = Engine.getRerollCost(state);
      if (bestScore < 14 && (rerollCost === 0 || (state.resources.gold >= rerollCost + 15 && state.turn >= 5))) {
        Engine.rerollMarket(state);
        continue;
      }

      if (bestAction && bestScore >= 6) {
        if (bestAction.type === 'excavate') Engine.excavateAt(state, bestAction.r, bestAction.c);
        else if (bestAction.type === 'build') Engine.buildAt(state, bestAction.m, bestAction.r, bestAction.c);
        else if (bestAction.type === 'upgrade') Engine.upgradeAt(state, bestAction.r, bestAction.c);
      } else {
        // Quick harvest if we can't afford good builds
        if (state.ap > 0) Engine.quickHarvest(state);
        else break;
      }

      resolvePendingModals(state, 'synergy');
    }

    // Use transmute if close to victory or overflowing resources
    while (state.transmutesLeft > 0 && !state.pendingModal && !state.clearSnapshot) {
      if (state.resources.wood >= 35 && state.resources.ore >= 35) {
        Engine.transmute(state, 'materials');
      } else if (state.resources.gold >= 60 && state.resources.aether >= DATA.GOAL_AETHER - 250) {
        Engine.transmute(state, 'gold');
      } else {
        break;
      }
    }

    if (state.clearSnapshot) break;
    Engine.endTurn(state);
    assertValidState(state);
    resolvePendingModals(state, 'synergy');
  }

  return {
    cleared: Boolean(state.clearSnapshot),
    turns: state.clearSnapshot ? state.clearSnapshot.clearTurn : state.turn,
    score: state.clearSnapshot ? state.clearSnapshot.totalScore : 0,
  };
}

function summarize(name, results) {
  const clears = results.filter((r) => r.cleared).length;
  const turns = results.map((r) => r.turns).sort((a, b) => a - b);
  const scores = results.map((r) => r.score).sort((a, b) => a - b);
  const medianTurn = turns[Math.floor(turns.length / 2)];
  const avgTurn = (turns.reduce((a, b) => a + b, 0) / turns.length).toFixed(1);
  const avgScore = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
  console.log(`${name}: Clear ${clears}/${results.length} (${Math.round((clears / results.length) * 100)}%) | Median Turn: ${medianTurn} (Avg ${avgTurn}) | Min/Max: ${turns[0]}/${turns[turns.length - 1]} | Avg Score: ${avgScore}`);
  return { clears, medianTurn, avgTurn: Number(avgTurn), avgScore };
}

const casualResults = [];
const synergyResults = [];
for (let i = 0; i < 50; i++) {
  const seed = `SIM-${1000 + i}`;
  casualResults.push(runCasualBot(seed));
  synergyResults.push(runSynergyBot(seed));
}

const casualStats = summarize('Casual Bot ', casualResults);
const synergyStats = summarize('Synergy Bot', synergyResults);

assert.equal(casualStats.clears, 50, 'Casual Bot must achieve 100% clear rate');
assert.equal(synergyStats.clears, 50, 'Synergy Bot must achieve 100% clear rate');
assert.ok(synergyStats.avgScore > casualStats.avgScore * 1.15, 'Synergy Bot must score meaningfully higher than Casual Bot');
assert.ok(synergyStats.medianTurn < casualStats.medianTurn, 'Synergy Bot must clear faster than Casual Bot');
console.log('✅ All balance & engine simulations passed!');
