(function (root) {
  'use strict';

  const { DATA, Engine, Audio } = root.AetherIsle;

  const RECORDS_KEY = 'aether_isle_records_v1';
  const SAVE_KEY = 'aether_isle_save_v1';

  let state = null;
  let selectedMarketIdx = null;
  let selectedTile = null; // { r, c }
  let hoveredTile = null;  // { r, c }
  let fastMode = false;
  let toastTimer = null;
  let victoryRecordedForRun = false;
  let modalPeeking = false;
  let activeInfoModal = null; // null | 'guide' | 'relics' | 'codex'
  const codexState = {
    tab: 'buildings', // 'buildings' | 'relics'
    tag: 'all',
    tier: 'all',
    relicFilter: 'all', // 'all' | 'owned' | 'unowned'
  };

  const el = {};

  function $(id) {
    return document.getElementById(id);
  }

  function loadRecords() {
    try {
      const raw = localStorage.getItem(RECORDS_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {
      clears: 0,
      bestTurns: null,
      bestScore: 0,
      history: [],
    };
  }

  function saveRecords(rec) {
    try {
      localStorage.setItem(RECORDS_KEY, JSON.stringify(rec));
    } catch (_) {}
  }

  function recordVictoryIfNeeded() {
    if (victoryRecordedForRun || !state || !state.clearSnapshot) return { newBestTurn: false, newBestScore: false };
    victoryRecordedForRun = true;
    const rec = loadRecords();
    const snap = state.clearSnapshot;
    const newBestTurn = rec.bestTurns === null || snap.clearTurn < rec.bestTurns;
    const newBestScore = snap.totalScore > rec.bestScore;
    rec.clears += 1;
    if (newBestTurn) rec.bestTurns = snap.clearTurn;
    if (newBestScore) rec.bestScore = snap.totalScore;
    rec.history.unshift({
      seed: state.seed,
      leader: DATA.LEADER_MAP[state.leaderId]?.name || '',
      turns: snap.clearTurn,
      score: snap.totalScore,
      rank: snap.rank,
      date: new Date().toLocaleDateString('ja-JP'),
    });
    if (rec.history.length > 8) rec.history.length = 8;
    saveRecords(rec);
    return { newBestTurn, newBestScore };
  }

  function saveGameState() {
    if (!state) return;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  function loadSavedGameState() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.grid && parsed.market) return parsed;
    } catch (_) {}
    return null;
  }

  function showToast(msg) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      t.classList.add('hidden');
    }, 2400);
  }

  function startNewRun(seed) {
    state = Engine.createNewGame(seed);
    selectedMarketIdx = null;
    selectedTile = null;
    hoveredTile = null;
    victoryRecordedForRun = false;
    modalPeeking = false;
    saveGameState();
    renderAll();
  }

  function formatDelta(n) {
    const v = Math.round(n);
    return v >= 0 ? `+${v}` : `${v}`;
  }

  function getPrimaryOutputLabel(cell, buildingDef) {
    if (cell.aether > 0) return { text: `+${cell.aether}⭐`, isAether: true };
    if (cell.gold > 0 && buildingDef && buildingDef.tag === 'trade') return { text: `+${cell.gold}🪙`, isAether: false };
    if (cell.wood > 0 && cell.wood >= cell.ore && cell.wood >= cell.gold) return { text: `+${cell.wood}🪵`, isAether: false };
    if (cell.ore > 0 && cell.ore >= cell.gold) return { text: `+${cell.ore}⛏️`, isAether: false };
    if (cell.gold > 0) return { text: `+${cell.gold}🪙`, isAether: false };
    if (buildingDef && buildingDef.id === 'resonance_prism') return { text: '増幅器', isAether: false };
    return null;
  }

  function renderHUD(prod) {
    $('hud-seed').textContent = state.seed;
    const trait = DATA.TRAIT_MAP[state.traitId];
    $('hud-trait-icon').textContent = trait.icon;
    $('hud-trait-name').textContent = trait.name;
    $('hud-trait').title = `${trait.name}: ${trait.desc}`;

    $('res-wood').textContent = state.resources.wood;
    $('res-ore').textContent = state.resources.ore;
    $('res-gold').textContent = state.resources.gold;
    $('res-aether').textContent = state.resources.aether;

    $('delta-wood').textContent = formatDelta(prod.total.wood);
    $('delta-ore').textContent = formatDelta(prod.total.ore);
    $('delta-gold').textContent = formatDelta(prod.total.gold);
    $('delta-aether').textContent = formatDelta(prod.total.aether);

    const pct = Math.min(100, (state.resources.aether / DATA.GOAL_AETHER) * 100);
    $('aether-progress-fill').style.width = `${pct}%`;

    if (state.status === 'overdrive') {
      $('hud-goal-text').textContent = `🔥 暴走モード残り ${state.overdriveTurnsLeft}T (${state.resources.aether}⭐)`;
      $('hud-eta-text').textContent = `クリア記録: ${state.clearSnapshot.clearTurn}T / ${state.clearSnapshot.totalScore}pt`;
    } else {
      $('hud-goal-text').textContent = `${state.resources.aether} / ${DATA.GOAL_AETHER.toLocaleString()} ⭐`;
      const rem = Math.max(0, DATA.GOAL_AETHER - state.resources.aether);
      if (rem === 0) {
        $('hud-eta-text').textContent = '完成！';
      } else if (prod.total.aether > 0) {
        const eta = Math.ceil(rem / prod.total.aether);
        $('hud-eta-text').textContent = `現在ペースであと約 ${eta}T`;
      } else {
        $('hud-eta-text').textContent = '⭐施設を建てよう';
      }
    }

    $('hud-turn').textContent = state.turn;
    const pips = state.ap > 0 ? '⚡'.repeat(Math.min(6, state.ap)) + (state.ap > 6 ? `+${state.ap - 6}` : '') : '—';
    $('hud-ap-pips').textContent = pips;
    $('hud-ap-num').textContent = `${state.ap}/${state.maxAp}`;

    $('btn-undo').disabled = !state.undoStack || state.undoStack.length === 0 || Boolean(state.pendingModal);
    $('btn-fast').classList.toggle('active', fastMode);
    $('btn-mute').textContent = Audio.isMuted() ? '🔇' : '🔊';
    $('btn-end-turn').disabled = Boolean(state.pendingModal);

    $('end-turn-preview').textContent = `+${prod.total.aether}⭐ +${prod.total.wood}🪵 +${prod.total.ore}⛏️ +${prod.total.gold}🪙`;
  }

  function renderLeftPanel() {
    const leader = state.leaderId ? DATA.LEADER_MAP[state.leaderId] : null;
    $('leader-card').innerHTML = leader
      ? `<div class="leader-mini-icon">${leader.icon}</div>
         <div>
           <div class="leader-mini-name">${leader.name}</div>
           <div class="leader-mini-desc">${leader.desc}</div>
         </div>`
      : `<div class="muted">指導者未選択</div>`;

    const buffsEl = $('active-buffs');
    if (state.activeBuffs.length > 0) {
      buffsEl.innerHTML = state.activeBuffs
        .map((b) => `<span class="buff-pill">${b.label} (${b.turns}T)</span>`)
        .join('');
    } else {
      buffsEl.innerHTML = '';
    }

    const listBtn = $('btn-relics-list');
    const relicsEl = $('relics-grid');
    if (state.relics.length === 0) {
      if (listBtn) listBtn.classList.add('hidden');
      relicsEl.innerHTML = `<span class="muted" style="font-size:11px;">レリックなし（遺跡発掘や ${DATA.MILESTONES.join('/')}⭐ 目標で獲得）</span>`;
    } else {
      if (listBtn) listBtn.classList.remove('hidden');
      relicsEl.innerHTML = '';
      state.relics.forEach((id) => {
        const r = DATA.RELIC_MAP[id];
        if (!r) return;
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'relic-chip';
        chip.dataset.relicId = id;
        chip.innerHTML = `<span>${r.icon}</span><span>${r.name}</span>`;
        chip.addEventListener('mouseenter', () => showRelicTooltip(r, chip));
        chip.addEventListener('focus', () => showRelicTooltip(r, chip));
        chip.addEventListener('mouseleave', hideRelicTooltip);
        chip.addEventListener('blur', hideRelicTooltip);
        chip.addEventListener('click', () => {
          hideRelicTooltip();
          openRelicsModal(id);
        });
        relicsEl.appendChild(chip);
      });
    }

    const hg = Engine.getQuickHarvestGain(state);
    $('harvest-gain-val').textContent = `+${hg.wood}🪵 +${hg.ore}⛏️ +${hg.gold}🪙`;

    const transMult = Engine.hasRelic(state, 'transmutation_stone') ? 1.5 : 1.0;
    $('transmute-mat-val').textContent = `+${Math.round(18 * transMult)}⭐`;
    $('transmute-gold-val').textContent = `+${Math.round(16 * transMult)}⭐`;
    $('transmute-left-text').textContent = `錬成残り: ${state.transmutesLeft}/${Engine.getTransmutesPerTurn(state)}回`;

    $('btn-harvest').disabled = state.ap < 1 || Boolean(state.pendingModal);
    $('btn-transmute-mat').disabled =
      state.transmutesLeft <= 0 || state.resources.wood < 15 || state.resources.ore < 15 || Boolean(state.pendingModal);
    $('btn-transmute-gold').disabled =
      state.transmutesLeft <= 0 || state.resources.gold < 30 || Boolean(state.pendingModal);

    $('game-log').innerHTML = state.logs
      .slice(0, 18)
      .map((line) => `<div class="log-item">${line}</div>`)
      .join('');
  }

  function renderGrid(prod) {
    const gridEl = $('island-grid');
    const selectedCard = selectedMarketIdx !== null ? state.market[selectedMarketIdx] : null;
    const hoverTarget = hoveredTile;

    let preview = null;
    const synergySet = new Set();

    if (selectedCard && hoverTarget) {
      preview = Engine.previewPlacement(state, selectedCard.id, hoverTarget.r, hoverTarget.c);
      if (preview.valid && preview.affectedNeighbors) {
        preview.affectedNeighbors.forEach((pos) => synergySet.add(`${pos.r},${pos.c}`));
      }
      const banner = $('hover-banner');
      banner.classList.remove('hidden', 'invalid');
      const def = DATA.BUILDING_MAP[selectedCard.id];
      if (preview.valid) {
        const d = preview.delta;
        const parts = [];
        if (d.aether) parts.push(`${formatDelta(d.aether)}⭐`);
        if (d.wood) parts.push(`${formatDelta(d.wood)}🪵`);
        if (d.ore) parts.push(`${formatDelta(d.ore)}⛏️`);
        if (d.gold) parts.push(`${formatDelta(d.gold)}🪙`);
        banner.textContent = `${def.icon}${def.name} を配置 → 毎ターン収支変化: ${parts.join(' ') || '補助効果'}`;
      } else {
        banner.classList.add('invalid');
        banner.textContent = `${def.icon}${def.name}: ${preview.reason}`;
      }
    } else {
      $('hover-banner').classList.add('hidden');
    }

    // Highlight buffers/buffedBy when inspecting a built tile
    if (!selectedCard && selectedTile) {
      const cell = prod.perTile[selectedTile.r][selectedTile.c];
      cell.buffs.forEach((p) => synergySet.add(`${p.r},${p.c}`));
      cell.buffedBy.forEach((p) => synergySet.add(`${p.r},${p.c}`));
    }

    const frag = document.createDocumentFragment();
    for (let r = 0; r < DATA.GRID_SIZE; r++) {
      for (let c = 0; c < DATA.GRID_SIZE; c++) {
        const tile = state.grid[r][c];
        const terrain = DATA.TERRAINS[tile.terrain];
        const cell = prod.perTile[r][c];

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `grid-tile terrain-${tile.terrain}`;
        btn.dataset.r = r;
        btn.dataset.c = c;

        if (selectedTile && selectedTile.r === r && selectedTile.c === c) {
          btn.classList.add('selected');
        }
        if (synergySet.has(`${r},${c}`)) {
          btn.classList.add('synergy-highlight');
        }

        if (selectedCard) {
          const def = DATA.BUILDING_MAP[selectedCard.id];
          const check = Engine.canPlaceBuildingOnTile(state, def, tile);
          btn.classList.add(check.ok ? 'valid-target' : 'invalid-target');
        }

        if (tile.building) {
          const def = DATA.BUILDING_MAP[tile.building.id];
          const tag = DATA.TAGS[def.tag];
          btn.style.borderColor = tag.color;
          const stars = '★'.repeat(tile.building.level);
          const outLabel = getPrimaryOutputLabel(cell, def);
          btn.innerHTML = `
            <span class="tile-tag-badge" style="border-color:${tag.color};background:rgba(11,16,29,0.85);" title="属性: ${tag.name}">${tag.icon}</span>
            <span class="tile-terrain-badge" title="地形: ${terrain.name}">${terrain.icon}</span>
            <span class="tile-lv-badge">${stars}</span>
            <span class="tile-main-icon">${def.icon}</span>
            <span class="tile-name">${def.shortName}</span>
            ${outLabel ? `<span class="tile-output-pill ${outLabel.isAether ? '' : 'non-aether'}">${outLabel.text}</span>` : ''}
          `;
        } else if (tile.terrain === 'core') {
          btn.innerHTML = `
            <span class="tile-main-icon" style="margin-top:6px;">${terrain.icon}</span>
            <span class="tile-name" style="color:var(--gold);">天球台座</span>
            <span class="tile-output-pill">+${cell.aether}⭐</span>
          `;
        } else {
          btn.innerHTML = `
            <span class="tile-main-icon" style="margin-top:8px;font-size:21px;">${terrain.icon}</span>
            <span class="tile-empty-label">${terrain.name}</span>
          `;
        }

        btn.addEventListener('mouseenter', () => {
          hoveredTile = { r, c };
          if (selectedCard) {
            renderGridOnlyBannerAndHighlights(prod);
          } else if (!selectedTile) {
            renderInspector(prod, { r, c });
          }
        });

        btn.addEventListener('click', () => handleTileClick(r, c));
        frag.appendChild(btn);
      }
    }

    gridEl.innerHTML = '';
    gridEl.appendChild(frag);
  }

  function renderGridOnlyBannerAndHighlights(prod) {
    const selectedCard = selectedMarketIdx !== null ? state.market[selectedMarketIdx] : null;
    if (!selectedCard || !hoveredTile) return;
    const def = DATA.BUILDING_MAP[selectedCard.id];
    const preview = Engine.previewPlacement(state, selectedCard.id, hoveredTile.r, hoveredTile.c);
    const banner = $('hover-banner');
    banner.classList.remove('hidden', 'invalid');

    const synergySet = new Set();
    if (preview.valid) {
      preview.affectedNeighbors.forEach((p) => synergySet.add(`${p.r},${p.c}`));
      const d = preview.delta;
      const parts = [];
      if (d.aether) parts.push(`${formatDelta(d.aether)}⭐`);
      if (d.wood) parts.push(`${formatDelta(d.wood)}🪵`);
      if (d.ore) parts.push(`${formatDelta(d.ore)}⛏️`);
      if (d.gold) parts.push(`${formatDelta(d.gold)}🪙`);
      banner.textContent = `${def.icon}${def.name} を配置 → 毎ターン収支変化: ${parts.join(' ') || '補助効果'}`;
    } else {
      banner.classList.add('invalid');
      banner.textContent = `${def.icon}${def.name}: ${preview.reason}`;
    }

    const tiles = $('island-grid').children;
    for (let i = 0; i < tiles.length; i++) {
      const elTile = tiles[i];
      const key = `${elTile.dataset.r},${elTile.dataset.c}`;
      elTile.classList.toggle('synergy-highlight', synergySet.has(key));
    }
  }

  function renderInspector(prod, targetPos) {
    const pos = targetPos || selectedTile || hoveredTile;
    const box = $('tile-inspector');
    if (!pos) {
      box.innerHTML = `<div class="muted" style="font-size:12px;">マップ上のマスを選択またはホバーすると、地形効果や産出の内訳が表示されます。</div>`;
      return;
    }

    const tile = state.grid[pos.r][pos.c];
    const terrain = DATA.TERRAINS[tile.terrain];
    const cell = prod.perTile[pos.r][pos.c];

    if (tile.building) {
      const b = tile.building;
      const def = DATA.BUILDING_MAP[b.id];
      const tag = DATA.TAGS[def.tag];
      const upgPreview = Engine.previewUpgrade(state, pos.r, pos.c);
      const upgCost = Engine.getUpgradeCost(state, b);
      const upgAp = Engine.getUpgradeApCost(state, b.id);

      let upgBoxHtml = '';
      let upgBtnHtml = '';
      if (b.level < 3 && upgCost) {
        const disabled = !upgPreview.valid || Boolean(state.pendingModal) ? 'disabled' : '';
        const deltaParts = [];
        if (upgPreview.delta.wood) deltaParts.push(`${formatDelta(upgPreview.delta.wood)}🪵`);
        if (upgPreview.delta.ore) deltaParts.push(`${formatDelta(upgPreview.delta.ore)}⛏️`);
        if (upgPreview.delta.gold) deltaParts.push(`${formatDelta(upgPreview.delta.gold)}🪙`);
        if (upgPreview.delta.aether) deltaParts.push(`${formatDelta(upgPreview.delta.aether)}⭐`);
        if (upgPreview.apDelta > 0) deltaParts.push(`+${upgPreview.apDelta}⚡上限`);
        const deltaSummary = deltaParts.join(' ') || '基礎倍率強化';

        const notesList = (upgPreview.notes || []).slice();
        if (upgPreview.rippleCount > 0) {
          notesList.push(`他${upgPreview.rippleCount}マスの産出にも波及`);
        }

        upgBoxHtml = `
          <div class="insp-upgrade-box">
            <div class="iu-head">
              <span>⬆️ Lv.${b.level}→Lv.${b.level + 1} 恩恵</span>
              <span class="iu-delta">${deltaSummary}</span>
            </div>
            ${notesList.length ? `<div class="iu-notes">${notesList.map((n) => `<div>• ${n}</div>`).join('')}</div>` : ''}
          </div>
        `;

        const aBad = state.ap < upgAp ? 'cost-bad' : '';
        const wBad = state.resources.wood < upgCost.wood ? 'cost-bad' : '';
        const oBad = state.resources.ore < upgCost.ore ? 'cost-bad' : '';
        const gBad = state.resources.gold < upgCost.gold ? 'cost-bad' : '';
        upgBtnHtml = `<button id="insp-btn-upgrade" class="btn-upg" ${disabled}>
          ⬆️ Lv.${b.level + 1} へ強化<br/>
          <span class="${aBad}">${upgAp}⚡</span>
          <span class="${wBad}">${upgCost.wood}🪵</span>
          <span class="${oBad}">${upgCost.ore}⛏️</span>
          <span class="${gBad}">${upgCost.gold}🪙</span>
        </button>`;
      } else {
        upgBtnHtml = `<button class="btn-upg" disabled>✨ 最大レベル (Lv.3)</button>`;
      }

      const breakdownHtml = cell.breakdown
        .map((row) => `<div class="bd-row"><span>${row.label}</span><span class="bd-val">${row.value}</span></div>`)
        .join('');

      box.innerHTML = `
        <div class="insp-head">
          <span class="insp-icon">${def.icon}</span>
          <div>
            <div class="insp-title">${def.name} Lv.${b.level} <span class="tag-pill" style="color:${tag.color};background:${tag.bg}">${tag.icon}${tag.name}</span></div>
            <div class="insp-sub">地形: ${terrain.icon}${terrain.name} / 累計産出: ${Math.round(b.totalProduced)}⭐</div>
          </div>
        </div>
        <div style="font-size:11px;color:#cbd5e1;">${def.desc}</div>
        <div class="insp-breakdown">
          ${breakdownHtml}
          <div class="bd-row" style="border-top:1px solid rgba(255,255,255,0.1);padding-top:3px;margin-top:2px;">
            <strong>合計産出</strong>
            <strong class="bd-val">+${cell.wood}🪵 +${cell.ore}⛏️ +${cell.gold}🪙 +${cell.aether}⭐</strong>
          </div>
        </div>
        ${upgBoxHtml}
        <div class="insp-actions">
          ${upgBtnHtml}
          ${(() => {
            const refund = Engine.getDemolishRefund(state, pos.r, pos.c);
            const pct = Math.round(refund.ratio * 100);
            return `<button id="insp-btn-demolish" class="btn-del" title="0⚡で撤去し投資資源の${pct}%を回収" ${state.pendingModal ? 'disabled' : ''}>
              🔨 撤去 (${pct}%)<br/>
              <span>+${refund.wood}🪵 +${refund.ore}⛏️ +${refund.gold}🪙</span>
            </button>`;
          })()}
        </div>
      `;

      const upgBtn = $('insp-btn-upgrade');
      if (upgBtn) {
        if (upgPreview && upgPreview.affectedNeighbors && upgPreview.affectedNeighbors.length > 0) {
          const highlightSet = new Set(upgPreview.affectedNeighbors.map((p) => `${p.r},${p.c}`));
          upgBtn.addEventListener('mouseenter', () => {
            const tiles = $('island-grid').children;
            for (let i = 0; i < tiles.length; i++) {
              const t = tiles[i];
              if (highlightSet.has(`${t.dataset.r},${t.dataset.c}`)) {
                t.classList.add('synergy-highlight');
              }
            }
          });
          upgBtn.addEventListener('mouseleave', () => {
            renderGrid(prod);
          });
        }
        if (!upgBtn.disabled) {
          upgBtn.addEventListener('click', () => {
            const res = Engine.upgradeAt(state, pos.r, pos.c);
            if (!res.ok) {
              Audio.play('error');
              showToast(res.reason);
              return;
            }
            Audio.play('upgrade');
            saveGameState();
            renderAll();
          });
        }
      }

      const delBtn = $('insp-btn-demolish');
      if (delBtn) {
        delBtn.addEventListener('click', () => {
          const res = Engine.demolishAt(state, pos.r, pos.c);
          if (res.ok) {
            Audio.play('demolish');
            selectedTile = null;
            saveGameState();
            renderAll();
          }
        });
      }
      return;
    }

    if (tile.terrain === 'ruin') {
      const isFree = state.leaderId === 'archaeologist';
      const costText = isFree ? '0⚡ 無料 (考古学者)' : '1⚡ 5🪵 5⛏️';
      const canExcavate =
        !state.pendingModal && (isFree || (state.ap >= 1 && state.resources.wood >= 5 && state.resources.ore >= 5));
      box.innerHTML = `
        <div class="insp-head">
          <span class="insp-icon">${terrain.icon}</span>
          <div>
            <div class="insp-title">${terrain.name} (${pos.r + 1},${pos.c + 1})</div>
            <div class="insp-sub">未発掘の古代遺構</div>
          </div>
        </div>
        <div style="font-size:12px;color:#cbd5e1;">${terrain.desc}</div>
        <div class="insp-actions">
          <button id="insp-btn-excavate" class="btn-upg" ${canExcavate ? '' : 'disabled'}>
            🗿 発掘する (${costText}) → 聖域 + レリック獲得
          </button>
        </div>
      `;
      const exBtn = $('insp-btn-excavate');
      if (exBtn && !exBtn.disabled) {
        exBtn.addEventListener('click', () => {
          const res = Engine.excavateAt(state, pos.r, pos.c);
          if (!res.ok) {
            Audio.play('error');
            showToast(res.reason);
            return;
          }
          Audio.play('relic');
          saveGameState();
          renderAll();
        });
      }
      return;
    }

    box.innerHTML = `
      <div class="insp-head">
        <span class="insp-icon">${terrain.icon}</span>
        <div>
          <div class="insp-title">${terrain.name} (${pos.r + 1},${pos.c + 1})</div>
          <div class="insp-sub">${terrain.buildable === 'sea' ? '海洋マス' : terrain.buildable === 'land' ? '建設可能マス' : '特殊マス'}</div>
        </div>
      </div>
      <div style="font-size:12px;color:#cbd5e1;">${terrain.desc}</div>
      ${tile.terrain === 'core' ? `<div class="insp-breakdown"><div class="bd-row"><span>毎ターン基礎産出</span><span class="bd-val">+${cell.wood}🪵 +${cell.ore}⛏️ +${cell.gold}🪙 +${cell.aether}⭐</span></div></div>` : ''}
    `;
  }

  function renderMarket() {
    const rerollCost = Engine.getRerollCost(state);
    $('reroll-cost-label').textContent = rerollCost === 0 ? `無料(${state.freeRerollsLeft})` : `${rerollCost}🪙`;
    $('btn-reroll').disabled = state.resources.gold < rerollCost || Boolean(state.pendingModal);

    const listEl = $('market-list');
    listEl.innerHTML = '';

    state.market.forEach((card, idx) => {
      const def = DATA.BUILDING_MAP[card.id];
      const tag = DATA.TAGS[def.tag];
      const cost = Engine.getBuildCost(state, card.id);
      const apCost = Engine.getBuildApCost(state, card.id);
      const affordable = Engine.canAfford(state.resources, cost) && state.ap >= apCost;

      const cardEl = document.createElement('div');
      cardEl.className = `market-card ${selectedMarketIdx === idx ? 'selected' : ''} ${affordable ? '' : 'unaffordable'}`;

      const wBad = state.resources.wood < cost.wood ? 'cost-bad' : '';
      const oBad = state.resources.ore < cost.ore ? 'cost-bad' : '';
      const gBad = state.resources.gold < cost.gold ? 'cost-bad' : '';
      const aBad = state.ap < apCost ? 'cost-bad' : '';

      cardEl.innerHTML = `
        <div class="mc-top">
          <span class="tier-pill">T${def.tier}</span>
          <span class="mc-icon">${def.icon}</span>
          <span class="mc-name">${def.name}</span>
          <span class="tag-pill" style="color:${tag.color};background:${tag.bg}">${tag.icon}${tag.name}</span>
          <button type="button" class="lock-btn ${card.locked ? 'locked' : ''}" title="ロックするとターン更新やリロールで残り続けます">${card.locked ? '🔒' : '🔓'}</button>
        </div>
        <div class="mc-desc">${def.shortDesc}</div>
        <div class="mc-cost">
          <span class="${aBad}">${apCost}⚡</span>
          <span class="${wBad}">${cost.wood}🪵</span>
          <span class="${oBad}">${cost.ore}⛏️</span>
          <span class="${gBad}">${cost.gold}🪙</span>
          <span class="muted" style="margin-left:auto;font-size:10px;">[${idx + 1}]</span>
        </div>
      `;

      cardEl.querySelector('.lock-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        Engine.toggleLockCard(state, idx);
        saveGameState();
        renderMarket();
      });

      cardEl.addEventListener('click', () => {
        if (state.pendingModal) return;
        if (selectedMarketIdx === idx) {
          selectedMarketIdx = null;
        } else {
          selectedMarketIdx = idx;
          selectedTile = null;
        }
        renderAll();
      });

      listEl.appendChild(cardEl);
    });

    const hintEl = $('selection-hint');
    if (selectedMarketIdx !== null && state.market[selectedMarketIdx]) {
      const def = DATA.BUILDING_MAP[state.market[selectedMarketIdx].id];
      hintEl.innerHTML = `選択中: <strong>${def.icon}${def.name}</strong> — 島の緑枠マスをクリックして建設（<kbd>Esc</kbd>で解除）`;
    } else {
      hintEl.textContent = '右の市場から設計図を選ぶか、島のマスをクリックして詳細を確認してください';
    }
  }

  function handleTileClick(r, c) {
    if (state.pendingModal) {
      if (selectedTile && selectedTile.r === r && selectedTile.c === c) {
        selectedTile = null;
      } else {
        selectedTile = { r, c };
      }
      renderAll();
      return;
    }

    if (selectedMarketIdx !== null) {
      const res = Engine.buildAt(state, selectedMarketIdx, r, c);
      if (!res.ok) {
        Audio.play('error');
        showToast(res.reason);
        return;
      }
      Audio.play('place');
      selectedMarketIdx = null;
      selectedTile = { r, c };
      saveGameState();
      renderAll();
      return;
    }

    if (selectedTile && selectedTile.r === r && selectedTile.c === c) {
      selectedTile = null;
    } else {
      selectedTile = { r, c };
    }
    renderAll();
  }

  function spawnTurnPopups(popups) {
    if (fastMode || !popups || popups.length === 0) return;
    const gridEl = $('island-grid');
    const tiles = gridEl.children;
    popups.forEach((p, idx) => {
      const tileEl = tiles[p.r * DATA.GRID_SIZE + p.c];
      if (!tileEl) return;
      const parts = [];
      if (p.aether > 0) parts.push(`+${p.aether}⭐`);
      else {
        if (p.wood > 0) parts.push(`+${p.wood}🪵`);
        if (p.ore > 0) parts.push(`+${p.ore}⛏️`);
        if (p.gold > 0) parts.push(`+${p.gold}🪙`);
      }
      if (parts.length === 0) return;
      setTimeout(() => {
        const pop = document.createElement('div');
        pop.className = 'tile-popup';
        pop.textContent = parts.slice(0, 2).join(' ');
        tileEl.appendChild(pop);
        setTimeout(() => pop.remove(), 950);
      }, (idx % 12) * 28);
    });
  }

  function buildGrowthChartSvg(history) {
    if (!history || history.length < 2) return '';
    const w = 520;
    const h = 110;
    const pad = 14;
    const goal = DATA.GOAL_AETHER;
    const maxVal = Math.max(goal, ...history);
    const points = history.map((val, i) => {
      const x = pad + (i / (history.length - 1)) * (w - pad * 2);
      const y = h - pad - (val / maxVal) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    });
    const goalY = (h - pad - (goal / maxVal) * (h - pad * 2)).toFixed(1);

    return `
      <svg viewBox="0 0 ${w} ${h}" width="100%" height="110" style="display:block;">
        <line x1="${pad}" y1="${goalY}" x2="${w - pad}" y2="${goalY}" stroke="rgba(245,196,81,0.45)" stroke-dasharray="4 4" />
        <text x="${w - pad - 4}" y="${Number(goalY) - 4}" text-anchor="end" fill="#f5c451" font-size="10">目標 ${goal.toLocaleString()}⭐</text>
        <polyline fill="none" stroke="#38bdf8" stroke-width="2.5" points="${points.join(' ')}" />
      </svg>
    `;
  }

  function showRelicTooltip(relic, anchorEl) {
    const tt = $('relic-tooltip');
    if (!tt || !relic || !anchorEl) return;
    tt.innerHTML = `
      <div class="rt-head"><span>${relic.icon}</span><span>${relic.name}</span></div>
      <div class="rt-desc">${relic.desc}</div>
      <div class="rt-hint">クリックで所持レリック一覧を表示</div>
    `;
    tt.classList.remove('hidden');

    const rect = anchorEl.getBoundingClientRect();
    const ttRect = tt.getBoundingClientRect();
    const margin = 10;

    let left = rect.right + 8;
    let top = rect.top;
    if (left + ttRect.width > window.innerWidth - margin) {
      left = rect.left;
      top = rect.top - ttRect.height - 8;
    }
    if (top < margin) {
      top = rect.bottom + 8;
    }
    if (top + ttRect.height > window.innerHeight - margin) {
      top = Math.max(margin, window.innerHeight - ttRect.height - margin);
    }
    if (left + ttRect.width > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - ttRect.width - margin);
    }

    tt.style.left = `${Math.round(left)}px`;
    tt.style.top = `${Math.round(top)}px`;
  }

  function hideRelicTooltip() {
    const tt = $('relic-tooltip');
    if (tt) tt.classList.add('hidden');
  }

  function openRelicsModal(focusRelicId) {
    hideRelicTooltip();
    activeInfoModal = 'relics';
    const backdrop = $('modal-backdrop');
    const container = $('modal-container');
    backdrop.classList.remove('hidden');

    const cardsHtml = state.relics.length > 0
      ? state.relics
          .map((id) => {
            const r = DATA.RELIC_MAP[id];
            if (!r) return '';
            const focused = focusRelicId === id ? 'focused' : '';
            return `
              <div class="relic-modal-card ${focused}" data-relic-id="${r.id}">
                <div class="rmc-icon">${r.icon}</div>
                <div>
                  <div class="rmc-name">${r.name}</div>
                  <div class="rmc-desc">${r.desc}</div>
                </div>
              </div>
            `;
          })
          .join('')
      : '<div class="muted" style="font-size:13px;">まだレリックを所持していません。</div>';

    container.innerHTML = `
      <div class="modal-header">
        <div>
          <div class="modal-title">✨ 所持レリック一覧 (${state.relics.length}個)</div>
          <div class="modal-subtitle">すべてのレリックはゲーム終了まで永続で効果を発揮します</div>
        </div>
        <div style="display:flex;gap:6px;flex-shrink:0;">
          <button id="relics-open-codex" class="btn-outline" type="button">📖 全レリック図鑑</button>
          <button id="relics-modal-close" class="btn-outline" type="button">閉じる</button>
        </div>
      </div>
      <div class="relic-modal-grid">${cardsHtml}</div>
    `;

    $('relics-open-codex').addEventListener('click', () => {
      openCodexModal('relics');
    });
    $('relics-modal-close').addEventListener('click', () => {
      renderModal();
    });
  }

  function countBuiltOnIsland(buildingId) {
    let count = 0;
    for (let r = 0; r < DATA.GRID_SIZE; r++) {
      for (let c = 0; c < DATA.GRID_SIZE; c++) {
        const b = state.grid[r][c].building;
        if (b && b.id === buildingId) count++;
      }
    }
    return count;
  }

  function openCodexModal(initialTab) {
    hideRelicTooltip();
    activeInfoModal = 'codex';
    if (initialTab === 'buildings' || initialTab === 'relics') {
      codexState.tab = initialTab;
    }

    const backdrop = $('modal-backdrop');
    const container = $('modal-container');
    backdrop.classList.remove('hidden');

    const totalBuildings = DATA.BUILDINGS.length;
    const totalRelics = DATA.RELICS.length;
    const ownedCount = state.relics.length;

    let filterHtml = '';
    let cardsHtml = '';

    if (codexState.tab === 'buildings') {
      const tagButtons = [
        `<button type="button" class="filter-pill ${codexState.tag === 'all' ? 'active' : ''}" data-filter-tag="all">すべて</button>`,
        ...Object.values(DATA.TAGS).map(
          (t) => `<button type="button" class="filter-pill ${codexState.tag === t.id ? 'active' : ''}" data-filter-tag="${t.id}">${t.icon} ${t.name}</button>`
        ),
      ].join('');

      const tierButtons = ['all', 1, 2, 3]
        .map((tier) => {
          const label = tier === 'all' ? '全Tier' : `T${tier}`;
          const val = String(tier);
          return `<button type="button" class="filter-pill ${String(codexState.tier) === val ? 'active' : ''}" data-filter-tier="${val}">${label}</button>`;
        })
        .join('');

      const filtered = DATA.BUILDINGS.filter((b) => {
        if (codexState.tag !== 'all' && b.tag !== codexState.tag) return false;
        if (codexState.tier !== 'all' && String(b.tier) !== String(codexState.tier)) return false;
        return true;
      });

      filterHtml = `
        <div class="codex-filters">
          <div class="filter-group">${tagButtons}</div>
          <div class="filter-sep"></div>
          <div class="filter-group">${tierButtons}</div>
          <span class="muted" style="margin-left:auto;font-size:11px;">${filtered.length} / ${totalBuildings}件</span>
        </div>
      `;

      cardsHtml = filtered
        .map((b) => {
          const tag = DATA.TAGS[b.tag];
          const builtCount = countBuiltOnIsland(b.id);
          return `
            <div class="codex-card ${builtCount > 0 ? 'owned' : ''}">
              <div class="codex-card-head">
                <span class="tier-pill">T${b.tier}</span>
                <span style="font-size:18px;">${b.icon}</span>
                <span class="codex-card-name">${b.name}</span>
                <span class="tag-pill" style="color:${tag.color};background:${tag.bg}">${tag.icon}${tag.name}</span>
                ${b.placement === 'sea' ? '<span class="sea-badge">海専用</span>' : ''}
                ${b.maxCount ? `<span class="tier-pill">最大${b.maxCount}基</span>` : ''}
                ${builtCount > 0 ? `<span class="owned-badge">建設済 ×${builtCount}</span>` : ''}
              </div>
              <div class="codex-card-meta">
                <span>基本コスト: ${b.cost.wood}🪵 ${b.cost.ore}⛏️ ${b.cost.gold}🪙</span>
              </div>
              <div class="codex-card-desc">${b.desc}</div>
            </div>
          `;
        })
        .join('');
    } else {
      const ownedSet = new Set(state.relics);
      const relicFilters = [
        { id: 'all', label: `すべて (${totalRelics})` },
        { id: 'owned', label: `所持中 (${ownedCount})` },
        { id: 'unowned', label: `未所持 (${totalRelics - ownedCount})` },
      ]
        .map(
          (f) => `<button type="button" class="filter-pill ${codexState.relicFilter === f.id ? 'active' : ''}" data-filter-relic="${f.id}">${f.label}</button>`
        )
        .join('');

      const filteredRelics = DATA.RELICS.filter((r) => {
        const isOwned = ownedSet.has(r.id);
        if (codexState.relicFilter === 'owned') return isOwned;
        if (codexState.relicFilter === 'unowned') return !isOwned;
        return true;
      });

      filterHtml = `
        <div class="codex-filters">
          <div class="filter-group">${relicFilters}</div>
          <span class="muted" style="margin-left:auto;font-size:11px;">${filteredRelics.length} / ${totalRelics}件</span>
        </div>
      `;

      cardsHtml = filteredRelics.length
        ? filteredRelics
            .map((r) => {
              const isOwned = ownedSet.has(r.id);
              return `
                <div class="codex-card ${isOwned ? 'owned' : ''}">
                  <div class="codex-card-head">
                    <span style="font-size:20px;">${r.icon}</span>
                    <span class="codex-card-name">${r.name}</span>
                    ${isOwned ? '<span class="owned-badge">所持中</span>' : ''}
                  </div>
                  <div class="codex-card-desc">${r.desc}</div>
                </div>
              `;
            })
            .join('')
        : '<div class="muted" style="font-size:13px;grid-column:1/-1;padding:12px 0;">該当するレリックはありません。</div>';
    }

    container.innerHTML = `
      <div class="modal-header">
        <div>
          <div class="modal-title">📖 設計図・レリック図鑑</div>
          <div class="modal-subtitle">全${totalBuildings}種の施設と全${totalRelics}種のレリックを確認できます</div>
        </div>
        <button id="codex-close" class="btn-outline" type="button">閉じる</button>
      </div>

      <div class="codex-tabs">
        <button type="button" class="codex-tab ${codexState.tab === 'buildings' ? 'active' : ''}" data-codex-tab="buildings">🏗️ 設計図 (${totalBuildings})</button>
        <button type="button" class="codex-tab ${codexState.tab === 'relics' ? 'active' : ''}" data-codex-tab="relics">✨ レリック (${totalRelics})</button>
      </div>

      ${filterHtml}
      <div class="codex-grid">${cardsHtml}</div>
    `;

    $('codex-close').addEventListener('click', () => {
      renderModal();
    });

    container.querySelectorAll('[data-codex-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        codexState.tab = btn.dataset.codexTab;
        openCodexModal();
      });
    });

    container.querySelectorAll('[data-filter-tag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        codexState.tag = btn.dataset.filterTag;
        openCodexModal();
      });
    });

    container.querySelectorAll('[data-filter-tier]').forEach((btn) => {
      btn.addEventListener('click', () => {
        codexState.tier = btn.dataset.filterTier;
        openCodexModal();
      });
    });

    container.querySelectorAll('[data-filter-relic]').forEach((btn) => {
      btn.addEventListener('click', () => {
        codexState.relicFilter = btn.dataset.filterRelic;
        openCodexModal();
      });
    });
  }

  function renderPeekBar() {
    const bar = $('peek-bar');
    if (!bar) return;
    if (!state.pendingModal || !modalPeeking) {
      bar.classList.add('hidden');
      bar.innerHTML = '';
      return;
    }
    const labels = {
      leader: { status: '🌟 指導者選択中（盤面を確認中）', btn: '🌟 指導者選択に戻る' },
      relic: { status: '✨ レリック選択中（盤面を確認中）', btn: '✨ レリック選択に戻る' },
      event: { status: '🌿 イベント選択中（盤面を確認中）', btn: '🌿 イベント選択に戻る' },
    };
    const info = labels[state.pendingModal.type] || { status: '選択中（盤面を確認中）', btn: '選択に戻る' };
    bar.innerHTML = `
      <span class="peek-bar-text">${info.status}</span>
      <button id="btn-return-modal" class="btn-primary peek-return-btn" type="button">${info.btn} <kbd>Esc</kbd></button>
    `;
    bar.classList.remove('hidden');
    $('btn-return-modal').addEventListener('click', () => {
      modalPeeking = false;
      renderModal();
    });
  }

  function renderModal() {
    hideRelicTooltip();
    activeInfoModal = null;
    const backdrop = $('modal-backdrop');
    const container = $('modal-container');

    if (!state.pendingModal) {
      modalPeeking = false;
      backdrop.classList.add('hidden');
      container.innerHTML = '';
      renderPeekBar();
      return;
    }

    const m = state.pendingModal;
    const canPeek = m.type === 'relic' || m.type === 'event' || m.type === 'leader';

    if (modalPeeking && canPeek) {
      backdrop.classList.add('hidden');
      container.innerHTML = '';
      renderPeekBar();
      return;
    }

    renderPeekBar();
    backdrop.classList.remove('hidden');

    if (m.type === 'leader') {
      const trait = DATA.TRAIT_MAP[state.traitId];
      const rec = loadRecords();
      const cardsHtml = m.choices
        .map((id) => {
          const l = DATA.LEADER_MAP[id];
          return `
            <button type="button" class="choice-card" data-leader="${l.id}">
              <div class="choice-icon">${l.icon}</div>
              <div class="choice-name">${l.name}</div>
              <div class="choice-sub">${l.title}</div>
              <div class="choice-desc">${l.desc}</div>
            </button>
          `;
        })
        .join('');

      container.innerHTML = `
        <div class="modal-header">
          <div>
            <div class="modal-title">🌟 星屑の開拓工房 — 新しい島へ出発</div>
            <div class="modal-subtitle">${DATA.GOAL_AETHER.toLocaleString()}⭐ を集めて「星屑の天球儀」を完成させよう！</div>
          </div>
          <div style="display:flex;gap:6px;flex-shrink:0;">
            <button id="btn-peek-board" class="btn-outline" type="button">🗺️ 盤面を見る</button>
            <button id="modal-codex-btn" class="btn-outline" type="button">📖 図鑑</button>
            <button id="modal-guide-btn" class="btn-outline" type="button">❓ 遊び方</button>
          </div>
        </div>

        <div class="records-box">
          <span>🏆 クリア回数: <strong>${rec.clears}</strong></span>
          <span>⚡ 最短クリア: <strong>${rec.bestTurns ? rec.bestTurns + 'ターン' : '未記録'}</strong></span>
          <span>💎 最高スコア: <strong>${rec.bestScore ? rec.bestScore.toLocaleString() + ' pt' : '未記録'}</strong></span>
        </div>

        <div class="seed-row">
          <span style="font-weight:700;">今回の島の特性:</span>
          <span class="pill pill-trait">${trait.icon} ${trait.name}</span>
          <span class="muted" style="font-size:12px;">${trait.desc}</span>
        </div>

        <div class="seed-row">
          <span style="font-weight:700;">シード指定:</span>
          <input id="seed-input" class="seed-input" value="${state.seed}" maxlength="16" />
          <button id="btn-apply-seed" class="btn-outline">このシードで再生成</button>
          <button id="btn-random-seed" class="btn-outline">🎲 ランダム島</button>
        </div>

        <div>
          <div style="font-weight:800;margin-bottom:8px;">指導者を1人選んで開拓を開始：</div>
          <div class="choice-grid">${cardsHtml}</div>
        </div>
      `;

      container.querySelectorAll('[data-leader]').forEach((btn) => {
        btn.addEventListener('click', () => {
          Engine.pickLeader(state, btn.dataset.leader);
          Audio.play('relic');
          saveGameState();
          renderAll();
        });
      });

      $('btn-peek-board').addEventListener('click', () => {
        modalPeeking = true;
        selectedMarketIdx = null;
        renderAll();
      });
      $('btn-apply-seed').addEventListener('click', () => {
        const val = $('seed-input').value.trim();
        startNewRun(val || undefined);
      });
      $('btn-random-seed').addEventListener('click', () => {
        startNewRun();
      });
      $('modal-codex-btn').addEventListener('click', () => {
        openCodexModal();
      });
      $('modal-guide-btn').addEventListener('click', () => {
        openGuideModal();
      });
      return;
    }

    if (m.type === 'relic') {
      const cardsHtml = m.choices
        .map((id) => {
          const r = DATA.RELIC_MAP[id];
          return `
            <button type="button" class="choice-card" data-relic="${r.id}">
              <div class="choice-icon">${r.icon}</div>
              <div class="choice-name">${r.name}</div>
              <div class="choice-sub">永続パッシブ効果</div>
              <div class="choice-desc">${r.desc}</div>
            </button>
          `;
        })
        .join('');

      container.innerHTML = `
        <div class="modal-header">
          <div>
            <div class="modal-title">✨ レリック発見！</div>
            <div class="modal-subtitle">${m.reason} — 1つ選んで永続強化を獲得してください</div>
          </div>
          <button id="btn-peek-board" class="btn-outline" type="button">🗺️ 盤面を見る</button>
        </div>
        <div class="choice-grid">${cardsHtml}</div>
      `;

      $('btn-peek-board').addEventListener('click', () => {
        modalPeeking = true;
        selectedMarketIdx = null;
        renderAll();
      });

      container.querySelectorAll('[data-relic]').forEach((btn) => {
        btn.addEventListener('click', () => {
          modalPeeking = false;
          Engine.pickRelic(state, btn.dataset.relic);
          Audio.play('relic');
          saveGameState();
          renderAll();
        });
      });
      return;
    }

    if (m.type === 'event') {
      const ev = DATA.EVENTS.find((e) => e.id === m.eventId);
      const cardsHtml = ev.options
        .map((opt) => {
          return `
            <button type="button" class="choice-card" data-opt="${opt.id}">
              <div class="choice-name">${opt.label}</div>
              <div class="choice-desc">${opt.effectDesc}</div>
            </button>
          `;
        })
        .join('');

      container.innerHTML = `
        <div class="modal-header">
          <div>
            <div class="modal-title">${ev.icon} 季節イベント：${ev.title}</div>
            <div class="modal-subtitle">${ev.desc}</div>
          </div>
          <button id="btn-peek-board" class="btn-outline" type="button">🗺️ 盤面を見る</button>
        </div>
        <div class="choice-grid">${cardsHtml}</div>
      `;

      $('btn-peek-board').addEventListener('click', () => {
        modalPeeking = true;
        selectedMarketIdx = null;
        renderAll();
      });

      container.querySelectorAll('[data-opt]').forEach((btn) => {
        btn.addEventListener('click', () => {
          modalPeeking = false;
          Engine.pickEventOption(state, btn.dataset.opt);
          Audio.play('milestone');
          saveGameState();
          renderAll();
        });
      });
      return;
    }

    if (m.type === 'victory') {
      const snap = m.snapshot;
      const { newBestTurn, newBestScore } = recordVictoryIfNeeded();
      Audio.play('victory');

      const mvpsHtml = snap.mvps.length
        ? snap.mvps
            .map((mvp, i) => `<div>${i + 1}. ${mvp.icon} ${mvp.name} (Lv.${mvp.level}) — <strong>${mvp.totalProduced}⭐</strong></div>`)
            .join('')
        : '<div class="muted">なし</div>';

      container.innerHTML = `
        <div class="modal-header">
          <div>
            <div class="modal-title">${m.overdriveEnded ? '🔥 暴走モード終了！' : '🌟 星屑の天球儀 完成！'}</div>
            <div class="modal-subtitle">シード: ${state.seed} / 指導者: ${DATA.LEADER_MAP[state.leaderId].name}</div>
          </div>
        </div>

        <div class="victory-top">
          <div class="rank-badge">${snap.rank}</div>
          <div>
            <div style="font-size:18px;font-weight:800;">
              クリアターン: <span style="color:var(--gold);">${snap.clearTurn} ターン</span>
              ${newBestTurn ? '<span class="buff-pill" style="margin-left:6px;">NEW RECORD!</span>' : ''}
            </div>
            <div style="font-size:15px;font-weight:700;margin-top:4px;">
              総合スコア: <span style="color:var(--cyan);">${snap.totalScore.toLocaleString()} pt</span>
              ${newBestScore ? '<span class="buff-pill" style="margin-left:6px;">BEST SCORE!</span>' : ''}
            </div>
            ${m.overdriveEnded ? `<div style="margin-top:4px;color:var(--gold);font-weight:700;">暴走モード到達⭐: ${m.finalAether.toLocaleString()}⭐</div>` : ''}
          </div>
        </div>

        <div class="score-table">
          <div>⚡ 速攻ボーナス (38T基準): <strong>+${snap.breakdown.speedBonus}</strong></div>
          <div>⚙️ 産出エンジン力 (毎T⭐×4): <strong>+${snap.breakdown.engineBonus}</strong></div>
          <div>💥 超過ボーナス: <strong>+${snap.breakdown.overkillBonus}</strong></div>
          <div>✨ レリック &amp; 施設Lv: <strong>+${snap.breakdown.relicBonus + snap.breakdown.infraBonus}</strong></div>
        </div>

        <div class="chart-box">
          <div style="font-size:11px;font-weight:700;margin-bottom:4px;color:var(--text-muted);">ターン別 ⭐ 成長曲線</div>
          ${buildGrowthChartSvg(state.aetherHistory)}
        </div>

        <div class="seed-row" style="flex-direction:column;align-items:flex-start;">
          <div style="font-weight:800;font-size:12px;">🏅 島のMVP施設</div>
          ${mvpsHtml}
        </div>

        <div class="modal-actions">
          <button id="vic-copy-seed" class="btn-outline">📋 シードコピー</button>
          <button id="vic-replay-seed" class="btn-outline">🔁 同じシードで再挑戦</button>
          ${!m.overdriveEnded ? '<button id="vic-overdrive" class="btn-outline">🔥 あと5ターン暴走モード</button>' : ''}
          <button id="vic-new-run" class="btn-primary">🧭 新しい島へ出発</button>
        </div>
      `;

      $('vic-copy-seed').addEventListener('click', () => {
        copySeed();
      });
      $('vic-replay-seed').addEventListener('click', () => {
        startNewRun(state.seed);
      });
      if ($('vic-overdrive')) {
        $('vic-overdrive').addEventListener('click', () => {
          Engine.enterOverdrive(state);
          saveGameState();
          renderAll();
        });
      }
      $('vic-new-run').addEventListener('click', () => {
        startNewRun();
      });
    }
  }

  function openGuideModal() {
    hideRelicTooltip();
    activeInfoModal = 'guide';
    const backdrop = $('modal-backdrop');
    const container = $('modal-container');
    backdrop.classList.remove('hidden');
    container.innerHTML = `
      <div class="modal-header">
        <div class="modal-title">📖 星屑の開拓工房 — 遊び方ガイド</div>
        <button id="guide-close" class="btn-outline">閉じる</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:10px;font-size:12px;line-height:1.6;">
        <div><strong>🎯 目的：</strong> 毎ターンの行動力（⚡）を使って施設を建設・強化し、<strong>${DATA.GOAL_AETHER.toLocaleString()}⭐</strong> を集めるとクリア！クリア時のターン数が短いほど高スコア・高ランク（SSS〜C）になります。</div>
        <div><strong>🏗️ 拡大再生産のコツ：</strong>
          <ul style="padding-left:18px;margin-top:4px;">
            <li><strong>序盤 (1〜5T)：</strong> 🪵木材・⛏️鉱石・🪙金貨の収入源を建てて基盤を作ろう。</li>
            <li><strong>中盤 (6〜12T)：</strong> 「共鳴プリズム」「生命の温室」「蒸気鍛冶場」などの<strong>隣接倍率オーラ</strong>と「遺跡発掘（聖域+レリック）」で出力を掛け算しよう！</li>
            <li><strong>終盤：</strong> Tier 3施設（時計塔・大聖林・軌道工場など）や Lv.2〜3 強化、余剰資源の「星晶錬成」で一気に ${DATA.GOAL_AETHER.toLocaleString()}⭐ を突破しよう。</li>
          </ul>
        </div>
        <div><strong>🗿 古代遺跡と目標マイルストーン：</strong> ${DATA.MILESTONES.map((m) => m.toLocaleString() + '⭐').join(' / ')} 達成時と、遺跡発掘時に強力な<strong>レリック</strong>を獲得できます。</div>
        <div><strong>⌨️ ショートカット：</strong> <kbd>Space</kbd> 次のターン / <kbd>1</kbd>〜<kbd>6</kbd> 設計図選択 / <kbd>R</kbd> リロール / <kbd>Z</kbd> 1手戻す / <kbd>C</kbd> 図鑑 / <kbd>Esc</kbd> 選択解除</div>
      </div>
    `;
    $('guide-close').addEventListener('click', () => {
      renderModal();
    });
  }

  function copySeed() {
    if (!state) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(state.seed).then(() => {
        showToast(`シード ${state.seed} をコピーしました！`);
      }).catch(() => {
        showToast(`シード: ${state.seed}`);
      });
    } else {
      showToast(`シード: ${state.seed}`);
    }
  }

  function handleEndTurn() {
    if (state.pendingModal) return;
    hideRelicTooltip();
    const prevMilestones = { ...state.milestonesClaimed };
    const res = Engine.endTurn(state);
    if (!res.ok) {
      Audio.play('error');
      showToast(res.reason);
      return;
    }

    const hitMilestone = Object.keys(state.milestonesClaimed).some(
      (k) => state.milestonesClaimed[k] && !prevMilestones[k]
    );
    if (res.won) {
      Audio.play('victory');
    } else if (hitMilestone) {
      Audio.play('milestone');
    } else {
      Audio.play('turnTick');
    }

    saveGameState();
    renderAll();
    spawnTurnPopups(res.popups);
  }

  function renderAll() {
    const prod = Engine.calculateIslandProduction(state);
    renderHUD(prod);
    renderLeftPanel();
    renderGrid(prod);
    renderInspector(prod);
    renderMarket();
    renderModal();
  }

  function bindGlobalEvents() {
    $('btn-end-turn').addEventListener('click', handleEndTurn);

    $('btn-reroll').addEventListener('click', () => {
      const res = Engine.rerollMarket(state);
      if (!res.ok) {
        Audio.play('error');
        showToast(res.reason);
        return;
      }
      Audio.play('reroll');
      selectedMarketIdx = null;
      saveGameState();
      renderAll();
    });

    $('btn-harvest').addEventListener('click', () => {
      const res = Engine.quickHarvest(state);
      if (!res.ok) {
        Audio.play('error');
        showToast(res.reason);
        return;
      }
      Audio.play('harvest');
      saveGameState();
      renderAll();
    });

    $('btn-transmute-mat').addEventListener('click', () => {
      const res = Engine.transmute(state, 'materials');
      if (!res.ok) {
        Audio.play('error');
        showToast(res.reason);
        return;
      }
      Audio.play('milestone');
      saveGameState();
      renderAll();
    });

    $('btn-transmute-gold').addEventListener('click', () => {
      const res = Engine.transmute(state, 'gold');
      if (!res.ok) {
        Audio.play('error');
        showToast(res.reason);
        return;
      }
      Audio.play('milestone');
      saveGameState();
      renderAll();
    });

    $('btn-undo').addEventListener('click', () => {
      const res = Engine.undo(state);
      if (!res.ok) {
        showToast(res.reason);
        return;
      }
      Audio.play('reroll');
      saveGameState();
      renderAll();
    });

    $('btn-fast').addEventListener('click', () => {
      fastMode = !fastMode;
      renderAll();
    });

    $('btn-mute').addEventListener('click', () => {
      Audio.toggleMute();
      renderAll();
    });

    $('btn-codex').addEventListener('click', () => {
      openCodexModal();
    });

    $('btn-guide').addEventListener('click', () => {
      openGuideModal();
    });

    $('btn-relics-list').addEventListener('click', () => {
      openRelicsModal(null);
    });

    $('modal-backdrop').addEventListener('click', (e) => {
      if (e.target === $('modal-backdrop') && (activeInfoModal || !state.pendingModal)) {
        renderModal();
      }
    });

    $('btn-newgame').addEventListener('click', () => {
      startNewRun();
    });

    $('btn-seed').addEventListener('click', copySeed);

    document.addEventListener('keydown', (e) => {
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key === 'Escape') {
        if (!$('modal-backdrop').classList.contains('hidden')) {
          if (activeInfoModal || !state.pendingModal) {
            renderModal();
          } else if (
            state.pendingModal.type === 'relic' ||
            state.pendingModal.type === 'event' ||
            state.pendingModal.type === 'leader'
          ) {
            modalPeeking = true;
            selectedMarketIdx = null;
            renderAll();
          }
          return;
        }
        if (state.pendingModal && modalPeeking) {
          modalPeeking = false;
          renderModal();
          return;
        }
        selectedMarketIdx = null;
        selectedTile = null;
        renderAll();
        return;
      }

      if (e.key === 'c' || e.key === 'C') {
        if (activeInfoModal === 'codex') {
          renderModal();
          return;
        }
        if (!activeInfoModal && $('modal-backdrop').classList.contains('hidden')) {
          openCodexModal();
          return;
        }
      }

      if (state.pendingModal || !$('modal-backdrop').classList.contains('hidden')) return;

      if (e.code === 'Space') {
        e.preventDefault();
        handleEndTurn();
      } else if (e.key === 'r' || e.key === 'R') {
        $('btn-reroll').click();
      } else if (e.key === 'z' || e.key === 'Z') {
        $('btn-undo').click();
      } else if (/^[1-7]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        if (idx < state.market.length) {
          selectedMarketIdx = selectedMarketIdx === idx ? null : idx;
          selectedTile = null;
          renderAll();
        }
      }
    });
  }

  function init() {
    bindGlobalEvents();
    const saved = loadSavedGameState();
    if (saved) {
      state = saved;
      victoryRecordedForRun = Boolean(saved.clearSnapshot && saved.status !== 'won');
      renderAll();
    } else {
      startNewRun();
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})(typeof window !== 'undefined' ? window : globalThis);
