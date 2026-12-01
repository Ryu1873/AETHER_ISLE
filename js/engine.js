(function (root) {
  'use strict';

  let RNG, DATA;
  if (typeof module !== 'undefined' && module.exports) {
    RNG = require('./rng.js');
    DATA = require('./data.js');
  } else {
    RNG = root.AetherIsle.RNG;
    DATA = root.AetherIsle.DATA;
  }

  const DIRS_4 = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];

  const DIRS_8 = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ];

  function cloneDeep(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function hasRelic(state, id) {
    return state.relics.indexOf(id) !== -1;
  }

  function inBounds(r, c) {
    return r >= 0 && r < DATA.GRID_SIZE && c >= 0 && c < DATA.GRID_SIZE;
  }

  function getNeighbors(grid, r, c, dirs) {
    const res = [];
    for (let i = 0; i < dirs.length; i++) {
      const nr = r + dirs[i][0];
      const nc = c + dirs[i][1];
      if (inBounds(nr, nc)) res.push(grid[nr][nc]);
    }
    return res;
  }

  function manhattan(r1, c1, r2, c2) {
    return Math.abs(r1 - r2) + Math.abs(c1 - c2);
  }

  function getCorePos(grid) {
    for (let r = 0; r < DATA.GRID_SIZE; r++) {
      for (let c = 0; c < DATA.GRID_SIZE; c++) {
        if (grid[r][c].terrain === 'core') return { r, c };
      }
    }
    return { r: 2, c: 2 };
  }

  function isLandTerrain(terrain) {
    return terrain !== 'sea' && terrain !== 'core' && terrain !== 'ruin';
  }

  function generateMap(rng, traitId) {
    const N = DATA.GRID_SIZE;
    const grid = [];
    for (let r = 0; r < N; r++) {
      const row = [];
      for (let c = 0; c < N; c++) {
        row.push({ r, c, terrain: 'plains', building: null });
      }
      grid.push(row);
    }

    // 1. Place Core near center
    const coreR = rng.int(2, 3);
    const coreC = rng.int(2, 3);
    grid[coreR][coreC].terrain = 'core';

    // 2. Carve organic coastline of Sea tiles on edges
    const seaTarget = traitId === 'starfall' ? rng.int(8, 10) : rng.int(6, 8);
    const edgeCells = [];
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (r === 0 || r === N - 1 || c === 0 || c === N - 1) {
          edgeCells.push({ r, c });
        }
      }
    }

    const seedCorner = rng.pick([
      { r: 0, c: 0 },
      { r: 0, c: N - 1 },
      { r: N - 1, c: 0 },
      { r: N - 1, c: N - 1 },
    ]);
    grid[seedCorner.r][seedCorner.c].terrain = 'sea';
    let seaCount = 1;

    function allNonSeaConnected() {
      const visited = Array.from({ length: N }, () => Array(N).fill(false));
      const queue = [[coreR, coreC]];
      visited[coreR][coreC] = true;
      let count = 0;
      let totalNonSea = 0;
      for (let r = 0; r < N; r++) {
        for (let c = 0; c < N; c++) {
          if (grid[r][c].terrain !== 'sea') totalNonSea++;
        }
      }
      while (queue.length > 0) {
        const [cr, cc] = queue.shift();
        count++;
        for (let i = 0; i < DIRS_4.length; i++) {
          const nr = cr + DIRS_4[i][0];
          const nc = cc + DIRS_4[i][1];
          if (inBounds(nr, nc) && !visited[nr][nc] && grid[nr][nc].terrain !== 'sea') {
            visited[nr][nc] = true;
            queue.push([nr, nc]);
          }
        }
      }
      return count === totalNonSea;
    }

    let attempts = 0;
    while (seaCount < seaTarget && attempts < 200) {
      attempts++;
      const candidates = edgeCells.filter((pos) => {
        if (grid[pos.r][pos.c].terrain === 'sea') return false;
        const adjSea = getNeighbors(grid, pos.r, pos.c, DIRS_4).some((t) => t.terrain === 'sea');
        return adjSea || seaCount < 2;
      });
      if (candidates.length === 0) break;
      const pick = rng.pick(candidates);
      grid[pick.r][pick.c].terrain = 'sea';
      if (!allNonSeaConnected()) {
        grid[pick.r][pick.c].terrain = 'plains';
      } else {
        seaCount++;
      }
    }

    // 3. Place Ruins
    const ruinTarget = traitId === 'ancient' ? 4 : 3;
    const ruinPositions = [];
    const landCells = [];
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (grid[r][c].terrain === 'plains') {
          landCells.push({ r, c });
        }
      }
    }

    const shuffledLand = rng.shuffle(landCells);
    for (let i = 0; i < shuffledLand.length && ruinPositions.length < ruinTarget; i++) {
      const pos = shuffledLand[i];
      if (manhattan(pos.r, pos.c, coreR, coreC) < 2) continue;
      const tooClose = ruinPositions.some((rp) => manhattan(rp.r, rp.c, pos.r, pos.c) < 2);
      if (tooClose) continue;
      grid[pos.r][pos.c].terrain = 'ruin';
      ruinPositions.push(pos);
    }
    // Fallback if strict spacing missed any
    for (let i = 0; i < shuffledLand.length && ruinPositions.length < ruinTarget; i++) {
      const pos = shuffledLand[i];
      if (grid[pos.r][pos.c].terrain === 'plains' && manhattan(pos.r, pos.c, coreR, coreC) >= 1) {
        grid[pos.r][pos.c].terrain = 'ruin';
        ruinPositions.push(pos);
      }
    }

    // 4. Populate remaining plains with forest, ore, crystal
    const remaining = [];
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        if (grid[r][c].terrain === 'plains') remaining.push(grid[r][c]);
      }
    }
    const shuffledRem = rng.shuffle(remaining);

    // Guarantee minimums: 3 forest, 3 ore, 2 crystal
    const minForest = traitId === 'lush' ? 6 : 4;
    const minOre = traitId === 'mineral' ? 6 : 4;
    const minCrystal = traitId === 'starfall' ? 4 : 2;

    let idx = 0;
    for (let i = 0; i < minForest && idx < shuffledRem.length; i++, idx++) {
      shuffledRem[idx].terrain = 'forest';
    }
    for (let i = 0; i < minOre && idx < shuffledRem.length; i++, idx++) {
      shuffledRem[idx].terrain = 'ore';
    }
    for (let i = 0; i < minCrystal && idx < shuffledRem.length; i++, idx++) {
      shuffledRem[idx].terrain = 'crystal';
    }

    // Fill some more randomly
    for (; idx < shuffledRem.length; idx++) {
      const roll = rng.next();
      if (roll < 0.22) shuffledRem[idx].terrain = 'forest';
      else if (roll < 0.42) shuffledRem[idx].terrain = 'ore';
      else if (roll < 0.52) shuffledRem[idx].terrain = 'crystal';
      else shuffledRem[idx].terrain = 'plains';
    }

    return grid;
  }

  function getMarketSize(state) {
    let size = 5;
    if (state.traitId === 'golden_sea') size += 1;
    if (hasRelic(state, 'twin_blueprint')) size += 1;
    return size;
  }

  function countBuildingsById(state, id) {
    let count = 0;
    for (let r = 0; r < DATA.GRID_SIZE; r++) {
      for (let c = 0; c < DATA.GRID_SIZE; c++) {
        const b = state.grid[r][c].building;
        if (b && b.id === id) count++;
      }
    }
    return count;
  }

  function getMaxAp(state) {
    let maxAp = state.leaderId === 'pioneer' ? 3 : 2;
    if (hasRelic(state, 'royal_charter')) maxAp += 1;
    for (let r = 0; r < DATA.GRID_SIZE; r++) {
      for (let c = 0; c < DATA.GRID_SIZE; c++) {
        const b = state.grid[r][c].building;
        if (b && b.id === 'automaton_hub') {
          maxAp += b.level >= 3 ? 2 : 1;
        }
      }
    }
    return maxAp;
  }

  function getTransmutesPerTurn(state) {
    return hasRelic(state, 'transmutation_stone') ? 2 : 1;
  }

  function getFreeRerollsPerTurn(state) {
    let n = 1;
    if (state.leaderId === 'captain') n += 1;
    n += countBuildingsById(state, 'architect_guild');
    return n;
  }

  function getRerollCost(state) {
    if (state.freeRerollsLeft > 0) return 0;
    if (hasRelic(state, 'merchant_favor')) return 2;
    return 5 + state.paidRerollsThisTurn * 2;
  }

  function getBuildDiscountPct(state) {
    let mult = 1;
    const guilds = countBuildingsById(state, 'architect_guild');
    for (let i = 0; i < guilds; i++) mult *= 0.82;
    for (let i = 0; i < state.activeBuffs.length; i++) {
      if (state.activeBuffs[i].stat === 'buildDiscount') {
        mult *= 1 - state.activeBuffs[i].pct / 100;
      }
    }
    const discount = 1 - mult;
    return Math.min(0.55, discount);
  }

  function getUpgradeDiscountPct(state) {
    let mult = 1;
    const academies = countBuildingsById(state, 'academy');
    for (let i = 0; i < academies; i++) mult *= 0.75;
    if (hasRelic(state, 'upgrade_subsidy')) mult *= 0.7;
    for (let i = 0; i < state.activeBuffs.length; i++) {
      if (state.activeBuffs[i].stat === 'upgradeDiscount') {
        mult *= 1 - state.activeBuffs[i].pct / 100;
      }
    }
    return Math.min(0.65, 1 - mult);
  }

  function getBuildCost(state, buildingId) {
    const def = DATA.BUILDING_MAP[buildingId];
    let mult = 1 - getBuildDiscountPct(state);
    if (state.traitId === 'mineral' && def.tag === 'industry') mult *= 0.85;
    if (state.leaderId === 'sylvan' && def.tag === 'nature') mult *= 0.85;
    return {
      wood: Math.max(1, Math.round(def.cost.wood * mult)),
      ore: Math.max(1, Math.round(def.cost.ore * mult)),
      gold: Math.max(1, Math.round(def.cost.gold * mult)),
    };
  }

  function getUpgradeCost(state, building) {
    const def = DATA.BUILDING_MAP[building.id];
    const nextLv = building.level + 1;
    if (nextLv > 3) return null;
    const tierMult = DATA.LEVEL_UPGRADE_MULT[nextLv - 1];
    const disc = 1 - getUpgradeDiscountPct(state);
    return {
      wood: Math.max(2, Math.round(def.cost.wood * tierMult * disc)),
      ore: Math.max(2, Math.round(def.cost.ore * tierMult * disc)),
      gold: Math.max(2, Math.round(def.cost.gold * tierMult * disc)),
    };
  }

  function getBuildApCost(state, buildingId) {
    const def = DATA.BUILDING_MAP[buildingId];
    if (state.leaderId === 'engineer' && def.tag === 'industry' && !state.engineerFreeUsed) {
      return 0;
    }
    if (hasRelic(state, 'rapid_assembly') && def.tier === 1 && state.tier1FreeBuildsUsed < 2) {
      return 0;
    }
    return 1;
  }

  function getUpgradeApCost(state, buildingId) {
    const def = DATA.BUILDING_MAP[buildingId];
    if (state.leaderId === 'engineer' && def.tag === 'industry' && !state.engineerFreeUsed) {
      return 0;
    }
    return 1;
  }

  function canAfford(resources, cost) {
    return (
      resources.wood >= cost.wood &&
      resources.ore >= cost.ore &&
      resources.gold >= cost.gold
    );
  }

  function canPlaceBuildingOnTile(state, def, tile) {
    if (tile.building) return { ok: false, reason: 'すでに施設が建っています' };
    if (tile.terrain === 'core') return { ok: false, reason: '天球台座の上には建設できません' };
    if (tile.terrain === 'ruin') return { ok: false, reason: '先に遺跡を発掘してください' };
    if (def.maxCount && countBuildingsById(state, def.id) >= def.maxCount) {
      return { ok: false, reason: `この施設は島に最大${def.maxCount}基までです` };
    }
    if (def.placement === 'sea') {
      if (tile.terrain === 'sea') return { ok: true };
      if (hasRelic(state, 'amphibious_plan') && tile.terrain === 'plains') return { ok: true };
      return { ok: false, reason: '「海域」にのみ建設できます' };
    }
    if (def.placement === 'land') {
      if (tile.terrain !== 'sea') return { ok: true };
      return { ok: false, reason: '陸上にのみ建設できます' };
    }
    return { ok: true };
  }

  function drawBlueprint(state, rng, excludeIds) {
    const turn = state.turn;
    const aether = state.resources.aether;
    let w1 = 68, w2 = 28, w3 = 4;
    if (turn >= 3 || aether >= 40) {
      w1 = 48; w2 = 40; w3 = 12;
    }
    if (turn >= 7 || aether >= 150) {
      w1 = 30; w2 = 44; w3 = 26;
    }
    if (turn >= 12 || aether >= 350) {
      w1 = 22; w2 = 43; w3 = 35;
    }

    const seaCount = state.grid.flat().filter((t) => t.terrain === 'sea' && !t.building).length;
    const hasAmphib = hasRelic(state, 'amphibious_plan');

    const pool = DATA.BUILDINGS.filter((b) => {
      if (b.maxCount && countBuildingsById(state, b.id) >= b.maxCount) return false;
      if (b.placement === 'sea' && seaCount === 0 && !hasAmphib) return false;
      return true;
    });

    const filtered = pool.filter((b) => !excludeIds || excludeIds.indexOf(b.id) === -1);
    const candidates = filtered.length > 0 ? filtered : pool;

    const picked = rng.weightedPick(candidates, (b) => {
      let w = b.tier === 1 ? w1 : b.tier === 2 ? w2 : w3;
      // Slightly favor unlocked-feeling natural progression
      if (b.placement === 'sea' && seaCount <= 2 && !hasAmphib) w *= 0.55;
      return w;
    });
    return picked ? picked.id : DATA.BUILDINGS[0].id;
  }

  function rollMarket(state, rng, preserveLocked) {
    const size = getMarketSize(state);
    const nextMarket = [];
    const usedIds = [];
    if (preserveLocked && state.market) {
      for (let i = 0; i < state.market.length; i++) {
        if (state.market[i] && state.market[i].locked) {
          usedIds.push(state.market[i].id);
        }
      }
    }
    for (let i = 0; i < size; i++) {
      const existing = preserveLocked && state.market ? state.market[i] : null;
      if (existing && existing.locked) {
        nextMarket.push(existing);
      } else {
        const id = drawBlueprint(state, rng, usedIds);
        usedIds.push(id);
        nextMarket.push({
          uid: state.nextCardUid++,
          id,
          locked: false,
        });
      }
    }
    state.market = nextMarket;
  }

  function calculateIslandProduction(state) {
    const N = DATA.GRID_SIZE;
    const grid = state.grid;
    const corePos = getCorePos(grid);
    const starweaverBonus = state.leaderId === 'starweaver' ? 0.20 : 0;

    // Count global properties
    let totalNature = 0;
    let totalArcane = 0;
    let totalLv2Plus = 0;
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const b = grid[r][c].building;
        if (!b) continue;
        const def = DATA.BUILDING_MAP[b.id];
        if (def.tag === 'nature') totalNature++;
        if (def.tag === 'arcane') totalArcane++;
        if (b.level >= 2) totalLv2Plus++;
      }
    }

    const perTile = Array.from({ length: N }, () =>
      Array.from({ length: N }, () => ({
        wood: 0,
        ore: 0,
        gold: 0,
        aether: 0,
        breakdown: [],
        buffedBy: [],
        buffs: [],
      }))
    );

    // PASS 1: Base + Terrain + Scaling + Additive Auras
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const tile = grid[r][c];
        const cell = perTile[r][c];

        if (tile.terrain === 'core') {
          cell.wood = 2;
          cell.ore = 2;
          cell.gold = 2;
          cell.aether = 1;
          cell.breakdown.push({ label: '天球台座の基礎', value: '+2🪵 +2⛏️ +2🪙 +1⭐' });
          continue;
        }

        if (!tile.building) continue;

        const b = tile.building;
        const def = DATA.BUILDING_MAP[b.id];
        const lv = b.level;
        const lvMult = DATA.LEVEL_OUTPUT_MULT[lv - 1];
        const adj4 = getNeighbors(grid, r, c, DIRS_4);

        let w = def.base.wood * lvMult;
        let o = def.base.ore * lvMult;
        let g = def.base.gold * lvMult;
        let a = def.base.aether * lvMult;

        cell.breakdown.push({
          label: `基本 (Lv.${lv})`,
          value: formatResShort({ wood: w, ore: o, gold: g, aether: a }),
        });

        // Trait / Leader base bonuses
        if (state.traitId === 'lush' && def.tag === 'nature') {
          w += 1;
          cell.breakdown.push({ label: '特性: 豊穣の密林', value: '+1🪵' });
        }
        if (state.leaderId === 'sylvan' && def.tag === 'nature') {
          a += 1;
          cell.breakdown.push({ label: '指導者: 森の賢者', value: '+1⭐' });
        }

        // Building-specific Pass-1 effects
        if (b.id === 'lumber_camp') {
          const forests = adj4.filter((t) => t.terrain === 'forest').length;
          if (forests > 0) {
            const add = forests * (lv === 1 ? 2 : lv === 2 ? 3 : 5);
            w += add;
            cell.breakdown.push({ label: `隣接森林 (${forests})`, value: `+${add}🪵` });
          }
        } else if (b.id === 'herb_garden') {
          const cnt = adj4.filter((t) => t.terrain === 'sea' || (t.building && DATA.BUILDING_MAP[t.building.id].tag === 'nature')).length;
          if (cnt > 0) {
            const add = cnt * (lv === 1 ? 2 : lv === 2 ? 3 : 5);
            g += add;
            cell.breakdown.push({ label: `隣接自然・海 (${cnt})`, value: `+${add}🪙` });
          }
        } else if (b.id === 'worldtree_sapling') {
          if (b.growth > 0) {
            a += b.growth;
            cell.breakdown.push({ label: '成長蓄積', value: `+${b.growth}⭐` });
          }
        } else if (b.id === 'spirit_shrine') {
          const cnt = adj4.filter((t) => t.terrain === 'forest' || (t.building && DATA.BUILDING_MAP[t.building.id].tag === 'nature')).length;
          if (cnt > 0) {
            const add = cnt * (lv === 1 ? 2 : lv === 2 ? 3 : 5);
            a += add;
            cell.breakdown.push({ label: `隣接森林・自然 (${cnt})`, value: `+${add}⭐` });
          }
        } else if (b.id === 'elder_grove') {
          const add = totalNature * (lv === 1 ? 2 : lv === 2 ? 3 : 5);
          if (add > 0) {
            a += add;
            cell.breakdown.push({ label: `島の自然施設 (${totalNature})`, value: `+${add}⭐` });
          }
        } else if (b.id === 'quarry') {
          const ores = adj4.filter((t) => t.terrain === 'ore').length;
          if (ores > 0) {
            const add = ores * (lv === 1 ? 2 : lv === 2 ? 3 : 5);
            o += add;
            cell.breakdown.push({ label: `隣接鉱脈 (${ores})`, value: `+${add}⛏️` });
          }
        } else if (b.id === 'workshop') {
          const hasPartner = adj4.some((t) => t.building && (t.building.id === 'lumber_camp' || t.building.id === 'quarry'));
          if (hasPartner) {
            const add = lv === 1 ? 2 : lv === 2 ? 4 : 6;
            o += add;
            cell.breakdown.push({ label: '木こり/鉱山連携', value: `+${add}⛏️` });
          }
        } else if (b.id === 'gearworks') {
          let lineInd = 0;
          for (let i = 0; i < N; i++) {
            if (i !== c && grid[r][i].building && DATA.BUILDING_MAP[grid[r][i].building.id].tag === 'industry') lineInd++;
            if (i !== r && grid[i][c].building && DATA.BUILDING_MAP[grid[i][c].building.id].tag === 'industry') lineInd++;
          }
          if (lineInd > 0) {
            const add = lineInd * (lv === 1 ? 2 : lv === 2 ? 3 : 5);
            a += add;
            cell.breakdown.push({ label: `縦横工業連鎖 (${lineInd})`, value: `+${add}⭐` });
          }
        } else if (b.id === 'automaton_hub') {
          if (lv >= 2) {
            const extraA = lv === 2 ? 2.35 : 4.5;
            a += extraA;
            cell.breakdown.push({ label: `Lv.${lv} 出力強化`, value: `+${Math.round(extraA)}⭐` });
          }
        } else if (b.id === 'orbital_foundry') {
          const add = totalLv2Plus * (lv === 1 ? 3 : lv === 2 ? 4 : 6);
          if (add > 0) {
            a += add;
            cell.breakdown.push({ label: `島のLv2+施設 (${totalLv2Plus})`, value: `+${add}⭐` });
          }
        } else if (b.id === 'trade_port') {
          const landAdj = adj4.filter((t) => t.building && t.terrain !== 'sea').length;
          if (landAdj > 0) {
            const add = landAdj * (lv === 1 ? 3 : lv === 2 ? 5 : 7);
            g += add;
            cell.breakdown.push({ label: `隣接陸施設 (${landAdj})`, value: `+${add}🪙` });
          }
        } else if (b.id === 'market_stall') {
          const anyAdj = adj4.filter((t) => t.building).length;
          if (anyAdj > 0) {
            const add = anyAdj * (lv === 1 ? 2 : lv === 2 ? 3 : 5);
            g += add;
            cell.breakdown.push({ label: `隣接施設 (${anyAdj})`, value: `+${add}🪙` });
          }
        } else if (b.id === 'grand_bazaar') {
          const tagSet = new Set();
          adj4.forEach((t) => {
            if (t.building) tagSet.add(DATA.BUILDING_MAP[t.building.id].tag);
          });
          if (tagSet.size > 0) {
            const addG = tagSet.size * (lv === 1 ? 4 : lv === 2 ? 6 : 9);
            const addA = tagSet.size * (lv === 1 ? 2 : lv === 2 ? 3 : 4);
            g += addG;
            a += addA;
            cell.breakdown.push({ label: `隣接タグ多様性 (${tagSet.size}種)`, value: `+${addG}🪙 +${addA}⭐` });
          }
        } else if (b.id === 'alchemical_bank') {
          const cap = lv === 1 ? 35 : lv === 2 ? 55 : 80;
          const interest = Math.min(cap, Math.floor(state.resources.gold * 0.12));
          const bonusA = Math.floor(state.resources.gold / 25) * lv;
          if (interest > 0) {
            g += interest;
            cell.breakdown.push({ label: '12% 利子', value: `+${interest}🪙` });
          }
          if (bonusA > 0) {
            a += bonusA;
            cell.breakdown.push({ label: `所持金配当`, value: `+${bonusA}⭐` });
          }
        } else if (b.id === 'golden_lighthouse') {
          const per25 = lv === 1 ? 1 : lv === 2 ? 2 : 3;
          const bonusA = Math.floor(state.resources.gold / 25) * per25;
          if (bonusA > 0) {
            a += bonusA;
            cell.breakdown.push({ label: `所持金変換`, value: `+${bonusA}⭐` });
          }
        } else if (b.id === 'aether_extractor') {
          if (tile.terrain === 'crystal') {
            const add = lv === 1 ? 2 : lv === 2 ? 4 : 6;
            a += add;
            cell.breakdown.push({ label: '水晶泉ボーナス', value: `+${add}⭐` });
          }
          if (adj4.some((t) => t.terrain === 'core')) {
            const add = lv === 1 ? 2 : lv === 2 ? 3 : 5;
            a += add;
            cell.breakdown.push({ label: '天球台座隣接', value: `+${add}⭐` });
          }
        } else if (b.id === 'crystal_well') {
          const cnt = adj4.filter((t) => t.terrain === 'crystal' || (t.building && DATA.BUILDING_MAP[t.building.id].tag === 'arcane')).length;
          if (cnt > 0) {
            const add = cnt * (lv === 1 ? 1 : lv === 2 ? 2 : 3);
            a += add;
            cell.breakdown.push({ label: `隣接水晶・秘術 (${cnt})`, value: `+${add}⭐` });
          }
        } else if (b.id === 'observatory') {
          const add = totalArcane * (lv === 1 ? 1 : lv === 2 ? 2 : 3);
          if (add > 0) {
            a += add;
            cell.breakdown.push({ label: `島の秘術施設 (${totalArcane})`, value: `+${add}⭐` });
          }
        } else if (b.id === 'astral_cathedral') {
          const perRelic = lv === 1 ? 3 : lv === 2 ? 5 : 8;
          const add = state.relics.length * perRelic;
          if (add > 0) {
            a += add;
            cell.breakdown.push({ label: `所持レリック (${state.relics.length})`, value: `+${add}⭐` });
          }
        }

        // Terrain & Relic flat bonuses
        if (tile.terrain === 'crystal' && state.traitId === 'starfall') {
          a += 2;
          cell.breakdown.push({ label: '特性: 星降る環礁', value: '+2⭐' });
        }
        if (tile.terrain === 'forest' && hasRelic(state, 'lumber_boom')) {
          w += 3;
          a += 2;
          cell.breakdown.push({ label: 'レリック: 大森林の恵み', value: '+3🪵 +2⭐' });
        }
        if (tile.terrain === 'ore' && hasRelic(state, 'deep_vein')) {
          o += 3;
          a += 3;
          cell.breakdown.push({ label: 'レリック: 深層鉱脈', value: '+3⛏️ +3⭐' });
        }
        if (tile.terrain === 'sanctuary' && hasRelic(state, 'sanctuary_blessing')) {
          a += 10;
          cell.breakdown.push({ label: 'レリック: 聖域の祝福', value: '+10⭐' });
        }
        if (state.traitId === 'fertile_core' && manhattan(r, c, corePos.r, corePos.c) === 1) {
          w += 2;
          o += 2;
          cell.breakdown.push({ label: '特性: 共鳴する大地', value: '+2🪵 +2⛏️' });
        }

        // Additive auras from neighbors (steam_forge, town_square)
        for (let i = 0; i < adj4.length; i++) {
          const nb = adj4[i];
          if (!nb.building) continue;
          const nDef = DATA.BUILDING_MAP[nb.building.id];
          const nLv = nb.building.level;

          if (nb.building.id === 'steam_forge' && def.tag === 'industry') {
            const boost = nLv === 1 ? 2 : nLv === 2 ? 3 : 5;
            let applied = [];
            if (w > 0) { w += boost; applied.push(`+${boost}🪵`); }
            if (o > 0) { o += boost; applied.push(`+${boost}⛏️`); }
            if (g > 0) { g += boost; applied.push(`+${boost}🪙`); }
            if (a > 0) { a += boost; applied.push(`+${boost}⭐`); }
            if (applied.length > 0) {
              cell.breakdown.push({ label: '蒸気鍛冶場オーラ', value: applied.join(' ') });
              cell.buffedBy.push({ r: nb.r, c: nb.c });
              perTile[nb.r][nb.c].buffs.push({ r, c });
            }
          }

          if (nb.building.id === 'town_square' && (w > 0 || o > 0 || g > 0 || a > 0)) {
            const boost = nLv === 1 ? 1 : nLv === 2 ? 2 : 3;
            w += boost;
            o += boost;
            g += boost;
            a += boost;
            cell.breakdown.push({ label: '開拓者広場オーラ', value: `+${boost}全` });
            cell.buffedBy.push({ r: nb.r, c: nb.c });
            perTile[nb.r][nb.c].buffs.push({ r, c });
          }
        }

        cell.wood = w;
        cell.ore = o;
        cell.gold = g;
        cell.aether = a;
      }
    }

    // PASS 2: Multiplicative Auras
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const tile = grid[r][c];
        if (!tile.building) continue;
        const b = tile.building;
        const def = DATA.BUILDING_MAP[b.id];
        const cell = perTile[r][c];
        const adj4 = getNeighbors(grid, r, c, DIRS_4);
        const adj8 = getNeighbors(grid, r, c, DIRS_8);

        let allPct = 0;
        let goldPct = 0;
        let aetherPct = 0;

        // Bio Dome (+40/65/95% to adj Nature)
        for (let i = 0; i < adj4.length; i++) {
          const nb = adj4[i];
          if (nb.building && nb.building.id === 'bio_dome' && def.tag === 'nature') {
            const nLv = nb.building.level;
            const pct = (nLv === 1 ? 0.40 : nLv === 2 ? 0.65 : 0.95) + starweaverBonus;
            allPct += pct;
            cell.breakdown.push({ label: '生命の温室オーラ', value: `+${Math.round(pct * 100)}%` });
            cell.buffedBy.push({ r: nb.r, c: nb.c });
            perTile[nb.r][nb.c].buffs.push({ r, c });
          }
        }

        // Resonance Prism (+50/80/120% to adj or 8-neighbors non-Prism)
        if (b.id !== 'resonance_prism') {
          const prismNeighbors = hasRelic(state, 'mirror_crystal') ? adj8 : adj4;
          for (let i = 0; i < prismNeighbors.length; i++) {
            const nb = prismNeighbors[i];
            if (nb.building && nb.building.id === 'resonance_prism') {
              const nLv = nb.building.level;
              const pct = (nLv === 1 ? 0.50 : nLv === 2 ? 0.80 : 1.20) + starweaverBonus;
              allPct += pct;
              cell.breakdown.push({ label: '共鳴プリズム', value: `+${Math.round(pct * 100)}%` });
              cell.buffedBy.push({ r: nb.r, c: nb.c });
              perTile[nb.r][nb.c].buffs.push({ r, c });
            }
          }
        }

        // Tidal Dynamo (+35/55/80% to adj Land)
        if (tile.terrain !== 'sea') {
          for (let i = 0; i < adj4.length; i++) {
            const nb = adj4[i];
            if (nb.building && nb.building.id === 'tidal_dynamo') {
              const nLv = nb.building.level;
              const pct = (nLv === 1 ? 0.35 : nLv === 2 ? 0.55 : 0.80) + starweaverBonus;
              allPct += pct;
              cell.breakdown.push({ label: '潮力発電所オーラ', value: `+${Math.round(pct * 100)}%` });
              cell.buffedBy.push({ r: nb.r, c: nb.c });
              perTile[nb.r][nb.c].buffs.push({ r, c });
            }
          }
        }

        // Sanctuary terrain aura
        for (let i = 0; i < adj4.length; i++) {
          const nb = adj4[i];
          if (nb.terrain === 'sanctuary') {
            const baseSanc = hasRelic(state, 'sanctuary_blessing') ? 0.80 : 0.40;
            const pct = baseSanc + starweaverBonus;
            allPct += pct;
            cell.breakdown.push({ label: '聖域オーラ', value: `+${Math.round(pct * 100)}%` });
            cell.buffedBy.push({ r: nb.r, c: nb.c });
          }
        }

        // Astrolabe Core aura (aetherPct)
        const distToCore = manhattan(r, c, corePos.r, corePos.c);
        const coreRange = hasRelic(state, 'core_resonance') ? 2 : 1;
        if (distToCore > 0 && distToCore <= coreRange) {
          let pct = state.traitId === 'fertile_core' ? 0.50 : 0.30;
          if (hasRelic(state, 'core_resonance')) pct += 0.25;
          pct += starweaverBonus;
          aetherPct += pct;
          cell.breakdown.push({ label: '天球台座オーラ', value: `+${Math.round(pct * 100)}%⭐` });
          cell.buffedBy.push({ r: corePos.r, c: corePos.c });
        }

        // Amphibious plan (Land adj to Sea)
        if (hasRelic(state, 'amphibious_plan') && tile.terrain !== 'sea') {
          if (adj4.some((t) => t.terrain === 'sea')) {
            allPct += 0.30;
            cell.breakdown.push({ label: '海上都市計画', value: '+30%' });
          }
        }

        // Harmonic convergence (3+ distinct tags orthogonal)
        if (hasRelic(state, 'harmonic_convergence')) {
          const tagSet = new Set();
          adj4.forEach((t) => {
            if (t.building) tagSet.add(DATA.BUILDING_MAP[t.building.id].tag);
          });
          if (tagSet.size >= 3) {
            allPct += 0.75;
            cell.breakdown.push({ label: '万象の調和 (3種+)', value: '+75%' });
          }
        }

        // Crystal Bloom
        if (hasRelic(state, 'crystal_bloom') && tile.terrain === 'crystal') {
          allPct += 0.35;
          cell.breakdown.push({ label: '水晶の開花', value: '+35%' });
        }

        // Arcane Echo
        if (hasRelic(state, 'arcane_echo') && def.tag === 'arcane') {
          aetherPct += 0.30;
          cell.breakdown.push({ label: '秘術の残響', value: '+30%⭐' });
        }

        // Starlight Lens
        if (hasRelic(state, 'starlight_lens') && def.tier === 3) {
          aetherPct += 0.45;
          cell.breakdown.push({ label: '星光のレンズ', value: '+45%⭐' });
        }

        // Golden Sea trait & Captain leader
        if (state.traitId === 'golden_sea' && def.tag === 'trade') {
          goldPct += 0.25;
          cell.breakdown.push({ label: '特性: 黄金航路', value: '+25%🪙' });
        }
        if (state.leaderId === 'captain' && def.tag === 'trade') {
          goldPct += 0.30;
          cell.breakdown.push({ label: '指導者: 船長', value: '+30%🪙' });
        }

        // Temporary Event Buffs
        for (let i = 0; i < state.activeBuffs.length; i++) {
          const bf = state.activeBuffs[i];
          if (bf.stat === 'allOutput') {
            allPct += bf.pct / 100;
            cell.breakdown.push({ label: bf.label, value: `+${bf.pct}%` });
          } else if (bf.stat === 'aether') {
            aetherPct += bf.pct / 100;
            cell.breakdown.push({ label: bf.label, value: `+${bf.pct}%⭐` });
          } else if (bf.stat === 'tradeGold' && def.tag === 'trade') {
            goldPct += bf.pct / 100;
            cell.breakdown.push({ label: bf.label, value: `+${bf.pct}%🪙` });
          } else if (bf.stat === 'arcaneAether' && def.tag === 'arcane') {
            aetherPct += bf.pct / 100;
            cell.breakdown.push({ label: bf.label, value: `+${bf.pct}%⭐` });
          }
        }

        // Aether Spire multiplicative self-buff
        let spireMult = 1;
        if (b.id === 'aether_spire') {
          const factor = b.level === 1 ? 1.3 : b.level === 2 ? 1.4 : 1.5;
          const cnt = adj4.filter((t) => t.terrain === 'crystal' || (t.building && DATA.BUILDING_MAP[t.building.id].tag === 'arcane')).length;
          if (cnt > 0) {
            spireMult = Math.pow(factor, cnt);
            cell.breakdown.push({ label: `マナ増幅 (${cnt}隣接)`, value: `×${spireMult.toFixed(2)}⭐` });
          }
        }

        cell.wood = Math.round(cell.wood * (1 + allPct));
        cell.ore = Math.round(cell.ore * (1 + allPct));
        cell.gold = Math.round(cell.gold * (1 + allPct + goldPct));
        cell.aether = Math.round(cell.aether * (1 + allPct + aetherPct) * spireMult);
      }
    }

    // PASS 3: Chrono Spire Copy / Re-trigger
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        const tile = grid[r][c];
        if (!tile.building || tile.building.id !== 'chrono_spire') continue;
        const lv = tile.building.level;
        const cell = perTile[r][c];
        const adj4 = getNeighbors(grid, r, c, DIRS_4);
        const candidates = adj4
          .filter((nb) => nb.building && nb.building.id !== 'chrono_spire' && perTile[nb.r][nb.c].aether > 0)
          .map((nb) => ({
            r: nb.r,
            c: nb.c,
            name: DATA.BUILDING_MAP[nb.building.id].shortName,
            aether: perTile[nb.r][nb.c].aether,
          }))
          .sort((a, b) => b.aether - a.aether)
          .slice(0, lv);

        for (let i = 0; i < candidates.length; i++) {
          cell.aether += candidates[i].aether;
          cell.breakdown.push({
            label: `時空複製 (${candidates[i].name})`,
            value: `+${candidates[i].aether}⭐`,
          });
          cell.buffedBy.push({ r: candidates[i].r, c: candidates[i].c });
        }
      }
    }

    // PASS 4: Totals + Island-wide Relic Bonuses
    const total = { wood: 0, ore: 0, gold: 0, aether: 0 };
    for (let r = 0; r < N; r++) {
      for (let c = 0; c < N; c++) {
        total.wood += perTile[r][c].wood;
        total.ore += perTile[r][c].ore;
        total.gold += perTile[r][c].gold;
        total.aether += perTile[r][c].aether;
      }
    }

    const globalBonuses = [];
    if (hasRelic(state, 'golden_alchemy')) {
      const bonus = Math.floor(total.gold / 10) * 2;
      if (bonus > 0) {
        total.aether += bonus;
        globalBonuses.push({ label: '黄金の錬金術', value: `+${bonus}⭐` });
      }
    }
    if (hasRelic(state, 'guild_dividend')) {
      const bonus = Math.floor(state.resources.wood / 15) + Math.floor(state.resources.ore / 15);
      if (bonus > 0) {
        total.aether += bonus;
        globalBonuses.push({ label: 'ギルド配当金', value: `+${bonus}⭐` });
      }
    }

    return { total, perTile, globalBonuses };
  }

  function formatResShort(r) {
    const parts = [];
    if (r.wood) parts.push(`+${Math.round(r.wood)}🪵`);
    if (r.ore) parts.push(`+${Math.round(r.ore)}⛏️`);
    if (r.gold) parts.push(`+${Math.round(r.gold)}🪙`);
    if (r.aether) parts.push(`+${Math.round(r.aether)}⭐`);
    return parts.join(' ') || '0';
  }

  function cloneStateForCalc(state) {
    const N = DATA.GRID_SIZE;
    const grid = new Array(N);
    for (let r = 0; r < N; r++) {
      const row = new Array(N);
      for (let c = 0; c < N; c++) {
        const t = state.grid[r][c];
        row[c] = {
          r: t.r,
          c: t.c,
          terrain: t.terrain,
          building: t.building ? { ...t.building } : null,
        };
      }
      grid[r] = row;
    }
    return {
      grid,
      traitId: state.traitId,
      leaderId: state.leaderId,
      relics: state.relics,
      activeBuffs: state.activeBuffs,
      resources: state.resources,
    };
  }

  function previewPlacement(state, buildingId, r, c) {
    const tile = state.grid[r][c];
    const def = DATA.BUILDING_MAP[buildingId];
    const check = canPlaceBuildingOnTile(state, def, tile);
    const cost = getBuildCost(state, buildingId);
    const apCost = getBuildApCost(state, buildingId);
    if (!check.ok) {
      return { valid: false, reason: check.reason, cost, apCost };
    }
    if (!canAfford(state.resources, cost)) {
      return { valid: false, reason: '資源が不足しています', cost, apCost };
    }
    if (state.ap < apCost) {
      return { valid: false, reason: '行動力 ⚡ が不足しています', cost, apCost };
    }

    const before = calculateIslandProduction(state);
    const simState = cloneStateForCalc(state);
    simState.grid[r][c].building = {
      id: buildingId,
      level: 1,
      growth: 0,
      totalProduced: 0,
      builtTurn: state.turn,
    };
    const after = calculateIslandProduction(simState);

    return {
      valid: true,
      cost,
      apCost,
      delta: {
        wood: after.total.wood - before.total.wood,
        ore: after.total.ore - before.total.ore,
        gold: after.total.gold - before.total.gold,
        aether: after.total.aether - before.total.aether,
      },
      tileOutput: after.perTile[r][c],
      affectedNeighbors: after.perTile[r][c].buffs.concat(after.perTile[r][c].buffedBy),
    };
  }

  function getUpgradeEffectSummary(state, building) {
    const def = DATA.BUILDING_MAP[building.id];
    const nextLv = building.level + 1;
    if (nextLv > 3) return [];

    const notes = [];
    const starweaverPts = state.leaderId === 'starweaver' ? 20 : 0;
    const isLv2 = nextLv === 2;

    switch (building.id) {
      case 'lumber_camp':
        notes.push(isLv2 ? '隣接森林ごと +2→+3🪵' : '隣接森林ごと +3→+5🪵');
        break;
      case 'herb_garden':
        notes.push(isLv2 ? '隣接自然・海ごと +2→+3🪙' : '隣接自然・海ごと +3→+5🪙');
        break;
      case 'worldtree_sapling': {
        const gm = hasRelic(state, 'growth_fertilizer') ? 2 : 1;
        notes.push(`毎ターン成長 +${building.level * gm}→+${nextLv * gm}⭐/T`);
        break;
      }
      case 'spirit_shrine':
        notes.push(isLv2 ? '隣接森林・自然ごと +2→+3⭐' : '隣接森林・自然ごと +3→+5⭐');
        break;
      case 'bio_dome':
        notes.push(
          isLv2
            ? `隣接自然オーラ +${40 + starweaverPts}%→+${65 + starweaverPts}%`
            : `隣接自然オーラ +${65 + starweaverPts}%→+${95 + starweaverPts}%`
        );
        break;
      case 'elder_grove':
        notes.push(isLv2 ? '島全体の自然ごと +2→+3⭐' : '島全体の自然ごと +3→+5⭐');
        break;
      case 'quarry':
        notes.push(isLv2 ? '隣接鉱脈ごと +2→+3⛏️' : '隣接鉱脈ごと +3→+5⛏️');
        break;
      case 'workshop':
        notes.push(isLv2 ? '木こり/鉱山連携 +2→+4⛏️' : '木こり/鉱山連携 +4→+6⛏️');
        break;
      case 'steam_forge':
        notes.push(isLv2 ? '隣接工業バフ +2→+3' : '隣接工業バフ +3→+5');
        break;
      case 'gearworks':
        notes.push(isLv2 ? '縦横ライン工業ごと +2→+3⭐' : '縦横ライン工業ごと +3→+5⭐');
        break;
      case 'automaton_hub':
        if (isLv2) notes.push('出力強化 (+2⭐追加)');
        else notes.push('最大行動力 +1⚡→+2⚡ (+1⚡即回復)');
        break;
      case 'orbital_foundry':
        notes.push(isLv2 ? 'Lv2+施設ごと +3→+4⭐' : 'Lv2+施設ごと +4→+6⭐');
        break;
      case 'trade_port':
        notes.push(isLv2 ? '隣接陸施設ごと +3→+5🪙' : '隣接陸施設ごと +5→+7🪙');
        break;
      case 'market_stall':
        notes.push(isLv2 ? '隣接施設ごと +2→+3🪙' : '隣接施設ごと +3→+5🪙');
        break;
      case 'grand_bazaar':
        notes.push(isLv2 ? '隣接タグごと +4🪙+2⭐ → +6🪙+3⭐' : '隣接タグごと +6🪙+3⭐ → +9🪙+4⭐');
        break;
      case 'alchemical_bank':
        notes.push(isLv2 ? '利子上限 35→55🪙 / 配当×1→×2' : '利子上限 55→80🪙 / 配当×2→×3');
        break;
      case 'golden_lighthouse':
        notes.push(isLv2 ? '所持25🪙ごと +1→+2⭐' : '所持25🪙ごと +2→+3⭐');
        break;
      case 'aether_extractor':
        notes.push(isLv2 ? '水晶泉 +2→+4⭐ / 台座隣接 +2→+3⭐' : '水晶泉 +4→+6⭐ / 台座隣接 +3→+5⭐');
        break;
      case 'crystal_well':
        notes.push(isLv2 ? '隣接水晶・秘術ごと +1→+2⭐' : '隣接水晶・秘術ごと +2→+3⭐');
        break;
      case 'resonance_prism':
        notes.push(
          isLv2
            ? `隣接オーラ +${50 + starweaverPts}%→+${80 + starweaverPts}%`
            : `隣接オーラ +${80 + starweaverPts}%→+${120 + starweaverPts}%`
        );
        break;
      case 'observatory':
        notes.push(isLv2 ? '島全体の秘術ごと +1→+2⭐' : '島全体の秘術ごと +2→+3⭐');
        break;
      case 'aether_spire':
        notes.push(isLv2 ? '隣接乗算 ×1.3→×1.4' : '隣接乗算 ×1.4→×1.5');
        break;
      case 'chrono_spire':
        notes.push(isLv2 ? '時空複製 1軒→2軒' : '時空複製 2軒→3軒');
        break;
      case 'town_square':
        notes.push(isLv2 ? '隣接全資源バフ +1→+2' : '隣接全資源バフ +2→+3');
        break;
      case 'tidal_dynamo':
        notes.push(
          isLv2
            ? `隣接陸地オーラ +${35 + starweaverPts}%→+${55 + starweaverPts}%`
            : `隣接陸地オーラ +${55 + starweaverPts}%→+${80 + starweaverPts}%`
        );
        break;
      case 'academy':
      case 'architect_guild':
        notes.push(isLv2 ? '基本産出 ×1.0→×1.65' : '基本産出 ×1.65→×2.5');
        break;
      case 'astral_cathedral':
        notes.push(isLv2 ? 'レリックごと +3→+5⭐' : 'レリックごと +5→+8⭐');
        break;
      default:
        break;
    }

    if (nextLv === 3 && hasRelic(state, 'masterwork_blueprint')) {
      notes.push('📜 巨匠の設計図: 即座に +45⭐ & +1⚡');
    }
    if (hasRelic(state, 'overclock_turbine') && def.tag === 'industry' && !state.overclockUsedThisTurn) {
      notes.push('⚡ 過負荷タービン: 強化直後に1回追加生産');
    }

    return notes;
  }

  function previewUpgrade(state, r, c) {
    const tile = state.grid[r][c];
    if (!tile.building) return { valid: false, reason: '施設がありません' };
    if (tile.building.level >= 3) return { valid: false, reason: '最大レベル (Lv.3) です' };

    const cost = getUpgradeCost(state, tile.building);
    const apCost = getUpgradeApCost(state, tile.building.id);
    let valid = true;
    let reason = '';
    if (!canAfford(state.resources, cost)) {
      valid = false;
      reason = '資源が不足しています';
    } else if (state.ap < apCost) {
      valid = false;
      reason = '行動力 ⚡ が不足しています';
    }

    const before = calculateIslandProduction(state);
    const simState = cloneStateForCalc(state);
    simState.grid[r][c].building.level += 1;
    const after = calculateIslandProduction(simState);

    const affectedNeighbors = [];
    for (let nr = 0; nr < DATA.GRID_SIZE; nr++) {
      for (let nc = 0; nc < DATA.GRID_SIZE; nc++) {
        if (nr === r && nc === c) continue;
        const bCell = before.perTile[nr][nc];
        const aCell = after.perTile[nr][nc];
        if (
          aCell.wood !== bCell.wood ||
          aCell.ore !== bCell.ore ||
          aCell.gold !== bCell.gold ||
          aCell.aether !== bCell.aether
        ) {
          affectedNeighbors.push({ r: nr, c: nc });
        }
      }
    }

    const apDelta = tile.building.id === 'automaton_hub' && tile.building.level === 2 ? 1 : 0;

    return {
      valid,
      reason,
      cost,
      apCost,
      nextLevel: tile.building.level + 1,
      delta: {
        wood: after.total.wood - before.total.wood,
        ore: after.total.ore - before.total.ore,
        gold: after.total.gold - before.total.gold,
        aether: after.total.aether - before.total.aether,
      },
      apDelta,
      rippleCount: affectedNeighbors.length,
      affectedNeighbors,
      notes: getUpgradeEffectSummary(state, tile.building),
    };
  }

  function pushUndo(state) {
    const snapshot = cloneDeep(state);
    snapshot.undoStack = [];
    state.undoStack.push(snapshot);
    if (state.undoStack.length > 25) state.undoStack.shift();
  }

  function clearUndo(state) {
    state.undoStack = [];
  }

  function undo(state) {
    if (!state.undoStack || state.undoStack.length === 0) {
      return { ok: false, reason: '戻せる操作がありません' };
    }
    const prev = state.undoStack.pop();
    prev.undoStack = state.undoStack;
    Object.keys(state).forEach((k) => delete state[k]);
    Object.assign(state, prev);
    return { ok: true };
  }

  function checkSurgeAndMilestones(state, logs) {
    let surgeTriggered = 0;
    // Stardust Surge relic: every 100 aether threshold
    if (hasRelic(state, 'stardust_surge')) {
      const hundreds = Math.floor(state.resources.aether / 100);
      while (state.surgeHundredsClaimed < hundreds) {
        state.surgeHundredsClaimed++;
        surgeTriggered++;
        state.ap += 1;
        state.resources.wood += 12;
        state.resources.ore += 12;
        state.resources.gold += 15;
        logs.unshift(`☄️ 星屑の奔流発動！ +1⚡ +12🪵 +12⛏️ +15🪙`);
      }
    }

    // Milestones: 100, 400, 1000
    for (let i = 0; i < DATA.MILESTONES.length; i++) {
      const m = DATA.MILESTONES[i];
      if (!state.milestonesClaimed[m] && state.resources.aether >= m) {
        state.milestonesClaimed[m] = true;
        queueRelicDraft(state, `天球目標 ${m}⭐ 達成！`);
        logs.unshift(`🏆 目標 ${m}⭐ 達成！レリックを獲得できます。`);
      }
    }
    return surgeTriggered;
  }

  function queueModal(state, modal) {
    if (!state.pendingModal) {
      state.pendingModal = modal;
    } else {
      state.modalQueue.push(modal);
    }
  }

  function advanceModalQueue(state) {
    if (state.modalQueue.length > 0) {
      state.pendingModal = state.modalQueue.shift();
    } else {
      state.pendingModal = null;
    }
  }

  function queueRelicDraft(state, reason) {
    const rng = RNG.fromState(state.rngState);
    const available = DATA.RELICS.filter((r) => state.relics.indexOf(r.id) === -1);
    if (available.length === 0) {
      // Fallback if all relics owned
      state.resources.aether += 40;
      return false;
    }
    const choices = rng.shuffle(available).slice(0, 3);
    state.rngState = rng.getState();
    queueModal(state, {
      type: 'relic',
      reason: reason || 'レリック発見！',
      choices: choices.map((c) => c.id),
    });
    return true;
  }

  function applyRelicImmediate(state, relicId) {
    const rng = RNG.fromState(state.rngState);
    if (relicId === 'royal_charter') {
      state.maxAp = getMaxAp(state);
      state.ap += 1;
    } else if (relicId === 'crystal_bloom') {
      const plains = [];
      for (let r = 0; r < DATA.GRID_SIZE; r++) {
        for (let c = 0; c < DATA.GRID_SIZE; c++) {
          if (state.grid[r][c].terrain === 'plains') plains.push(state.grid[r][c]);
        }
      }
      const picked = rng.shuffle(plains).slice(0, 2);
      picked.forEach((t) => { t.terrain = 'crystal'; });
    } else if (relicId === 'twin_blueprint') {
      const currentSize = state.market.length;
      const targetSize = getMarketSize(state);
      const used = state.market.map((m) => m.id);
      for (let i = currentSize; i < targetSize; i++) {
        const id = drawBlueprint(state, rng, used);
        used.push(id);
        state.market.push({ uid: state.nextCardUid++, id, locked: false });
      }
    } else if (relicId === 'transmutation_stone') {
      state.transmutesLeft += 1;
    } else if (relicId === 'stardust_surge') {
      state.surgeHundredsClaimed = Math.floor(state.resources.aether / 100);
    }
    state.rngState = rng.getState();
  }

  function createNewGame(seedInput) {
    const seed = (seedInput && String(seedInput).trim().toUpperCase()) || RNG.generateSeed();
    const rng = RNG.createRNG(seed);
    const trait = rng.pick(DATA.ISLAND_TRAITS);
    const grid = generateMap(rng, trait.id);
    const leaderChoices = rng.shuffle(DATA.LEADERS).slice(0, 3).map((l) => l.id);

    const state = {
      seed,
      turn: 1,
      status: 'drafting',
      traitId: trait.id,
      leaderId: null,
      ap: 2,
      maxAp: 2,
      carriedAp: 0,
      resources: { wood: 14, ore: 10, gold: 24, aether: 0 },
      peakAether: 0,
      aetherHistory: [0],
      grid,
      relics: [],
      market: [],
      nextCardUid: 1,
      freeRerollsLeft: 1,
      paidRerollsThisTurn: 0,
      tier1FreeBuildsUsed: 0,
      engineerFreeUsed: false,
      transmutesLeft: 1,
      milestonesClaimed: DATA.MILESTONES.reduce((acc, m) => { acc[m] = false; return acc; }, {}),
      surgeHundredsClaimed: 0,
      activeBuffs: [],
      pendingModal: {
        type: 'leader',
        choices: leaderChoices,
      },
      modalQueue: [],
      clearSnapshot: null,
      overdriveTurnsLeft: 0,
      logs: [`新天地「${trait.name}」を発見しました (シード: ${seed})`],
      undoStack: [],
      rngState: rng.getState(),
    };

    const marketRng = RNG.fromState(state.rngState);
    rollMarket(state, marketRng, false);
    state.rngState = marketRng.getState();

    return state;
  }

  function pickLeader(state, leaderId) {
    if (!state.pendingModal || state.pendingModal.type !== 'leader') {
      return { ok: false, reason: '指導者選択中ではありません' };
    }
    const leader = DATA.LEADER_MAP[leaderId];
    if (!leader) return { ok: false, reason: '不正な指導者IDです' };

    state.leaderId = leaderId;
    state.resources.wood += leader.startBonus.wood;
    state.resources.ore += leader.startBonus.ore;
    state.resources.gold += leader.startBonus.gold;
    state.resources.aether += leader.startBonus.aether;
    state.maxAp = getMaxAp(state);
    state.ap = state.maxAp;
    state.freeRerollsLeft = getFreeRerollsPerTurn(state);
    state.status = 'playing';
    advanceModalQueue(state);

    if (leaderId === 'archaeologist') {
      const rng = RNG.fromState(state.rngState);
      const relic = rng.pick(DATA.RELICS);
      state.rngState = rng.getState();
      state.relics.push(relic.id);
      applyRelicImmediate(state, relic.id);
      state.logs.unshift(`🤠 古代発掘家の効果で「${relic.name}」を獲得！`);
    }

    state.logs.unshift(`${leader.icon} 指導者「${leader.name}」を選出しました。`);
    clearUndo(state);
    return { ok: true };
  }

  function pickRelic(state, relicId) {
    if (!state.pendingModal || state.pendingModal.type !== 'relic') {
      return { ok: false, reason: 'レリック選択中ではありません' };
    }
    if (state.pendingModal.choices.indexOf(relicId) === -1) {
      return { ok: false, reason: '選択肢にないレリックです' };
    }
    const relic = DATA.RELIC_MAP[relicId];
    state.relics.push(relicId);
    applyRelicImmediate(state, relicId);
    state.logs.unshift(`${relic.icon} レリック「${relic.name}」を獲得！`);
    advanceModalQueue(state);
    clearUndo(state);
    return { ok: true };
  }

  function pickEventOption(state, optionId) {
    if (!state.pendingModal || state.pendingModal.type !== 'event') {
      return { ok: false, reason: 'イベント中ではありません' };
    }
    const ev = DATA.EVENTS.find((e) => e.id === state.pendingModal.eventId);
    if (!ev) return { ok: false, reason: 'イベントが見つかりません' };
    const opt = ev.options.find((o) => o.id === optionId);
    if (!opt) return { ok: false, reason: '選択肢が見つかりません' };

    const rng = RNG.fromState(state.rngState);
    let summary = `${ev.icon} ${ev.title}:「${opt.label}」`;

    if (opt.kind === 'aether') {
      state.resources.aether += opt.amount;
    } else if (opt.kind === 'gold') {
      state.resources.gold += opt.amount;
    } else if (opt.kind === 'bundle') {
      state.resources.wood += opt.wood || 0;
      state.resources.ore += opt.ore || 0;
      state.resources.gold += opt.gold || 0;
    } else if (opt.kind === 'bundle_aether') {
      state.resources.wood += opt.wood || 0;
      state.resources.ore += opt.ore || 0;
      state.resources.gold += opt.gold || 0;
      state.resources.aether += opt.aether || 0;
    } else if (opt.kind === 'ap_and_res') {
      state.ap += opt.ap;
      state.resources.wood += opt.wood;
      state.resources.ore += opt.ore;
    } else if (opt.kind === 'ap_and_aether') {
      state.ap += opt.ap;
      state.resources.aether += opt.aether;
    } else if (opt.kind === 'aether_and_reroll') {
      state.resources.aether += opt.aether;
      state.freeRerollsLeft += opt.rerolls;
    } else if (opt.kind === 'ap_reroll_aether') {
      state.ap += opt.ap;
      state.freeRerollsLeft += opt.rerolls;
      state.resources.aether += opt.aether;
    } else if (opt.kind === 'buff') {
      state.activeBuffs.push(cloneDeep(opt.buff));
    } else if (opt.kind === 'crystal_and_aether') {
      const plains = [];
      for (let r = 0; r < DATA.GRID_SIZE; r++) {
        for (let c = 0; c < DATA.GRID_SIZE; c++) {
          if (state.grid[r][c].terrain === 'plains' && !state.grid[r][c].building) {
            plains.push(state.grid[r][c]);
          }
        }
      }
      if (plains.length > 0) {
        const t = rng.pick(plains);
        t.terrain = 'crystal';
      }
      state.resources.aether += opt.amount;
    } else if (opt.kind === 'spawn_crystals') {
      const plains = [];
      for (let r = 0; r < DATA.GRID_SIZE; r++) {
        for (let c = 0; c < DATA.GRID_SIZE; c++) {
          if (state.grid[r][c].terrain === 'plains' && !state.grid[r][c].building) {
            plains.push(state.grid[r][c]);
          }
        }
      }
      rng.shuffle(plains).slice(0, opt.count).forEach((t) => { t.terrain = 'crystal'; });
    } else if (opt.kind === 'free_upgrade') {
      const upgradable = [];
      for (let r = 0; r < DATA.GRID_SIZE; r++) {
        for (let c = 0; c < DATA.GRID_SIZE; c++) {
          const b = state.grid[r][c].building;
          if (b && b.level < 3) upgradable.push(state.grid[r][c]);
        }
      }
      if (upgradable.length > 0) {
        const t = rng.pick(upgradable);
        t.building.level += 1;
        state.maxAp = getMaxAp(state);
        summary += ` (${DATA.BUILDING_MAP[t.building.id].shortName} → Lv.${t.building.level})`;
      } else {
        state.resources.aether += 25;
      }
    } else if (opt.kind === 'trigger_tag' || opt.kind === 'trigger_tags') {
      const tags = opt.tags || [opt.tag];
      const prod = calculateIslandProduction(state);
      let triggered = 0;
      for (let r = 0; r < DATA.GRID_SIZE; r++) {
        for (let c = 0; c < DATA.GRID_SIZE; c++) {
          const b = state.grid[r][c].building;
          if (b && tags.indexOf(DATA.BUILDING_MAP[b.id].tag) !== -1) {
            const cell = prod.perTile[r][c];
            state.resources.wood += cell.wood;
            state.resources.ore += cell.ore;
            state.resources.gold += cell.gold;
            state.resources.aether += cell.aether;
            b.totalProduced += cell.aether;
            triggered++;
          }
        }
      }
      if (triggered === 0) {
        if (tags.indexOf('nature') !== -1) {
          state.resources.wood += 20;
          state.resources.gold += 20;
        } else if (tags.indexOf('industry') !== -1) {
          state.resources.ore += 25;
          state.resources.aether += 15;
        } else if (tags.indexOf('arcane') !== -1) {
          state.resources.aether += 30;
        } else {
          state.resources.gold += 35;
        }
      }
    } else if (opt.kind === 'half_production') {
      const prod = calculateIslandProduction(state);
      state.resources.wood += Math.round(prod.total.wood * 0.5);
      state.resources.ore += Math.round(prod.total.ore * 0.5);
      state.resources.gold += Math.round(prod.total.gold * 0.5);
      state.resources.aether += Math.round(prod.total.aether * 0.5);
    } else if (opt.kind === 'buy_relic') {
      if (state.resources.gold >= opt.cost) {
        state.resources.gold -= opt.cost;
        state.rngState = rng.getState();
        advanceModalQueue(state);
        queueRelicDraft(state, '商船団の秘宝');
        state.logs.unshift(summary);
        clearUndo(state);
        return { ok: true };
      } else {
        state.resources.gold += 30;
      }
    } else if (opt.kind === 'free_relic') {
      state.rngState = rng.getState();
      advanceModalQueue(state);
      queueRelicDraft(state, '古代図書室の秘宝');
      state.logs.unshift(summary);
      clearUndo(state);
      return { ok: true };
    }

    state.rngState = rng.getState();
    state.logs.unshift(summary);
    advanceModalQueue(state);
    checkSurgeAndMilestones(state, state.logs);
    checkVictory(state);
    clearUndo(state);
    return { ok: true };
  }

  function buildAt(state, marketIndex, r, c) {
    if (state.pendingModal) return { ok: false, reason: '先に選択ウィンドウを完了してください' };
    const card = state.market[marketIndex];
    if (!card) return { ok: false, reason: '設計図がありません' };

    const pv = previewPlacement(state, card.id, r, c);
    if (!pv.valid) return { ok: false, reason: pv.reason };

    pushUndo(state);

    const def = DATA.BUILDING_MAP[card.id];
    state.resources.wood -= pv.cost.wood;
    state.resources.ore -= pv.cost.ore;
    state.resources.gold -= pv.cost.gold;
    state.ap -= pv.apCost;

    // Track free AP usage
    if (pv.apCost === 0) {
      if (state.leaderId === 'engineer' && def.tag === 'industry' && !state.engineerFreeUsed) {
        state.engineerFreeUsed = true;
      } else if (hasRelic(state, 'rapid_assembly') && def.tier === 1) {
        state.tier1FreeBuildsUsed += 1;
      }
    }

    state.grid[r][c].building = {
      id: card.id,
      level: 1,
      growth: 0,
      totalProduced: 0,
      builtTurn: state.turn,
      invested: { ...pv.cost },
    };

    // Update dynamic maxAp if Automaton Hub
    if (card.id === 'automaton_hub') {
      state.maxAp = getMaxAp(state);
      state.ap += 1;
    }

    // Twin blueprint cashback
    if (hasRelic(state, 'twin_blueprint')) {
      state.resources.gold += 6;
    }

    // Architect guild free reroll immediate? No, per-turn, let's grant +1 free reroll on build too?
    // Keep description exact: "毎ターン無料リロール +1", plus if built this turn grant +1 free reroll now so it feels immediately rewarding!
    if (card.id === 'architect_guild') {
      state.freeRerollsLeft += 1;
    }

    // Overclock turbine relic: first Industry build/upgrade triggers production immediately
    if (hasRelic(state, 'overclock_turbine') && def.tag === 'industry' && !state.overclockUsedThisTurn) {
      state.overclockUsedThisTurn = true;
      const prod = calculateIslandProduction(state);
      const cell = prod.perTile[r][c];
      state.resources.wood += cell.wood;
      state.resources.ore += cell.ore;
      state.resources.gold += cell.gold;
      state.resources.aether += cell.aether;
      state.grid[r][c].building.totalProduced += cell.aether;
      state.logs.unshift(`⚡ 過負荷タービン発動！${def.shortName}が即座に生産！`);
    }

    // Replace market slot
    const rng = RNG.fromState(state.rngState);
    const exclude = state.market.map((m) => m.id);
    const newId = drawBlueprint(state, rng, exclude);
    state.rngState = rng.getState();
    state.market[marketIndex] = {
      uid: state.nextCardUid++,
      id: newId,
      locked: false,
    };

    state.logs.unshift(`🏗️ (${r + 1},${c + 1}) に ${def.icon}${def.shortName} を建設しました。`);
    checkSurgeAndMilestones(state, state.logs);
    checkVictory(state);
    return { ok: true };
  }

  function upgradeAt(state, r, c) {
    if (state.pendingModal) return { ok: false, reason: '先に選択ウィンドウを完了してください' };
    const pv = previewUpgrade(state, r, c);
    if (!pv.valid) return { ok: false, reason: pv.reason };

    pushUndo(state);

    const b = state.grid[r][c].building;
    const def = DATA.BUILDING_MAP[b.id];
    state.resources.wood -= pv.cost.wood;
    state.resources.ore -= pv.cost.ore;
    state.resources.gold -= pv.cost.gold;
    state.ap -= pv.apCost;

    if (pv.apCost === 0 && state.leaderId === 'engineer' && def.tag === 'industry' && !state.engineerFreeUsed) {
      state.engineerFreeUsed = true;
    }

    b.level += 1;
    b.invested = b.invested || { wood: def.cost.wood, ore: def.cost.ore, gold: def.cost.gold };
    b.invested.wood += pv.cost.wood;
    b.invested.ore += pv.cost.ore;
    b.invested.gold += pv.cost.gold;

    if (b.id === 'automaton_hub' && b.level === 3) {
      state.maxAp = getMaxAp(state);
      state.ap += 1;
    }

    // Masterwork Blueprint relic
    if (b.level === 3 && hasRelic(state, 'masterwork_blueprint')) {
      state.resources.aether += 45;
      state.ap += 1;
      state.logs.unshift(`📜 巨匠の設計図発動！ +45⭐ +1⚡`);
    }

    // Overclock turbine relic
    if (hasRelic(state, 'overclock_turbine') && def.tag === 'industry' && !state.overclockUsedThisTurn) {
      state.overclockUsedThisTurn = true;
      const prod = calculateIslandProduction(state);
      const cell = prod.perTile[r][c];
      state.resources.wood += cell.wood;
      state.resources.ore += cell.ore;
      state.resources.gold += cell.gold;
      state.resources.aether += cell.aether;
      b.totalProduced += cell.aether;
      state.logs.unshift(`⚡ 過負荷タービン発動！${def.shortName}が即座に生産！`);
    }

    state.logs.unshift(`⬆️ ${def.icon}${def.shortName} を Lv.${b.level} に強化しました！`);
    checkSurgeAndMilestones(state, state.logs);
    checkVictory(state);
    return { ok: true };
  }

  function getDemolishRefund(state, r, c) {
    const tile = state.grid[r] && state.grid[r][c];
    if (!tile || !tile.building) return null;
    const b = tile.building;
    const def = DATA.BUILDING_MAP[b.id];
    const invested = b.invested || def.cost;
    const ratio = hasRelic(state, 'demolish_recycle') ? 1.0 : 0.5;
    return {
      wood: Math.floor(invested.wood * ratio),
      ore: Math.floor(invested.ore * ratio),
      gold: Math.floor(invested.gold * ratio),
      ratio,
    };
  }

  function demolishAt(state, r, c) {
    if (state.pendingModal) return { ok: false, reason: '先に選択ウィンドウを完了してください' };
    const tile = state.grid[r][c];
    if (!tile.building) return { ok: false, reason: '撤去できる施設がありません' };

    pushUndo(state);

    const b = tile.building;
    const def = DATA.BUILDING_MAP[b.id];
    const refund = getDemolishRefund(state, r, c);

    state.resources.wood += refund.wood;
    state.resources.ore += refund.ore;
    state.resources.gold += refund.gold;
    tile.building = null;
    state.maxAp = getMaxAp(state);
    if (state.ap > state.maxAp + 3) state.ap = state.maxAp + 3;

    state.logs.unshift(`🔨 ${def.shortName} を撤去 (+${refund.wood}🪵 +${refund.ore}⛏️ +${refund.gold}🪙)`);
    return { ok: true };
  }

  function excavateAt(state, r, c) {
    if (state.pendingModal) return { ok: false, reason: '先に選択ウィンドウを完了してください' };
    const tile = state.grid[r][c];
    if (tile.terrain !== 'ruin') return { ok: false, reason: '古代遺跡ではありません' };

    const isFree = state.leaderId === 'archaeologist';
    const apCost = isFree ? 0 : 1;
    const cost = isFree ? { wood: 0, ore: 0, gold: 0 } : { wood: 5, ore: 5, gold: 0 };

    if (state.ap < apCost) return { ok: false, reason: '行動力 ⚡ が不足しています' };
    if (!canAfford(state.resources, cost)) return { ok: false, reason: '発掘に 5🪵 5⛏️ が必要です' };

    state.ap -= apCost;
    state.resources.wood -= cost.wood;
    state.resources.ore -= cost.ore;
    tile.terrain = 'sanctuary';

    if (state.traitId === 'ancient') {
      state.resources.gold += 15;
    }

    state.logs.unshift(`🗿 (${r + 1},${c + 1}) の遺跡を発掘し「聖域」を解放しました！`);
    queueRelicDraft(state, '古代遺跡の発掘報酬');
    clearUndo(state); // Relic RNG cannot be undo-scummed
    return { ok: true };
  }

  function getQuickHarvestGain(state) {
    const bonus = Math.floor(state.turn / 4) * 2;
    return {
      wood: 6 + bonus,
      ore: 5 + bonus,
      gold: 8 + Math.floor(state.turn / 3) * 3,
    };
  }

  function quickHarvest(state) {
    if (state.pendingModal) return { ok: false, reason: '先に選択ウィンドウを完了してください' };
    if (state.ap < 1) return { ok: false, reason: '行動力 ⚡ が不足しています' };

    pushUndo(state);
    state.ap -= 1;
    const gained = getQuickHarvestGain(state);
    state.resources.wood += gained.wood;
    state.resources.ore += gained.ore;
    state.resources.gold += gained.gold;
    state.logs.unshift(`🧺 緊急採集: +${gained.wood}🪵 +${gained.ore}⛏️ +${gained.gold}🪙`);
    return { ok: true, gained };
  }

  function transmute(state, mode) {
    if (state.pendingModal) return { ok: false, reason: '先に選択ウィンドウを完了してください' };
    if (state.transmutesLeft <= 0) return { ok: false, reason: '今ターンの星晶錬成は使用済みです' };

    const mult = hasRelic(state, 'transmutation_stone') ? 1.5 : 1.0;

    if (mode === 'materials') {
      if (state.resources.wood < 15 || state.resources.ore < 15) {
        return { ok: false, reason: '15🪵 と 15⛏️ が必要です' };
      }
      pushUndo(state);
      state.resources.wood -= 15;
      state.resources.ore -= 15;
      const gain = Math.round(18 * mult);
      state.resources.aether += gain;
      state.transmutesLeft -= 1;
      state.logs.unshift(`⚗️ 星晶錬成 (資材): 15🪵15⛏️ → +${gain}⭐`);
      checkSurgeAndMilestones(state, state.logs);
      checkVictory(state);
      return { ok: true, gain };
    }

    if (mode === 'gold') {
      if (state.resources.gold < 30) {
        return { ok: false, reason: '30🪙 が必要です' };
      }
      pushUndo(state);
      state.resources.gold -= 30;
      const gain = Math.round(16 * mult);
      state.resources.aether += gain;
      state.transmutesLeft -= 1;
      state.logs.unshift(`⚗️ 星晶錬成 (金貨): 30🪙 → +${gain}⭐`);
      checkSurgeAndMilestones(state, state.logs);
      checkVictory(state);
      return { ok: true, gain };
    }

    return { ok: false, reason: '不明な錬成モード' };
  }

  function toggleLockCard(state, marketIndex) {
    if (!state.market[marketIndex]) return { ok: false };
    state.market[marketIndex].locked = !state.market[marketIndex].locked;
    return { ok: true, locked: state.market[marketIndex].locked };
  }

  function rerollMarket(state) {
    if (state.pendingModal) return { ok: false, reason: '先に選択ウィンドウを完了してください' };
    const cost = getRerollCost(state);
    if (state.resources.gold < cost) {
      return { ok: false, reason: `リロールに ${cost}🪙 が必要です` };
    }

    state.resources.gold -= cost;
    if (state.freeRerollsLeft > 0) {
      state.freeRerollsLeft -= 1;
    } else {
      state.paidRerollsThisTurn += 1;
    }

    if (hasRelic(state, 'merchant_favor')) {
      state.resources.aether += 4;
    }

    const rng = RNG.fromState(state.rngState);
    rollMarket(state, rng, true);
    state.rngState = rng.getState();

    state.logs.unshift(`🎲 市場をリロールしました (${cost === 0 ? '無料' : cost + '🪙'})`);
    clearUndo(state);
    checkSurgeAndMilestones(state, state.logs);
    checkVictory(state);
    return { ok: true };
  }

  function computeScoreAndRank(state) {
    const clearTurn = state.turn;
    const speedBonus = Math.max(0, (38 - clearTurn) * 180);
    const overkillBonus = Math.round(Math.max(0, state.resources.aether - DATA.GOAL_AETHER) * 2);
    const engineBonus = Math.round(calculateIslandProduction(state).total.aether * 4);
    const relicBonus = state.relics.length * 150;
    let totalLv = 0;
    for (let r = 0; r < DATA.GRID_SIZE; r++) {
      for (let c = 0; c < DATA.GRID_SIZE; c++) {
        if (state.grid[r][c].building) totalLv += state.grid[r][c].building.level;
      }
    }
    const infraBonus = totalLv * 30;
    const totalScore = speedBonus + engineBonus + overkillBonus + relicBonus + infraBonus;

    let rank = 'C';
    if (clearTurn <= 12 || totalScore >= 8200) rank = 'SSS';
    else if (clearTurn <= 15 || totalScore >= 7000) rank = 'SS';
    else if (clearTurn <= 19 || totalScore >= 5800) rank = 'S';
    else if (clearTurn <= 24 || totalScore >= 4600) rank = 'A';
    else if (clearTurn <= 30 || totalScore >= 3400) rank = 'B';

    // Top 3 MVP buildings
    const mvps = [];
    for (let r = 0; r < DATA.GRID_SIZE; r++) {
      for (let c = 0; c < DATA.GRID_SIZE; c++) {
        const b = state.grid[r][c].building;
        if (b && b.totalProduced > 0) {
          const def = DATA.BUILDING_MAP[b.id];
          mvps.push({
            id: b.id,
            name: def.name,
            icon: def.icon,
            level: b.level,
            totalProduced: Math.round(b.totalProduced),
          });
        }
      }
    }
    mvps.sort((a, b) => b.totalProduced - a.totalProduced);

    return {
      clearTurn,
      rank,
      totalScore,
      breakdown: {
        speedBonus,
        engineBonus,
        overkillBonus,
        relicBonus,
        infraBonus,
      },
      mvps: mvps.slice(0, 3),
    };
  }

  function checkVictory(state) {
    if (state.status === 'overdrive' || state.clearSnapshot) return false;
    if (state.resources.aether >= DATA.GOAL_AETHER) {
      state.status = 'won';
      state.clearSnapshot = computeScoreAndRank(state);
      state.modalQueue = [];
      state.pendingModal = {
        type: 'victory',
        snapshot: state.clearSnapshot,
        overdriveEnded: false,
      };
      state.logs.unshift(`🌟 目標達成！ ${state.turn}ターンで星屑の天球儀が完成しました！`);
      return true;
    }
    return false;
  }

  function enterOverdrive(state) {
    if (!state.clearSnapshot) return { ok: false };
    state.status = 'overdrive';
    state.overdriveTurnsLeft = 5;
    state.pendingModal = null;
    state.modalQueue = [];
    state.logs.unshift('🔥 暴走モード突入！残り5ターンで限界スコアを目指そう！');
    return { ok: true };
  }

  function endTurn(state) {
    if (state.pendingModal) {
      return { ok: false, reason: '先に選択ウィンドウを完了してください' };
    }

    clearUndo(state);

    const prod = calculateIslandProduction(state);
    const popups = [];

    // Apply tile production & record MVPs
    for (let r = 0; r < DATA.GRID_SIZE; r++) {
      for (let c = 0; c < DATA.GRID_SIZE; c++) {
        const cell = prod.perTile[r][c];
        const b = state.grid[r][c].building;
        if (b) {
          b.totalProduced += cell.aether;
        }
        if (cell.wood > 0 || cell.ore > 0 || cell.gold > 0 || cell.aether > 0) {
          popups.push({ r, c, wood: cell.wood, ore: cell.ore, gold: cell.gold, aether: cell.aether });
        }
      }
    }

    state.resources.wood += prod.total.wood;
    state.resources.ore += prod.total.ore;
    state.resources.gold += prod.total.gold;
    state.resources.aether += prod.total.aether;
    state.peakAether = Math.max(state.peakAether, state.resources.aether);
    state.aetherHistory.push(state.resources.aether);

    // Worldtree Sapling growth (+Elder Grove accelerator + Growth Fertilizer relic)
    const elderGroves = countBuildingsById(state, 'elder_grove');
    const growthMult = hasRelic(state, 'growth_fertilizer') ? 2 : 1;
    for (let r = 0; r < DATA.GRID_SIZE; r++) {
      for (let c = 0; c < DATA.GRID_SIZE; c++) {
        const b = state.grid[r][c].building;
        if (b && b.id === 'worldtree_sapling') {
          const perTurn = b.level * growthMult + elderGroves;
          b.growth += perTurn;
        }
      }
    }

    // Ancient Capacitor relic: carry over unused AP + +12 aether per unused AP
    let carried = 0;
    if (hasRelic(state, 'ancient_capacitor') && state.ap > 0) {
      const capBonus = state.ap * 12;
      state.resources.aether += capBonus;
      carried = Math.min(2, state.ap);
      state.logs.unshift(`🔋 古代の蓄電池: 余剰⚡で +${capBonus}⭐、次ターン +${carried}⚡ 持ち越し`);
    }

    // Tick active buffs
    for (let i = state.activeBuffs.length - 1; i >= 0; i--) {
      state.activeBuffs[i].turns -= 1;
      if (state.activeBuffs[i].turns <= 0) {
        state.activeBuffs.splice(i, 1);
      }
    }

    // Check surges and milestones
    const surgeAp = checkSurgeAndMilestones(state, state.logs);

    // Check Victory (first time reaching goal)
    const wonNow = checkVictory(state);

    // Check Overdrive Countdown
    let overdriveEnded = false;
    if (state.status === 'overdrive') {
      state.overdriveTurnsLeft -= 1;
      if (state.overdriveTurnsLeft <= 0) {
        overdriveEnded = true;
        queueModal(state, {
          type: 'victory',
          snapshot: state.clearSnapshot,
          overdriveEnded: true,
          finalAether: state.resources.aether,
        });
      }
    }

    // Advance turn
    state.turn += 1;
    state.maxAp = getMaxAp(state);
    state.ap = state.maxAp + carried + surgeAp;
    state.freeRerollsLeft = getFreeRerollsPerTurn(state);
    state.paidRerollsThisTurn = 0;
    state.tier1FreeBuildsUsed = 0;
    state.engineerFreeUsed = false;
    state.overclockUsedThisTurn = false;
    state.transmutesLeft = getTransmutesPerTurn(state);

    // Refresh unlocked market cards
    const rng = RNG.fromState(state.rngState);
    rollMarket(state, rng, true);

    // Trigger Seasonal Event every 4 turns (Turn 5, 9, 13, ... i.e. after Turn 4, 8, 12...)
    if (!wonNow && !overdriveEnded && state.status !== 'overdrive' && (state.turn - 1) % 4 === 0) {
      const ev = rng.pick(DATA.EVENTS);
      queueModal(state, {
        type: 'event',
        eventId: ev.id,
      });
    }

    state.rngState = rng.getState();

    state.logs.unshift(`⏭️ ターン ${state.turn - 1} 完了: +${prod.total.wood}🪵 +${prod.total.ore}⛏️ +${prod.total.gold}🪙 +${prod.total.aether}⭐`);
    if (state.logs.length > 40) state.logs.length = 40;

    return {
      ok: true,
      production: prod,
      popups,
      won: wonNow,
      overdriveEnded,
    };
  }

  const Engine = {
    createNewGame,
    pickLeader,
    pickRelic,
    pickEventOption,
    buildAt,
    upgradeAt,
    demolishAt,
    excavateAt,
    quickHarvest,
    transmute,
    toggleLockCard,
    rerollMarket,
    endTurn,
    enterOverdrive,
    undo,
    calculateIslandProduction,
    previewPlacement,
    previewUpgrade,
    getUpgradeEffectSummary,
    getBuildCost,
    getUpgradeCost,
    getDemolishRefund,
    getQuickHarvestGain,
    getBuildApCost,
    getUpgradeApCost,
    getRerollCost,
    getMaxAp,
    getMarketSize,
    getTransmutesPerTurn,
    canPlaceBuildingOnTile,
    canAfford,
    hasRelic,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Engine;
  } else {
    root.AetherIsle = root.AetherIsle || {};
    root.AetherIsle.Engine = Engine;
  }
})(typeof window !== 'undefined' ? window : globalThis);
