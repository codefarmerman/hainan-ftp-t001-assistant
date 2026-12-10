/**
 * 琼关智算 · 海南自贸港加工增值免关税工作台（T001）前端主控制器
 *
 * 架构职责：
 * - 单一数据源 state 驱动五大视图与 3 分钟路演导演模式实时同步
 * - 精准局部 DOM 更新机制：灵敏度滑块、累计码输入框、进口 HS 编码、境内料件明细全程零丢焦点
 * - 协同模块化组件：HainanEngine + HainanCharts + HainanViews + HainanDirector + HainanAI
 */

(function () {
  'use strict';

  // 兜底兼容 ES6 顶层 const KB_DATA 与 window.KB_DATA（修复 #7 P0-1）
  const KB = window.KB_DATA || (typeof KB_DATA !== 'undefined' ? KB_DATA : null);
  const Engine = window.HainanEngine;
  const AI = window.HainanAI;
  const Charts = window.HainanCharts;
  const Views = window.HainanViews;
  const DirectorLib = window.HainanDirector;

  if (!KB || !Engine || !Charts || !Views) {
    console.error('琼关智算初始化失败：缺少核心模块（KB/Engine/Charts/Views）');
    return;
  }

  const {
    SCALE,
    toScaled,
    mulScaled,
    divScaled,
    formatScaled,
    evaluateScenario,
    searchTariffCatalog,
    evaluateBatchRows,
    parseCsvText
  } = Engine;

  function esc(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  /** 将放大 10^12 的 BigInt 格式化为干净的输入框数字字符串（去除多余末尾 0） */
  function toCleanInputNumber(scaled, maxDp = 4) {
    const s = formatScaled(scaled, maxDp);
    if (!s.includes('.')) return s;
    return s.replace(/\.?0+$/, '') || '0';
  }

  /** 全局应用状态 */
  const state = {
    activeView: 'workbench',
    activeScenarioId: 'P1',
    scenario: null,
    evalResult: null,
    batchRows: clone(KB.batchSampleRows),
    batchFilter: 'ALL',
    taxBaseView: 'finished', // 'finished' | 'material'
    simDeltaPct: 0,
    simMatDeltaPct: 0
  };

  const policyMap = Object.fromEntries((KB.policyArticles || []).map((p) => [p.id, p]));
  let director = null;

  /** Toast 轻提示 */
  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  /** 首次渲染顶部紧凑情景胶囊 */
  function initScenarioChips() {
    const wrap = document.getElementById('scenarioChips');
    if (!wrap) return;
    wrap.innerHTML = KB.presetScenarios.map((sc) => {
      const shortLabel = Views.SHORT_SCENARIO_LABELS[sc.id] || `${sc.badge} · ${sc.name.replace(/^[PD]\d\s*/, '')}`;
      return `
        <button class="scenario-chip" data-scenario-id="${esc(sc.id)}" type="button" title="${esc(sc.name)} — ${esc(sc.note)}">
          <span class="chip-dot ${esc(sc.tagType)}"></span>
          <span>${esc(shortLabel)}</span>
        </button>
      `;
    }).join('');
  }

  /** 局部更新情景胶囊选中态与当前说明条（避免整块重绘） */
  function updateScenarioSelectionUI() {
    document.querySelectorAll('#scenarioChips .scenario-chip').forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.scenarioId === state.activeScenarioId);
    });
    const cur = KB.presetScenarios.find((s) => s.id === state.activeScenarioId);
    const noteEl = document.getElementById('scenarioNoteBadge');
    if (!noteEl) return;
    if (cur) {
      noteEl.innerHTML = `<span class="pill pill-neutral">${esc(cur.dataLabel)}</span><span>${esc(cur.note)}</span>`;
    } else {
      noteEl.innerHTML = `<span class="pill pill-info">自定义测算数据</span><span>当前为您手工编辑或智能解析的测算参数</span>`;
    }
  }

  /** 载入预设场景（支持 silent 静默加载，首屏不弹黑条遮挡公式） */
  function loadScenarioById(id, { silent = false } = {}) {
    const found = KB.presetScenarios.find((s) => s.id === id) || KB.presetScenarios[0];
    state.activeScenarioId = found.id;
    state.scenario = clone(found);
    state.simDeltaPct = 0;
    state.simMatDeltaPct = 0;

    const rngSales = document.getElementById('rngSimSales');
    const rngMat = document.getElementById('rngSimMat');
    if (rngSales) rngSales.value = '0';
    if (rngMat) rngMat.value = '0';

    syncFormFromState();
    syncChainInputsFromState();
    recalcAndRender();
    if (!silent) {
      showToast(`已载入：${found.name}`);
    }
  }

  /** 将 state.scenario 同步到左侧表单 DOM */
  function syncFormFromState() {
    const sc = state.scenario;
    document.getElementById('inpCompanyName').value = sc.companyName || '';
    document.getElementById('inpProductName').value = sc.productName || '';
    document.getElementById('selIndustry').value = sc.industryCode || 'HN-AGR-01';
    document.getElementById('selUnitMode').value = sc.unitMode || 'wan';
    document.getElementById('inpFxRate').value = sc.fxRate || '1';
    document.getElementById('inpFinishedVat').value = sc.finishedVatRate || '13';
    document.getElementById('inpSalesPrice').value = sc.salesPrice !== undefined ? sc.salesPrice : '';
    document.getElementById('inpFinishedCons').value = sc.finishedConsRate || '0';
    document.getElementById('lblSalesUnit').textContent = sc.unitMode === 'yuan' ? '元' : '万元';

    const c = sc.compliance || {};
    document.getElementById('chkFiledErp').checked = c.isFiledAndErp !== false;
    document.getElementById('chkSubstantial').checked = c.isSubstantialProcessing !== false;
    document.getElementById('chkFourMeasures').checked = Boolean(c.isFourMeasures);
    document.getElementById('chkAeo').checked = Boolean(c.isAeo);

    renderImportItemRows();
    renderDomesticItemRows();
    updateScenarioSelectionUI();
  }

  /** 将 state.scenario.chain 同步到视图 2 静态累计码控件（仅切场景/换单位时调用，不在 input 中调用） */
  function syncChainInputsFromState() {
    const ch = state.scenario.chain || {
      enabled: false,
      upstreamName: '海南洋浦上游初加工厂（虚构数据）',
      upstreamImport: '100',
      upstreamDomestic: '5',
      upstreamTransfer: '123'
    };
    const chk = document.getElementById('chkChainEnable');
    const inpImp = document.getElementById('inpChainImp');
    const inpDom = document.getElementById('inpChainDom');
    const inpTrans = document.getElementById('inpChainTrans');
    if (chk) chk.checked = Boolean(ch.enabled);
    if (inpImp) inpImp.value = ch.upstreamImport !== undefined ? ch.upstreamImport : '0';
    if (inpDom) inpDom.value = ch.upstreamDomestic !== undefined ? ch.upstreamDomestic : '0';
    if (inpTrans) inpTrans.value = ch.upstreamTransfer !== undefined ? ch.upstreamTransfer : '0';
  }

  /** 构建进口料件 HS 校验徽章 HTML */
  function buildImportHsBadgeHtml(hsCode) {
    const hsInfo = hsCode ? searchTariffCatalog(hsCode, KB) : null;
    if (hsInfo && hsInfo.quotaWarning) {
      return `<span class="pill pill-fail">⚠️ 命中四类措施：${esc(hsInfo.quotaWarning)}</span>`;
    }
    if (hsInfo && hsInfo.exactMatch) {
      return `<span class="pill pill-warn">13号文第 ${esc(hsInfo.exactMatch.seq)} 项 · 税率 ${esc(hsInfo.exactMatch.mfnRate)}%</span>`;
    }
    if (hsInfo && hsInfo.hs8 && hsInfo.hs8.length === 8) {
      return `<span class="pill pill-pass">不在 13 号文征税清单（享惠主体一线零关税）</span>`;
    }
    return `<span style="color:var(--text-muted);">输入 8/10 位编码自动核验 13 号文清单</span>`;
  }

  /** 渲染进口料件动态明细表单（仅初始化/增删/切场景/切单位时重建） */
  function renderImportItemRows() {
    const container = document.getElementById('importItemsList');
    const unit = state.scenario.unitMode === 'yuan' ? '元' : '万元';
    const items = state.scenario.importItems || [];

    if (items.length === 0) {
      container.innerHTML = `<div class="alert-banner warn">⚠️ 请至少录入一条进口料件（含保税或零关税料件）。</div>`;
      return;
    }

    container.innerHTML = items.map((it, idx) => `
      <div class="item-row-card" data-imp-idx="${idx}">
        <div class="item-row-top">
          <input class="input imp-field" data-idx="${idx}" data-key="name" type="text" value="${esc(it.name)}" placeholder="进口料件名称（含运保费）" />
          ${items.length > 1 ? `<button class="btn-icon-danger btn-del-imp" data-idx="${idx}" type="button" title="删除料件">✕</button>` : ''}
        </div>
        <div class="item-row-metrics">
          <div class="field">
            <label>HS 编码 (8/10位)</label>
            <input class="input mono imp-field" data-idx="${idx}" data-key="hsCode" type="text" value="${esc(it.hsCode || '')}" placeholder="如 02023000" />
          </div>
          <div class="field">
            <label>到岸价 (${unit})</label>
            <input class="input num imp-field" data-idx="${idx}" data-key="amount" type="number" step="0.01" min="0" value="${esc(it.amount)}" />
          </div>
          <div class="field">
            <label>关税率 (%)</label>
            <input class="input num imp-field imp-duty-input" data-idx="${idx}" data-key="dutyRate" type="number" step="0.5" min="0" max="200" value="${esc(it.dutyRate || '0')}" />
          </div>
          <div class="field">
            <label>增值税 (%)</label>
            <input class="input num imp-field" data-idx="${idx}" data-key="vatRate" type="number" step="1" min="0" max="50" value="${esc(it.vatRate || '13')}" />
          </div>
        </div>
        <div class="item-inline-hint">
          <div class="imp-hs-badge">${buildImportHsBadgeHtml(it.hsCode)}</div>
          <div>消费税率：<input class="input num imp-field" style="width:62px; padding:2px 6px; display:inline-block; font-size:12px;" data-idx="${idx}" data-key="consRate" type="number" step="0.5" min="0" max="99" value="${esc(it.consRate || '0')}" /> %</div>
        </div>
      </div>
    `).join('');
  }

  /** 计算单条境内料件不含税金额 */
  function calcDomesticExclScaled(it) {
    const raw = toScaled(it.amount || '0');
    const safeRaw = raw < 0n ? 0n : raw;
    const vr = toScaled(it.vatRate || '13');
    const safeVr = vr < 0n ? 0n : vr;
    return it.isTaxIncluded ? divScaled(safeRaw, SCALE + divScaled(safeVr, 100n * SCALE)) : safeRaw;
  }

  /** 渲染境内采购料件动态明细表单（仅初始化/增删/切场景/切单位时重建） */
  function renderDomesticItemRows() {
    const container = document.getElementById('domesticItemsList');
    const emptyHint = document.getElementById('domesticEmptyHint');
    const unit = state.scenario.unitMode === 'yuan' ? '元' : '万元';
    const items = state.scenario.domesticItems || [];

    if (items.length === 0) {
      container.innerHTML = '';
      emptyHint.style.display = 'flex';
      return;
    }
    emptyHint.style.display = 'none';

    container.innerHTML = items.map((it, idx) => {
      const isHn = Boolean(it.isHainanSelfProduced);
      const isTaxInc = Boolean(it.isTaxIncluded);
      const excl = calcDomesticExclScaled(it);

      return `
        <div class="item-row-card ${isHn ? 'hainan-self' : ''}" data-dom-idx="${idx}">
          <div class="item-row-top">
            <input class="input dom-field" data-idx="${idx}" data-key="name" type="text" value="${esc(it.name)}" placeholder="境内采购料件/包材名称" />
            <button class="btn-icon-danger btn-del-dom" data-idx="${idx}" type="button" title="删除料件">✕</button>
          </div>
          <div class="item-row-dom-metrics">
            <div class="field">
              <label>采购金额 (${unit})</label>
              <input class="input num dom-field" data-idx="${idx}" data-key="amount" type="number" step="0.01" min="0" value="${esc(it.amount)}" />
            </div>
            <div class="field">
              <label>国内专票税率</label>
              <select class="select dom-field" data-idx="${idx}" data-key="vatRate">
                <option value="13" ${String(it.vatRate) === '13' ? 'selected' : ''}>13%</option>
                <option value="9" ${String(it.vatRate) === '9' ? 'selected' : ''}>9%</option>
                <option value="6" ${String(it.vatRate) === '6' ? 'selected' : ''}>6%</option>
                <option value="3" ${String(it.vatRate) === '3' ? 'selected' : ''}>3%</option>
                <option value="0" ${String(it.vatRate) === '0' ? 'selected' : ''}>0%</option>
              </select>
            </div>
            <div class="field">
              <label>含税口径</label>
              <select class="select dom-bool-field" data-idx="${idx}" data-key="isTaxIncluded">
                <option value="false" ${!isTaxInc ? 'selected' : ''}>不含税到厂价</option>
                <option value="true" ${isTaxInc ? 'selected' : ''}>含增值税自动折算</option>
              </select>
            </div>
          </div>
          <div class="item-inline-hint">
            <label class="dom-hn-label" style="display:inline-flex; align-items:center; gap:6px; cursor:pointer; font-weight:600; color:${isHn ? 'var(--pass-700)' : 'var(--text-secondary)'};">
              <input type="checkbox" class="dom-chk-field" data-idx="${idx}" data-key="isHainanSelfProduced" ${isHn ? 'checked' : ''} />
              <span>🌱 属于《经认定的海南自产货物名录》（从分母扣除）</span>
            </label>
            <span class="mono">计入不含税价：<strong class="dom-excl-val">${formatScaled(excl, 2)}</strong> ${unit}</span>
          </div>
        </div>
      `;
    }).join('');
  }

  /** 一键应用海南自产料件替代方案（精确向上进位至 2 位小数且不超过普通境内料件池） */
  function applyHainanOptimize() {
    const res = state.evalResult;
    if (!res || !res.gaps.canSolveByHainanOnly) {
      showToast('当前案例无法单靠替换现有普通境内料件达标');
      return;
    }
    const domEff = res.totals.effectiveDomestic;
    const needed = res.gaps.hainanReplaceNeeded;
    const u = res.unitLabel;

    // 按 2 位小数向上取整（ceil to 0.01），并钳制在 domEff 以内确保绝不越界
    const centUnit = SCALE / 100n;
    const ceiledNeeded = ((needed + centUnit - 1n) / centUnit) * centUnit;
    const replaceScaled = ceiledNeeded > domEff ? domEff : ceiledNeeded;
    const remScaled = domEff > replaceScaled ? domEff - replaceScaled : 0n;
    const replaceStr = formatScaled(replaceScaled, 2);
    const remStr = formatScaled(remScaled, 2);

    // 保留原有的已勾选海南自产料件，将普通境内料件拆出等额替换项
    const existingHainan = (state.scenario.domesticItems || []).filter((it) => it.isHainanSelfProduced);
    const nextDom = [...existingHainan];
    if (remScaled > 0n) {
      nextDom.push({
        name: '保留普通内地采购料件（不含税）',
        amount: remStr,
        isTaxIncluded: false,
        vatRate: '13',
        isHainanSelfProduced: false
      });
    }
    nextDom.push({
      name: '经认定海南自产替代料件（琼府办34号优化）',
      amount: replaceStr,
      isTaxIncluded: false,
      vatRate: '9',
      isHainanSelfProduced: true
    });

    state.scenario.domesticItems = nextDom;
    state.scenario.hainanSelfProducedAmount = '0';
    state.activeScenarioId = 'CUSTOM';
    syncFormFromState();
    recalcAndRender();
    showToast(`已应用海南自产替代 ${replaceStr} ${u}，增值率已合法跨过 30%！`);
  }

  /** 切换单位（万元 ↔ 元）时精确同步换算全表金额，防止把 50 万元误作 50 元 */
  function convertScenarioUnitMode(newMode) {
    const oldMode = state.scenario.unitMode || 'wan';
    if (oldMode === newMode) return;
    const factor = newMode === 'yuan' ? 10000n * SCALE : SCALE / 10000n;
    const maxDp = newMode === 'yuan' ? 2 : 4;

    const scaleStr = (val) => {
      if (val === '' || val === null || val === undefined) return '';
      const s = toScaled(val);
      if (s === 0n) return '0';
      return toCleanInputNumber(mulScaled(s, factor), maxDp);
    };

    state.scenario.unitMode = newMode;
    (state.scenario.importItems || []).forEach((it) => { it.amount = scaleStr(it.amount); });
    (state.scenario.domesticItems || []).forEach((it) => { it.amount = scaleStr(it.amount); });
    if (state.scenario.hainanSelfProducedAmount && state.scenario.hainanSelfProducedAmount !== '0') {
      state.scenario.hainanSelfProducedAmount = scaleStr(state.scenario.hainanSelfProducedAmount);
    }
    if (state.scenario.salesPrice !== '' && state.scenario.salesPrice !== undefined) {
      state.scenario.salesPrice = scaleStr(state.scenario.salesPrice);
    }
    if (state.scenario.chain) {
      state.scenario.chain.upstreamImport = scaleStr(state.scenario.chain.upstreamImport);
      state.scenario.chain.upstreamDomestic = scaleStr(state.scenario.chain.upstreamDomestic);
      state.scenario.chain.upstreamTransfer = scaleStr(state.scenario.chain.upstreamTransfer);
    }

    syncFormFromState();
    syncChainInputsFromState();
    recalcAndRender();
    showToast(`已切换为「${newMode === 'yuan' ? '人民币·元' : '人民币·万元'}」，并按 1 万元 = 10,000 元精确换算全表金额`);
  }

  /** 核心重算并刷新全页面所有视图 */
  function recalcAndRender() {
    const res = evaluateScenario(state.scenario, KB);
    state.evalResult = res;

    document.getElementById('rowSubstantial')?.classList.toggle('danger-active', !state.scenario.compliance.isSubstantialProcessing);
    document.getElementById('rowFourMeasures')?.classList.toggle('danger-active', Boolean(state.scenario.compliance.isFourMeasures));

    Views.renderValidationWarnings(res);
    Views.renderVerdictHero(res, Engine, Charts);
    Views.renderDualConclusions(res, Engine);
    Views.renderCostAndGapSection(res, Engine, Charts);
    Views.updateSensitivitySandboxUI(res, state, Engine);
    Views.renderOptimizerView(res, state, Engine, Charts, {
      onApplyHainan: applyHainanOptimize,
      onSetTaxBase: (view) => {
        state.taxBaseView = view;
        recalcAndRender();
      }
    });
    Views.renderComplianceChecklist(res, KB);
    Views.renderAuditView(res, state, KB, Engine);
  }

  /** 切换顶部主视图 */
  function switchView(viewName) {
    state.activeView = viewName;
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      const isAct = btn.dataset.view === viewName;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-selected', String(isAct));
    });
    document.querySelectorAll('.view-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `view-${viewName}`);
    });
    if (viewName === 'batch') {
      Views.renderBatchView(state, KB, Engine, loadBatchRowToWorkbench);
    }
  }

  /** 将批量看板的某一票载入单票核心测算台 */
  function loadBatchRowToWorkbench(hit) {
    state.activeScenarioId = 'CUSTOM';
    state.scenario = {
      ...clone(hit.scenario),
      companyName: `批量载入演示企业 · 票号 ${hit.ticketNo}（虚构数据）`,
      productName: hit.product,
      industryCode: hit.scenario.compliance.isEncouraged ? 'HN-AGR-01' : 'NON-ENC-00',
      chain: { enabled: false, upstreamImport: '0', upstreamDomestic: '0', upstreamTransfer: '0' }
    };
    state.simDeltaPct = 0;
    state.simMatDeltaPct = 0;
    const rngSales = document.getElementById('rngSimSales');
    const rngMat = document.getElementById('rngSimMat');
    if (rngSales) rngSales.value = '0';
    if (rngMat) rngMat.value = '0';

    syncFormFromState();
    syncChainInputsFromState();
    recalcAndRender();
    switchView('workbench');
    showToast(`已将货票 ${hit.ticketNo} 载入核心测算台`);
  }

  /** 法条溯源弹窗 */
  function openCitationModal(policyId) {
    const art = policyMap[policyId] || KB.policyArticles[0];
    document.getElementById('citeModalTitle').textContent = `${art.docNo} · ${art.article}`;
    document.getElementById('citeModalSub').textContent = `生效日期：${art.effectiveDate} ｜ 核验置信度：${art.confidence} ｜ 分类：${art.tag}`;
    document.getElementById('citeModalBody').innerHTML = `
      <h4 style="margin:0 0 10px; font-size:15px; color:var(--navy-900);">${esc(art.title)}</h4>
      <div class="formula-ledger" style="margin-bottom:14px; font-size:13.5px; line-height:1.7; color:var(--text-primary);">
        ${esc(art.summary)}
      </div>
      <div style="display:flex; flex-wrap:wrap; gap:6px; margin-bottom:12px;">
        ${(art.keywords || []).map((k) => `<span class="pill pill-neutral"># ${esc(k)}</span>`).join('')}
      </div>
      <div style="font-size:12px; color:var(--text-muted);">
        资料归档编号：<code>${esc(art.sourceId)}</code> · 如遇实操细则口径争议，请结合「通关与政策 → 缺口透明台账」并咨询海口海关 12360 热线。
      </div>
    `;
    document.getElementById('modalBackdrop').classList.add('open');
    document.getElementById('citationModal').classList.add('open');
  }

  function closeCitationModal() {
    document.getElementById('modalBackdrop').classList.remove('open');
    document.getElementById('citationModal').classList.remove('open');
  }

  function isModalOpen() {
    return document.getElementById('citationModal')?.classList.contains('open');
  }

  /** AI 抽屉控制 */
  function openDrawer() {
    document.getElementById('drawerBackdrop').classList.add('open');
    document.getElementById('aiDrawer').classList.add('open');
  }

  function closeDrawer() {
    document.getElementById('drawerBackdrop').classList.remove('open');
    document.getElementById('aiDrawer').classList.remove('open');
  }

  function isDrawerOpen() {
    return document.getElementById('aiDrawer')?.classList.contains('open');
  }

  /** 更新 AI 状态指示灯 */
  function refreshAiStatusUI() {
    const cfg = AI.loadConfig();
    const hasKey = AI.hasApiKey();
    document.getElementById('aiProvider').value = cfg.provider;
    document.getElementById('aiBaseUrl').value = cfg.baseUrl;
    document.getElementById('aiModel').value = cfg.model;
    document.getElementById('aiApiKey').value = cfg.apiKey;

    const dot = document.getElementById('aiStatusDot');
    const lbl = document.getElementById('aiStatusLabel');
    const pill = document.getElementById('cfgModePill');
    if (hasKey) {
      dot.classList.add('ai-on');
      lbl.textContent = `AI · ${cfg.model.slice(0, 12)}`;
      pill.className = 'pill pill-info';
      pill.textContent = `当前：AI 增强 (${cfg.model})`;
    } else {
      dot.classList.remove('ai-on');
      lbl.textContent = '离线就绪·AI';
      pill.className = 'pill pill-pass';
      pill.textContent = '当前：100% 离线模式';
    }
  }

  /** 下载 CSV 文件 */
  function downloadTextFile(filename, content) {
    const blob = new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  /** 执行自然语言/单据抽取并载入测算台 */
  async function runExtractFromDrawer() {
    const txt = document.getElementById('inpExtractText').value.trim();
    if (!txt) return showToast('请先输入一段采购/报价描述文本');
    const btn = document.getElementById('btnRunExtract');
    btn.disabled = true;
    btn.textContent = '解析中...';
    try {
      const { mode, extracted } = await AI.extractScenarioFromText(txt, Engine);
      if (!extracted.importAmt && !extracted.salesPrice) {
        showToast('未识别出有效金额，请包含“进口料件XX万”“内销价XX万”等描述');
        return;
      }
      const domTotal = Number(extracted.domesticAmt || 0);
      const hnAmt = Number(extracted.hainanSelf || 0);
      const domItems = [];
      if (domTotal > 0) {
        if (hnAmt > 0 && hnAmt <= domTotal) {
          if (domTotal - hnAmt > 0) {
            domItems.push({ name: '解析-普通境内料件', amount: String(domTotal - hnAmt), isTaxIncluded: false, vatRate: '13', isHainanSelfProduced: false });
          }
          domItems.push({ name: '解析-经认定海南自产料件', amount: String(hnAmt), isTaxIncluded: false, vatRate: '9', isHainanSelfProduced: true });
        } else {
          domItems.push({ name: '解析-境内采购料件', amount: String(domTotal), isTaxIncluded: false, vatRate: '13', isHainanSelfProduced: false });
        }
      }
      state.activeScenarioId = 'CUSTOM';
      state.scenario = {
        companyName: '智能单据解析企业（虚构演示）',
        productName: extracted.productName || '文本解析制成品',
        industryCode: 'HN-AGR-01',
        unitMode: extracted.unitMode === 'yuan' ? 'yuan' : 'wan',
        fxRate: '1',
        importItems: [{
          name: '解析-进口料件',
          hsCode: extracted.hsCode || '',
          amount: String(extracted.importAmt || '0'),
          dutyRate: String(extracted.dutyRate || '10'),
          vatRate: '13',
          consRate: '0'
        }],
        domesticItems: domItems,
        hainanSelfProducedAmount: '0',
        salesPrice: extracted.salesPrice ? String(extracted.salesPrice) : '',
        finishedVatRate: '13',
        finishedConsRate: '0',
        compliance: {
          isEncouraged: true,
          isIndependentLegal: true,
          isFiledAndErp: true,
          isSubstantialProcessing: !extracted.isTinyProcess,
          isFourMeasures: Boolean(extracted.isFour),
          isInfoComplete: Boolean(extracted.salesPrice),
          isAeo: false
        },
        chain: { enabled: false, upstreamImport: '0', upstreamDomestic: '0', upstreamTransfer: '0' }
      };
      syncFormFromState();
      syncChainInputsFromState();
      recalcAndRender();
      switchView('workbench');
      closeDrawer();
      showToast(`${mode === 'ai' ? 'AI 语义抽取' : '离线规则解析'}完成，已交由本地 BigInt 引擎精算！`);
    } catch (err) {
      showToast(`解析失败：${err.message}`);
    } finally {
      btn.disabled = false;
      btn.textContent = '⚡ 解析并载入测算';
    }
  }

  /** 绑定全部事件监听 */
  function bindEvents() {
    // 顶部导航切换
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchView(btn.dataset.view));
    });

    // 顶部「🎬 3 分钟路演模式」一键入口
    document.getElementById('btnDirectorMode')?.addEventListener('click', () => {
      if (director) director.toggle();
    });

    // 快捷跳转商业划算度决策卡
    document.getElementById('btnJumpEconomics')?.addEventListener('click', () => {
      switchView('optimizer');
      setTimeout(() => {
        document.getElementById('economicsCardAnchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
    });

    // 情景切换按钮（事件委托）
    document.getElementById('scenarioChips').addEventListener('click', (e) => {
      const chip = e.target.closest('.scenario-chip');
      if (chip) loadScenarioById(chip.dataset.scenarioId);
    });

    // 全局法条溯源徽章、政策卡片、HS 带入、鼓励类套用（事件委托）
    document.body.addEventListener('click', (e) => {
      const citeBtn = e.target.closest('[data-cite]');
      if (citeBtn) {
        e.preventDefault();
        openCitationModal(citeBtn.dataset.cite);
        return;
      }
      const applyHsBtn = e.target.closest('.btn-apply-hs');
      if (applyHsBtn) {
        if (!state.scenario.importItems.length) {
          state.scenario.importItems.push({ name: '', hsCode: '', amount: '50', dutyRate: '0', vatRate: '13', consRate: '0' });
        }
        const first = state.scenario.importItems[0];
        first.hsCode = applyHsBtn.dataset.hs;
        first.name = applyHsBtn.dataset.name;
        first.dutyRate = applyHsBtn.dataset.duty || '0';
        first.vatRate = applyHsBtn.dataset.vat || '13';
        first.consRate = applyHsBtn.dataset.cons || '0';
        state.activeScenarioId = 'CUSTOM';
        syncFormFromState();
        recalcAndRender();
        switchView('workbench');
        showToast(`已将 ${first.name} (${first.hsCode}) 带入核心测算台`);
        return;
      }
      const applyEncBtn = e.target.closest('.btn-apply-enc');
      if (applyEncBtn) {
        const code = applyEncBtn.dataset.indCode;
        const catName = applyEncBtn.dataset.catName;
        if (code) {
          state.scenario.industryCode = code;
          state.scenario.compliance.isEncouraged = code !== 'NON-ENC-00';
          state.activeScenarioId = 'CUSTOM';
          document.getElementById('selIndustry').value = code;
          updateScenarioSelectionUI();
          recalcAndRender();
          switchView('workbench');
          showToast(`已将鼓励类产业「${catName}」套用至测算台`);
        }
      }
    });

    // 键盘可访问性：焦点在政策卡片按 Enter 打开弹窗
    document.body.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.classList && e.target.classList.contains('policy-card')) {
        const cite = e.target.dataset.cite;
        if (cite) openCitationModal(cite);
      }
    });

    // 全局 Esc 退出优先级：法条弹窗 → AI 抽屉 → 3 分钟路演导演模式
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (isModalOpen()) {
        closeCitationModal();
      } else if (isDrawerOpen()) {
        closeDrawer();
      } else if (director && director.isActive()) {
        director.exit();
        showToast('已退出 3 分钟路演导演模式');
      }
    });

    // 基本表单字段同步
    const bindInput = (id, fn) => {
      document.getElementById(id).addEventListener('input', (e) => {
        state.activeScenarioId = 'CUSTOM';
        fn(e.target.value);
        updateScenarioSelectionUI();
        recalcAndRender();
      });
    };
    bindInput('inpCompanyName', (v) => { state.scenario.companyName = v; });
    bindInput('inpProductName', (v) => { state.scenario.productName = v; });
    bindInput('inpFxRate', (v) => { state.scenario.fxRate = v; });
    bindInput('inpFinishedVat', (v) => { state.scenario.finishedVatRate = v; });
    bindInput('inpSalesPrice', (v) => {
      state.scenario.salesPrice = v;
      state.scenario.compliance.isInfoComplete = v !== '';
    });
    bindInput('inpFinishedCons', (v) => { state.scenario.finishedConsRate = v; });

    document.getElementById('selIndustry').addEventListener('change', (e) => {
      state.activeScenarioId = 'CUSTOM';
      state.scenario.industryCode = e.target.value;
      state.scenario.compliance.isEncouraged = e.target.value !== 'NON-ENC-00';
      updateScenarioSelectionUI();
      recalcAndRender();
    });

    document.getElementById('selUnitMode').addEventListener('change', (e) => {
      convertScenarioUnitMode(e.target.value);
    });

    // 合规开关
    const bindCheck = (id, key) => {
      document.getElementById(id).addEventListener('change', (e) => {
        state.activeScenarioId = 'CUSTOM';
        state.scenario.compliance[key] = e.target.checked;
        updateScenarioSelectionUI();
        recalcAndRender();
      });
    };
    bindCheck('chkFiledErp', 'isFiledAndErp');
    bindCheck('chkSubstantial', 'isSubstantialProcessing');
    bindCheck('chkFourMeasures', 'isFourMeasures');
    bindCheck('chkAeo', 'isAeo');

    // 进口料件增删改（精准局部 DOM 更新，HS 输满 8 位继续输 10 位绝不丢焦！）
    document.getElementById('btnAddImport').addEventListener('click', () => {
      state.scenario.importItems.push({ name: '新增进口料件（虚构）', hsCode: '', amount: '10', dutyRate: '10', vatRate: '13', consRate: '0' });
      state.activeScenarioId = 'CUSTOM';
      renderImportItemRows();
      updateScenarioSelectionUI();
      recalcAndRender();
    });

    document.getElementById('importItemsList').addEventListener('input', (e) => {
      const el = e.target.closest('.imp-field');
      if (!el) return;
      const idx = Number(el.dataset.idx);
      const key = el.dataset.key;
      const rowEl = el.closest('.item-row-card');
      if (!state.scenario.importItems[idx]) return;

      state.scenario.importItems[idx][key] = el.value;
      state.activeScenarioId = 'CUSTOM';

      // 即时输入边界高亮
      if (key === 'amount') {
        el.classList.toggle('input-invalid', Number(el.value) < 0);
      } else if (key === 'consRate') {
        el.classList.toggle('input-invalid', Number(el.value) < 0 || Number(el.value) >= 100);
      }

      if (key === 'hsCode' && rowEl) {
        const badgeWrap = rowEl.querySelector('.imp-hs-badge');
        if (badgeWrap) badgeWrap.innerHTML = buildImportHsBadgeHtml(el.value);
        if (el.value.replace(/\D/g, '').length >= 8) {
          const hit = searchTariffCatalog(el.value, KB);
          if (hit.exactMatch && /^\d+(\.\d+)?$/.test(String(hit.exactMatch.mfnRate))) {
            state.scenario.importItems[idx].dutyRate = String(hit.exactMatch.mfnRate);
            const dutyInput = rowEl.querySelector('.imp-duty-input');
            if (dutyInput) dutyInput.value = String(hit.exactMatch.mfnRate);
          }
        }
      }

      updateScenarioSelectionUI();
      recalcAndRender();
    });

    document.getElementById('importItemsList').addEventListener('click', (e) => {
      const btn = e.target.closest('.btn-del-imp');
      if (!btn) return;
      state.scenario.importItems.splice(Number(btn.dataset.idx), 1);
      state.activeScenarioId = 'CUSTOM';
      renderImportItemRows();
      updateScenarioSelectionUI();
      recalcAndRender();
    });

    // 境内料件增删改（精准局部 DOM 更新，实时刷新不含税价且绝不丢焦！）
    document.getElementById('btnAddDomestic').addEventListener('click', () => {
      state.scenario.domesticItems.push({ name: '新增境内采购辅料/包材', amount: '5', isTaxIncluded: false, vatRate: '13', isHainanSelfProduced: false });
      state.activeScenarioId = 'CUSTOM';
      renderDomesticItemRows();
      updateScenarioSelectionUI();
      recalcAndRender();
    });

    const onDomFieldUpdate = (e) => {
      const el = e.target;
      const idx = Number(el.dataset.idx);
      const key = el.dataset.key;
      if (Number.isNaN(idx) || !key || !state.scenario.domesticItems[idx]) return;
      const item = state.scenario.domesticItems[idx];
      const rowEl = el.closest('.item-row-card');

      if (el.classList.contains('dom-chk-field')) {
        item[key] = el.checked;
        // 清理旧显式海南自产残留字段，防止取消勾选失效
        state.scenario.hainanSelfProducedAmount = '0';
      } else if (el.classList.contains('dom-bool-field')) {
        item[key] = el.value === 'true';
      } else if (el.classList.contains('dom-field')) {
        item[key] = el.value;
        if (key === 'amount') {
          el.classList.toggle('input-invalid', Number(el.value) < 0);
        }
      }

      // 局部更新本行卡片的视觉状态与不含税金额显示（零重建 DOM）
      if (rowEl) {
        const isHn = Boolean(item.isHainanSelfProduced);
        rowEl.classList.toggle('hainan-self', isHn);
        const hnLbl = rowEl.querySelector('.dom-hn-label');
        if (hnLbl) hnLbl.style.color = isHn ? 'var(--pass-700)' : 'var(--text-secondary)';
        const exclSpan = rowEl.querySelector('.dom-excl-val');
        if (exclSpan) exclSpan.textContent = formatScaled(calcDomesticExclScaled(item), 2);
      }

      state.activeScenarioId = 'CUSTOM';
      updateScenarioSelectionUI();
      recalcAndRender();
    };
    document.getElementById('domesticItemsList').addEventListener('input', onDomFieldUpdate);
    document.getElementById('domesticItemsList').addEventListener('change', onDomFieldUpdate);
    document.getElementById('domesticItemsList').addEventListener('click', (e) => {
      const btn = e.target.closest('.btn-del-dom');
      if (!btn) return;
      state.scenario.domesticItems.splice(Number(btn.dataset.idx), 1);
      state.scenario.hainanSelfProducedAmount = '0';
      state.activeScenarioId = 'CUSTOM';
      renderDomesticItemRows();
      updateScenarioSelectionUI();
      recalcAndRender();
    });

    // 持久灵敏度双滑块（仅局部刷新数值，拖动丝滑零丢焦）
    document.getElementById('rngSimSales')?.addEventListener('input', (e) => {
      state.simDeltaPct = Number(e.target.value);
      Views.updateSensitivitySandboxUI(state.evalResult, state, Engine);
    });
    document.getElementById('rngSimMat')?.addEventListener('input', (e) => {
      state.simMatDeltaPct = Number(e.target.value);
      Views.updateSensitivitySandboxUI(state.evalResult, state, Engine);
    });
    document.getElementById('btnResetSim')?.addEventListener('click', () => {
      state.simDeltaPct = 0;
      state.simMatDeltaPct = 0;
      const rngSales = document.getElementById('rngSimSales');
      const rngMat = document.getElementById('rngSimMat');
      if (rngSales) rngSales.value = '0';
      if (rngMat) rngMat.value = '0';
      Views.updateSensitivitySandboxUI(state.evalResult, state, Engine);
    });

    // 视图 2 持久累计码输入框（仅监听静态 DOM，输入连续多位数绝不丢焦！）
    const syncChainStateFromInputs = () => {
      const prev = state.scenario.chain || {};
      state.scenario.chain = {
        ...prev,
        upstreamName: prev.upstreamName || '海南洋浦上游初加工厂（虚构数据）',
        enabled: Boolean(document.getElementById('chkChainEnable')?.checked),
        upstreamImport: document.getElementById('inpChainImp')?.value ?? '0',
        upstreamDomestic: document.getElementById('inpChainDom')?.value ?? '0',
        upstreamTransfer: document.getElementById('inpChainTrans')?.value ?? '0'
      };
      state.activeScenarioId = 'CUSTOM';
      updateScenarioSelectionUI();
      recalcAndRender();
    };
    document.getElementById('chkChainEnable')?.addEventListener('change', syncChainStateFromInputs);
    ['inpChainImp', 'inpChainDom', 'inpChainTrans'].forEach((id) => {
      document.getElementById(id)?.addEventListener('input', syncChainStateFromInputs);
    });

    // HS 2323 项搜索、2024 鼓励类产业关键词速查、法条过滤
    document.getElementById('inpHsSearch').addEventListener('input', (e) => Views.renderHsSearchResults(e.target.value, KB, Engine));
    document.getElementById('btnClearHsSearch').addEventListener('click', () => {
      document.getElementById('inpHsSearch').value = '';
      Views.renderHsSearchResults('', KB, Engine);
    });

    document.getElementById('inpEncSearch')?.addEventListener('input', (e) => Views.renderEncouragedCatalog(e.target.value, KB, Engine));
    document.getElementById('btnClearEncSearch')?.addEventListener('click', () => {
      const inp = document.getElementById('inpEncSearch');
      if (inp) inp.value = '';
      Views.renderEncouragedCatalog('', KB, Engine);
    });

    document.getElementById('inpPolicyFilter').addEventListener('input', (e) => Views.renderPolicyLibrary(e.target.value, KB));

    // 批量看板筛选、上传与导出
    document.querySelectorAll('.batch-filter').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.batch-filter').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.batchFilter = btn.dataset.filter;
        Views.renderBatchView(state, KB, Engine, loadBatchRowToWorkbench);
      });
    });

    document.getElementById('btnDownloadBatchTpl').addEventListener('click', () => {
      const headers = ['ticketNo', 'product', 'hsCode', 'importMat', 'domesticMat', 'hainanSelf', 'salesPrice', 'dutyRate', 'vatRate', 'consRate', 'encouraged', 'substantial', 'fourMeasures'];
      const lines = [headers.join(',')].concat(
        KB.batchSampleRows.map((r) => headers.map((h) => `"${String(r[h] || '').replace(/"/g, '""')}"`).join(','))
      );
      downloadTextFile('海南加工增值_批量测算模板_虚构数据.csv', lines.join('\n'));
      showToast('已下载 CSV 模板（含 8 票标准演示数据）');
    });

    document.getElementById('btnExportBatchResult').addEventListener('click', () => {
      const evaluated = evaluateBatchRows(state.batchRows, KB);
      const headers = ['货票号(虚构)', '商品名称', 'HS编码', '进口料件(万)', '有效境内料件(万)', '内销价(万)', '精确增值率', '比例达标', '合规通过', '最终裁决', '提价缺口(万)', '可免进口关税(万)'];
      const lines = [headers.join(',')].concat(
        evaluated.map((e) => {
          const r = e.result;
          return [
            e.ticketNo, e.product, e.hsCode,
            formatScaled(r.totals.totalImport, 2),
            formatScaled(r.totals.effectiveDomestic, 2),
            formatScaled(r.totals.salesPrice, 2),
            r.ratio.rawRatioPctStr,
            r.ratio.qualified ? '是' : '否',
            r.compliance.allPassed ? '是' : '否',
            r.verdict.title,
            formatScaled(r.gaps.priceGap, 4),
            formatScaled(r.taxes.dutySaved, 2)
          ].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',');
        })
      );
      downloadTextFile('海南加工增值_批量测算审计结果.csv', lines.join('\n'));
      showToast('已导出带精确增值率的批量测算结果 CSV');
    });

    document.getElementById('inpBatchCsvFile').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const rows = parseCsvText(reader.result);
        if (!rows.length) {
          showToast('CSV 内容为空或格式不正确');
          return;
        }
        state.batchRows = rows;
        Views.renderBatchView(state, KB, Engine, loadBatchRowToWorkbench);
        showToast(`已成功导入 ${rows.length} 票货单并完成自动体检`);
      };
      reader.readAsText(file, 'utf-8');
      e.target.value = '';
    });

    // 打印导出审计底稿
    const triggerPrint = () => {
      switchView('audit');
      setTimeout(() => window.print(), 120);
    };
    document.getElementById('btnQuickPrint').addEventListener('click', triggerPrint);
    document.getElementById('btnPrintAudit').addEventListener('click', () => window.print());

    // 法条弹窗关闭
    document.getElementById('btnCloseModal').addEventListener('click', closeCitationModal);
    document.getElementById('modalBackdrop').addEventListener('click', closeCitationModal);

    // AI 抽屉开关与交互
    document.getElementById('btnOpenAI').addEventListener('click', openDrawer);
    document.getElementById('btnCloseAI').addEventListener('click', closeDrawer);
    document.getElementById('drawerBackdrop').addEventListener('click', closeDrawer);

    document.getElementById('aiConfigForm')?.addEventListener('submit', (e) => {
      e.preventDefault();
      AI.saveConfig({
        provider: document.getElementById('aiProvider').value,
        baseUrl: document.getElementById('aiBaseUrl').value.trim(),
        model: document.getElementById('aiModel').value.trim(),
        apiKey: document.getElementById('aiApiKey').value.trim()
      });
      refreshAiStatusUI();
      showToast(AI.hasApiKey() ? '已保存配置，AI 增强模式已激活' : '未填写 Key，保持 100% 离线模式');
    });

    document.getElementById('btnClearAiKey').addEventListener('click', () => {
      const cfg = AI.loadConfig();
      AI.saveConfig({ ...cfg, apiKey: '' });
      refreshAiStatusUI();
      showToast('已清空 Key，切回 100% 离线零依赖模式');
    });

    document.getElementById('btnFillExtractExample').addEventListener('click', () => {
      document.getElementById('inpExtractText').value =
        '我们公司进口原料80万元（关税10%，HS编码03057200），境内采购辅料20万元，其中海南自产3万元，打算按126.8万元卖到内地，帮忙算一下能不能免关税。';
    });

    document.getElementById('btnRunExtract').addEventListener('click', runExtractFromDrawer);

    // 政策问答
    const sendChat = async (questionText) => {
      const q = String(questionText || document.getElementById('inpChatQuestion').value).trim();
      if (!q) return;
      const log = document.getElementById('aiChatLog');
      log.innerHTML += `<div class="chat-msg user">${esc(q)}</div>`;
      document.getElementById('inpChatQuestion').value = '';
      const loadingEl = document.createElement('div');
      loadingEl.className = 'chat-msg bot';
      loadingEl.textContent = AI.hasApiKey() ? '正在结合本地封关政策库生成 AI 回答...' : '正在检索本地政策法条库...';
      log.appendChild(loadingEl);
      log.scrollTop = log.scrollHeight;

      try {
        const res = state.evalResult;
        const summary = `产品:${state.scenario.productName}，精确增值率:${res.ratio.effectiveRawPctStr}，裁决:${res.verdict.title}，单批关税:${formatScaled(res.taxes.dutySaved, 2)}${res.unitLabel}`;
        const reply = await AI.askPolicyQuestion(q, summary, KB);
        loadingEl.innerHTML = esc(reply.answer).replace(/\n/g, '<br/>');
      } catch (err) {
        loadingEl.textContent = `调用失败（请检查网络/Key 或清空 Key 切回离线模式）：${err.message}`;
      }
      log.scrollTop = log.scrollHeight;
    };

    document.getElementById('btnSendChat').addEventListener('click', () => sendChat());
    document.getElementById('inpChatQuestion').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') sendChat();
    });
    document.querySelectorAll('.quick-q').forEach((btn) => {
      btn.addEventListener('click', () => sendChat(btn.dataset.q));
    });
  }

  /** 初始化应用 */
  function init() {
    // 填充 2024 鼓励类产业下拉框
    const selInd = document.getElementById('selIndustry');
    selInd.innerHTML = KB.encouragedIndustries.map((ind) =>
      `<option value="${esc(ind.code)}">${esc(ind.name)}</option>`
    ).join('');

    // 初始化 3 分钟决赛路演导演模式上下文
    if (DirectorLib) {
      director = DirectorLib.createDirector({
        switchView,
        loadScenario: loadScenarioById,
        getScenarioId: () => state.activeScenarioId,
        openModal: openCitationModal,
        closeModal: closeCitationModal,
        closeAI: closeDrawer,
        showToast,
        applyHainanOptimize,
        toggleTaxBaseView: () => {
          state.taxBaseView = state.taxBaseView === 'finished' ? 'material' : 'finished';
          recalcAndRender();
          showToast(`已切换 G-009 增消税基数：${state.taxBaseView === 'finished' ? '制成品内销价（实务主流）' : '进口料件原值（对照视角）'}`);
        },
        demoHsSearch: (q) => {
          const inp = document.getElementById('inpHsSearch');
          if (inp) inp.value = q;
          Views.renderHsSearchResults(q, KB, Engine);
        },
        openAIWithExample: () => {
          openDrawer();
          const txt = document.getElementById('inpExtractText');
          if (txt) {
            txt.value = '我们公司进口原料80万元（关税10%，HS编码03057200），境内采购辅料20万元，其中海南自产3万元，打算按126.8万元卖到内地，帮忙算一下能不能免关税。';
          }
        },
        triggerExtractRun: () => {
          runExtractFromDrawer();
        }
      });
    }

    initScenarioChips();
    bindEvents();
    refreshAiStatusUI();
    Views.renderHsSearchResults('', KB, Engine);
    Views.renderEncouragedCatalog('', KB, Engine);
    Views.renderPolicyLibrary('', KB);
    Views.renderKnownGapsTable(KB);
    // 首屏静默加载 P1（不弹黑条 Toast 遮挡公式）
    loadScenarioById('P1', { silent: true });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
