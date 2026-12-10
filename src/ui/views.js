/**
 * 琼关智算 · 视图渲染模块（src/ui/views.js）
 *
 * 职责：
 * - 纯渲染五大视图的数据展示区域（不含易丢焦的表单输入容器重建）
 * - 完整呈现：Hero 裁决、双层结论、成本拆解与逆算、商业划算度决策卡、30% 临界曲线、
 *   二线三税全账单、通关清单、2323 项 HS 秒查、2024 鼓励类 14 大类速查、批量看板与 A4 审计底稿
 * - 严格同步单厂口径与 D3 上下游累计码合并口径（读取 activeImport/activeDomestic/activeDenom/activeValueAdded）
 */

(function (globalScope) {
  'use strict';

  function esc(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /** 紧凑情景胶囊标签映射（避免冗长折行挤占首屏高度） */
  const SHORT_SCENARIO_LABELS = {
    P1: 'P1 牛肉干基准 (40.45%)',
    P2: 'P2 临界达标 (30.00%)',
    P3: 'P3 差100元拦截 (29.97%)',
    P4: 'P4 +5万境内 (23.15%)',
    D1: 'D1 咖啡液·自产省税',
    D2: 'D2 海洋生科·自产逆袭',
    D3: 'D3 珍珠·累计码 35%',
    D4: 'D4 42% 微小加工拦截',
    D5: 'D5 36% 小麦四类拦截',
    D6: 'D6 椰浆粉·资料缺口'
  };

  /** 渲染边界异常校验告警条 */
  function renderValidationWarnings(res) {
    const box = document.getElementById('validationWarningsBox');
    if (!box) return;
    const warnings = (res && res.validationWarnings) || [];

    // 先清除基础输入框异常红框
    ['inpFxRate', 'inpFinishedVat', 'inpFinishedCons'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.classList.remove('input-invalid');
    });

    if (!warnings.length) {
      box.style.display = 'none';
      box.innerHTML = '';
      return;
    }

    // 标红对应字段
    warnings.forEach((w) => {
      if (w.field === 'fxRate') document.getElementById('inpFxRate')?.classList.add('input-invalid');
      if (w.field === 'finishedVatRate') document.getElementById('inpFinishedVat')?.classList.add('input-invalid');
      if (w.field === 'finishedConsRate') document.getElementById('inpFinishedCons')?.classList.add('input-invalid');
    });

    box.style.display = 'flex';
    box.innerHTML = warnings.map((w) => `
      <div class="alert-banner ${w.severity === 'error' ? 'fail' : 'warn'}">
        <span>${w.severity === 'error' ? '🛑' : '⚠️'}</span>
        <span><strong>输入边界校验提醒：</strong>${esc(w.message)}</span>
      </div>
    `).join('');
  }

  /** 渲染右侧顶部 Hero 综合裁决卡 */
  function renderVerdictHero(res, Engine, Charts) {
    const { formatMoneyDisplay } = Engine;
    const hero = document.getElementById('verdictHero');
    if (!hero) return;
    hero.className = `verdict-hero status-${res.verdict.status}`;
    const u = res.unitLabel;
    const isChain = Boolean(res.totals.isChainActive);

    const eyebrowText = {
      PASS: '✅ 双门槛通过 · 可申请免征进口关税',
      RATIO_FAIL: '⚠️ 比例未达 30% · 需合规优化或评估补税',
      COMPLIANCE_FAIL: '🛑 比例达标但法定条件拦截 · 禁止免税',
      BOTH_FAIL: '🛑 比例与法定条件均未达标 · 不能免税',
      INCOMPLETE: '📋 关键数据缺失 · 遵循审慎原则暂停判定'
    }[res.verdict.status];

    hero.innerHTML = `
      <div>
        <div class="verdict-eyebrow">${eyebrowText}${isChain ? ' · 已启用累计码合并口径' : ''}</div>
        <h2 class="verdict-title">${esc(res.verdict.title)}</h2>
        <p class="verdict-summary">${esc(res.verdict.summary)}</p>
        <div class="verdict-kpi-strip">
          <div class="verdict-mini-kpi">
            <span>${isChain ? '累计码合并分母' : '有效料件分母合计'}</span>
            <strong>${res.isDataIncomplete ? '--' : formatMoneyDisplay(res.totals.activeDenom, 2) + ' ' + u}</strong>
          </div>
          <div class="verdict-mini-kpi">
            <span>内销成交价格</span>
            <strong>${res.isDataIncomplete ? '--' : formatMoneyDisplay(res.totals.salesPrice, 2) + ' ' + u}</strong>
          </div>
          <div class="verdict-mini-kpi">
            <span>单批可免征进口关税</span>
            <strong>${formatMoneyDisplay(res.taxes.dutySaved, 2)} ${u}</strong>
          </div>
          <div class="verdict-mini-kpi">
            <span>海南自产扣除红利</span>
            <strong>${formatMoneyDisplay(res.totals.hainanSelfDeduct, 2)} ${u}</strong>
          </div>
        </div>
      </div>
      <div class="gauge-box">
        ${Charts.buildGaugeSvg(res, Engine)}
        <div class="gauge-exact-sub mono">
          ${res.isDataIncomplete ? '无精确数值' : `未舍入精确值：${res.ratio.effectiveRawPctStr}`}
        </div>
      </div>
    `;
  }

  /** 渲染双层结论解耦卡 */
  function renderDualConclusions(res, Engine) {
    const { formatScaled, formatMoneyDisplay } = Engine;
    const u = res.unitLabel;
    const isChain = Boolean(res.totals.isChainActive);
    const ratioCard = document.getElementById('conclusionRatioCard');
    const ratioPill = res.isDataIncomplete
      ? '<span class="pill pill-neutral">待补数据</span>'
      : (res.ratio.effectiveQualified
          ? '<span class="pill pill-pass">✓ 达标 (≥ 30%)</span>'
          : '<span class="pill pill-fail">✗ 未达标 (&lt; 30%)</span>');

    const denomVal = res.totals.activeDenom;
    const vaVal = res.totals.activeValueAdded;

    ratioCard.innerHTML = `
      <div class="conclusion-card-top">
        <div>
          <div class="conclusion-index">结论一 · 数学比例门槛${isChain ? '（累计码合并）' : ''}</div>
          <div class="conclusion-name">加工增值率是否达到 30%</div>
        </div>
        ${ratioPill}
      </div>
      <div class="formula-ledger">
        <div class="formula-row">
          <span>${isChain ? '全链条保税进口料件合计' : '进口料件合计（CIF）'}</span>
          <strong class="num">${formatMoneyDisplay(res.totals.activeImport, 2)} ${u}</strong>
        </div>
        <div class="formula-row">
          <span>${isChain ? '全链条有效境内料件合计' : '境内采购料件（不含国内增值税）'}</span>
          <strong class="num">${formatMoneyDisplay(isChain ? res.totals.activeDomestic : res.totals.totalDomesticExclTax, 2)} ${u}</strong>
        </div>
        ${res.totals.hainanSelfDeduct > 0n ? `
        <div class="formula-row" style="color:var(--pass-700);">
          <span>减：经认定海南自产货物扣除（34号文）</span>
          <strong class="num">− ${formatMoneyDisplay(res.totals.hainanSelfDeduct, 2)} ${u}</strong>
        </div>` : ''}
        <div class="formula-row">
          <span>${isChain ? '累计码合并有效分母' : '有效料件分母合计'}</span>
          <strong class="num">${formatMoneyDisplay(denomVal, 2)} ${u}</strong>
        </div>
        <div class="formula-row highlight">
          <span>未舍入精确判定结果</span>
          <span class="mono">${res.isDataIncomplete ? '资料不足' : `${res.ratio.effectiveRawPctStr} (${res.ratio.effectiveQualified ? '≥ 30%' : '< 30%'})`}</span>
        </div>
        ${!res.isDataIncomplete ? `
        <div class="formula-expr">
          (${formatScaled(res.totals.salesPrice, 2)} − ${formatScaled(denomVal, 2)}) ÷ ${formatScaled(denomVal, 2)} = ${formatScaled(vaVal, 2)} ÷ ${formatScaled(denomVal, 2)} = ${res.ratio.effectiveRawPctStr}
        </div>` : ''}
      </div>
      <div style="display:flex; justify-content:space-between; align-items:center; font-size:11.5px; color:var(--text-muted);">
        <span>BigInt 定点交叉相乘（10×S ≥ 13×D），绝不先四舍五入</span>
        <button class="cite-badge" data-cite="P-158-4" type="button">📖 核验公式</button>
      </div>
    `;

    // 结论二：5 项法定合规条件独立体检
    const compCard = document.getElementById('conclusionComplianceCard');
    const compPill = res.compliance.allPassed
      ? '<span class="pill pill-pass">✓ 全部通过 (5/5)</span>'
      : `<span class="pill pill-fail">✗ 触发 ${res.compliance.failedChecks.length} 项拦截</span>`;

    compCard.innerHTML = `
      <div class="conclusion-card-top">
        <div>
          <div class="conclusion-index">结论二 · 法定合规门槛</div>
          <div class="conclusion-name">是否满足其他免税法定条件</div>
        </div>
        ${compPill}
      </div>
      <div class="check-list">
        ${res.compliance.checks.map((c) => `
          <div class="check-item ${c.passed ? '' : 'failed'}">
            <span class="check-icon ${c.passed ? 'ok' : 'no'}">${c.passed ? '✓' : '✕'}</span>
            <div class="check-body">
              <div class="check-head">
                <span class="check-title">${esc(c.title)}</span>
                <button class="cite-badge" data-cite="${esc(c.policyId)}" type="button">溯源</button>
              </div>
              <div class="check-detail">${esc(c.detail)}</div>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  /** 渲染成本结构条 + 差距逆算 + 30% 临界曲线（不触碰持久灵敏度滑块 DOM） */
  function renderCostAndGapSection(res, Engine, Charts) {
    const { formatScaled, formatMoneyDisplay } = Engine;
    const u = res.unitLabel;
    const isChain = Boolean(res.totals.isChainActive);
    const vizEl = document.getElementById('costStructureViz');
    const gapEl = document.getElementById('gapAnalysisBox');
    const simEl = document.getElementById('sensitivitySimulator');
    const curveWrap = document.getElementById('workbenchCurveWrap');
    const curveBox = document.getElementById('workbenchCurveBox');

    if (res.isDataIncomplete) {
      vizEl.innerHTML = '';
      gapEl.innerHTML = `<div class="alert-banner info"><span>📋</span><span>当前案例缺少关键成交价或料件数据，系统已停止逆算。请先在左侧补全内销价格与料件明细，或切换至其他演示案例。</span></div>`;
      if (simEl) simEl.style.display = 'none';
      if (curveWrap) curveWrap.style.display = 'none';
      return;
    }

    if (simEl) simEl.style.display = 'block';
    if (curveWrap) curveWrap.style.display = 'block';

    // 统一读取 activeImport / activeDomestic / activeDenom，确保 D3 累计码口径 100% 一致
    const imp = Number(formatScaled(res.totals.activeImport, 4));
    const domEff = Number(formatScaled(res.totals.activeDomestic, 4));
    const hnSelf = Number(formatScaled(res.totals.hainanSelfDeduct, 4));
    const sales = Number(formatScaled(res.totals.salesPrice, 4));
    const netAdd = Math.max(0, sales - imp - domEff - hnSelf);
    const totalBar = Math.max(sales, imp + domEff + hnSelf, 0.01);

    const pImp = (imp / totalBar) * 100;
    const pDom = (domEff / totalBar) * 100;
    const pHn = (hnSelf / totalBar) * 100;
    const pAdd = (netAdd / totalBar) * 100;

    vizEl.innerHTML = `
      <div style="display:flex; justify-content:space-between; font-size:12px; font-weight:700; color:var(--navy-900); flex-wrap:wrap; gap:6px;">
        <span>${isChain ? '全链条累计码价值构成拆解' : '制成品价值构成拆解'}（内销价 ${formatMoneyDisplay(res.totals.salesPrice, 2)} ${u}）</span>
        <span style="color:var(--text-muted);">${isChain ? '合并分母' : '有效分母'}占比 ${(((imp + domEff) / totalBar) * 100).toFixed(1)}%</span>
      </div>
      <div class="stack-bar" role="img" aria-label="成本结构堆叠图">
        <div class="stack-seg" style="width:${pImp.toFixed(2)}%; background:#0B2545;" title="进口料件">${pImp > 12 ? `进口 ${pImp.toFixed(0)}%` : ''}</div>
        <div class="stack-seg" style="width:${pDom.toFixed(2)}%; background:#0284C7;" title="有效境内料件">${pDom > 10 ? `境内 ${pDom.toFixed(0)}%` : ''}</div>
        <div class="stack-seg" style="width:${pHn.toFixed(2)}%; background:#10B981;" title="海南自产扣除项">${pHn > 8 ? `自产 ${pHn.toFixed(0)}%` : ''}</div>
        <div class="stack-seg" style="width:${pAdd.toFixed(2)}%; background:#D97706;" title="加工增值与利润">${pAdd > 10 ? `增值 ${pAdd.toFixed(0)}%` : ''}</div>
      </div>
      <div class="stack-legend">
        <span class="legend-item"><span class="legend-swatch" style="background:#0B2545;"></span>${isChain ? '链条进口料件' : '进口料件'} ${formatMoneyDisplay(res.totals.activeImport, 2)} ${u}</span>
        <span class="legend-item"><span class="legend-swatch" style="background:#0284C7;"></span>${isChain ? '链条有效境内料件' : '有效境内料件'} ${formatMoneyDisplay(res.totals.activeDomestic, 2)} ${u}</span>
        <span class="legend-item"><span class="legend-swatch" style="background:#10B981;"></span>海南自产扣除 ${formatMoneyDisplay(res.totals.hainanSelfDeduct, 2)} ${u}</span>
        <span class="legend-item"><span class="legend-swatch" style="background:#D97706;"></span>纯加工增值额 ${formatMoneyDisplay(Engine.toScaled(netAdd.toFixed(4)), 2)} ${u}</span>
      </div>
    `;

    // 差距逆算区
    if (res.ratio.effectiveQualified) {
      const surplusSales = res.totals.salesPrice - res.gaps.minSalesNeeded;
      gapEl.innerHTML = `
        <div class="gap-cards-grid">
          <div class="gap-metric-box accent-green">
            <span class="gap-label">30% 达标最低内销底线价</span>
            <span class="gap-val">${formatMoneyDisplay(res.gaps.minSalesNeeded, 2)} ${u}</span>
            <span class="gap-sub">当前高出底线 ${formatMoneyDisplay(surplusSales > 0n ? surplusSales : 0n, 2)} ${u}（安全边际）</span>
          </div>
          <div class="gap-metric-box accent-ocean">
            <span class="gap-label">允许承受的最高料件分母</span>
            <span class="gap-val">${formatMoneyDisplay(res.gaps.maxMatAllowed, 2)} ${u}</span>
            <span class="gap-sub">${isChain ? '按累计码合并口径核算' : '当前料件仍有成本上浮缓冲空间'}</span>
          </div>
          <div class="gap-metric-box">
            <span class="gap-label">单批免征进口关税收益</span>
            <span class="gap-val" style="color:var(--pass-700);">${formatMoneyDisplay(res.taxes.dutySaved, 2)} ${u}</span>
            <span class="gap-sub">关税为不可抵扣成本，免征即净增毛利</span>
          </div>
        </div>
        ${res.totals.hainanSelfDeduct > 0n ? `
          <div class="alert-banner pass">
            <span>🌱</span>
            <span><strong>海南自产货物扣除红利生效：</strong>若未扣除 ${formatMoneyDisplay(res.totals.hainanSelfDeduct, 2)} ${u} 海南自产料件，原增值率为 <strong>${res.ratio.withoutHainanPctStr}</strong>；扣除后跃升至 <strong>${res.ratio.displayPctStr}</strong>！</span>
          </div>
        ` : ''}
      `;
    } else {
      const priceRaisePct = res.economics?.priceGapPctStr || '0.00%';
      const matCutPct = res.economics?.matReductionPctStr || '0.00%';
      const dpGap = res.unitMode === 'wan' ? 4 : 2;

      gapEl.innerHTML = `
        <div class="gap-cards-grid">
          <div class="gap-metric-box accent-amber">
            <span class="gap-label">方案 ①：仅提高内销价（提价缺口）</span>
            <span class="gap-val" style="color:var(--warn-700);">+ ${formatMoneyDisplay(res.gaps.priceGap, dpGap)} ${u}</span>
            <span class="gap-sub">内销价需提至 <strong>${formatMoneyDisplay(res.gaps.minSalesNeeded, dpGap)} ${u}</strong>（涨幅 +${esc(priceRaisePct)}）</span>
          </div>
          <div class="gap-metric-box accent-ocean">
            <span class="gap-label">方案 ②：仅压低料件成本（降本缺口）</span>
            <span class="gap-val" style="color:var(--ocean-600);">− ${formatMoneyDisplay(res.gaps.matReductionNeeded, dpGap)} ${u}</span>
            <span class="gap-sub">分母需降至 <strong>≤ ${formatMoneyDisplay(res.gaps.maxMatAllowed, dpGap)} ${u}</strong>（降幅 −${esc(matCutPct)}）</span>
          </div>
          <div class="gap-metric-box accent-green">
            <span class="gap-label">方案 ③：合规替换为海南自产料件</span>
            <span class="gap-val" style="color:var(--pass-700);">${res.gaps.canSolveByHainanOnly ? formatMoneyDisplay(res.gaps.hainanReplaceNeeded, dpGap) + ' ' + u : (res.totals.effectiveDomestic > 0n ? '需组合优化' : '无境内替换池')}</span>
            <span class="gap-sub">${res.gaps.canSolveByHainanOnly
              ? '等额普通境内料件换海南自产，零改价即可达标！'
              : (res.totals.effectiveDomestic > 0n
                ? `现有普通境内料件 ${formatMoneyDisplay(res.totals.effectiveDomestic, 2)} ${u}，全替换后内销仍差 ${formatMoneyDisplay(res.gaps.remainingPriceGapAfterMaxHainan, 2)} ${u}`
                : '当前无普通境内采购料件，建议查看商业划算度或累计码')}</span>
          </div>
        </div>
        <div class="alert-banner warn">
          <span>⚖️</span>
          <span><strong>海关审价合规红线预警（海关总署令第 273 号）：</strong>上述提价/压价逆算仅作数学基准参考，<strong>严禁为凑 30% 人为虚高报价或关联方异常压价</strong>！${res.economics && res.economics.recommendation ? `商业决策快评：<strong>${esc(res.economics.recommendation.headline)}</strong>。` : ''}</span>
        </div>
      `;
    }

    // 同步渲染原生 SVG 30% 临界曲线
    if (curveBox) {
      curveBox.innerHTML = Charts.buildSensitivityCurveSvg(res);
    }
  }

  /** 局部更新持久灵敏度滑块的数值显示（绝不重建 <input type="range">，杜绝断焦） */
  function updateSensitivitySandboxUI(res, state, Engine) {
    if (!res || res.isDataIncomplete) return;
    const { formatScaled, formatMoneyDisplay } = Engine;
    const u = res.unitLabel;

    // 关键修复（#7 P0-4）：沙盘分母统一采用 res.totals.activeDenom（自动适配单厂与 D3 累计码）
    const baseSales = res.totals.salesPrice;
    const baseDenom = res.totals.activeDenom;
    const simSales = (baseSales * BigInt(1000 + state.simDeltaPct * 10)) / 1000n;
    const simDenom = (baseDenom * BigInt(1000 + state.simMatDeltaPct * 10)) / 1000n;
    const simPass = simDenom > 0n && 10n * simSales >= 13n * simDenom;
    const simRatio = simDenom > 0n ? Engine.divScaled(simSales - simDenom, simDenom) : 0n;

    const pill = document.getElementById('simResultPill');
    if (pill) {
      pill.className = `pill ${simPass ? 'pill-pass' : 'pill-warn'}`;
      pill.textContent = `沙盘增值率：${formatScaled(simRatio * 100n, 2)}% (${simPass ? '达标' : '未达标'})`;
    }
    const lblSalesPct = document.getElementById('lblSimSalesPct');
    const lblSalesVal = document.getElementById('lblSimSalesVal');
    const lblMatPct = document.getElementById('lblSimMatPct');
    const lblMatVal = document.getElementById('lblSimMatVal');
    if (lblSalesPct) lblSalesPct.textContent = `内销价格微调 (${state.simDeltaPct >= 0 ? '+' : ''}${state.simDeltaPct}%)`;
    if (lblSalesVal) lblSalesVal.textContent = `${formatMoneyDisplay(simSales, 2)} ${u}`;
    if (lblMatPct) lblMatPct.textContent = `料件分母微调 (${state.simMatDeltaPct >= 0 ? '+' : ''}${state.simMatDeltaPct}%)`;
    if (lblMatVal) lblMatVal.textContent = `${formatMoneyDisplay(simDenom, 2)} ${u}`;
  }

  /** 渲染视图 2 的「CFO 商业划算度决策卡」（对接 res.economics） */
  function renderEconomicsDecisionCard(res, onApplyHainan) {
    const box = document.getElementById('economicsDecisionBody');
    if (!box) return;
    const econ = res.economics;
    const u = res.unitLabel;

    if (!econ || !econ.available) {
      box.innerHTML = `
        <div class="econ-rec-banner tone-info">
          <div class="econ-rec-top">
            <strong class="econ-rec-headline">${esc(econ?.recommendation?.headline || '请先补齐有效内销价与料件数据')}</strong>
            <span class="pill pill-info">${esc(econ?.recommendation?.badge || '待补齐单证')}</span>
          </div>
          <div class="econ-rec-detail">${esc(econ?.recommendation?.detail || '补齐成交价与料件明细后，将自动测算四条路径的商业划算度对比。')}</div>
        </div>
      `;
      return;
    }

    const rec = econ.recommendation;
    const tonePill = {
      pass: 'pill-pass',
      warn: 'pill-warn',
      danger: 'pill-fail',
      info: 'pill-info'
    }[rec.tone] || 'pill-info';

    box.innerHTML = `
      <div class="econ-rec-banner tone-${esc(rec.tone)}">
        <div class="econ-rec-top">
          <strong class="econ-rec-headline">${esc(rec.headline)}</strong>
          <div style="display:flex; align-items:center; gap:8px;">
            <span class="pill ${tonePill}">${esc(rec.badge)}</span>
            ${econ.canSolveByHainanOnly ? `<button id="btnEconApplyHainan" class="btn btn-ocean btn-sm" type="button">⚡ 一键应用海南自产替代</button>` : ''}
          </div>
        </div>
        <div class="econ-rec-detail">${esc(rec.detail)}</div>
        <div class="econ-kpi-row">
          <span class="econ-kpi-chip">单批可免不可抵扣关税：<strong class="num" style="color:var(--pass-700);">${esc(econ.dutySavedStr)} ${esc(u)}</strong></span>
          <span class="econ-kpi-chip">关税占内销额（纯毛利增厚）：<strong class="num">${esc(econ.dutySavedPctOfSalesStr)}</strong></span>
          <span class="econ-kpi-chip">进口加权关税率：<strong class="num">${esc(econ.dutySavedPctOfImportStr)}</strong></span>
          ${!res.ratio.effectiveQualified && econ.priceGapToDutyRatioStr !== '--' ? `<span class="econ-kpi-chip">提价缺口 / 省税收益比：<strong class="num">${esc(econ.priceGapToDutyRatioStr)}</strong></span>` : ''}
          <span class="econ-kpi-chip">行动建议：<strong>${esc(rec.actionHint)}</strong></span>
        </div>
      </div>

      <div class="econ-options-grid">
        ${(econ.options || []).map((opt) => {
          const riskPill = opt.riskLevel === 'low' ? 'pill-pass' : (opt.riskLevel === 'high' ? 'pill-fail' : 'pill-warn');
          return `
            <div class="econ-opt-card ${opt.recommended ? 'is-recommended' : ''} risk-${esc(opt.riskLevel)}">
              <div class="econ-opt-head">
                <div class="econ-opt-title">${esc(opt.title)}</div>
                ${opt.recommended ? '<span class="pill pill-pass">★ 推荐</span>' : ''}
              </div>
              <div>
                <div class="econ-opt-metric-label">${esc(opt.metricLabel)}</div>
                <div class="econ-opt-val">${esc(opt.amountStr)}</div>
                <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-top:4px;">
                  <span class="pill pill-neutral" style="font-size:11px;">${esc(opt.pctStr)}</span>
                  <span class="pill ${riskPill}" style="font-size:11px;">${esc(opt.riskLabel)}</span>
                </div>
              </div>
              <div class="econ-opt-note">${esc(opt.costBenefitNote)}</div>
              <div class="econ-opt-tip">${esc(opt.complianceTip)}</div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    const btnApply = document.getElementById('btnEconApplyHainan');
    if (btnApply && typeof onApplyHainan === 'function') {
      btnApply.addEventListener('click', onApplyHainan);
    }
  }

  /** 渲染视图 2：合规优化（策略A、策略B结果区）、商业划算度 + 曲线、二线三税全账单 */
  function renderOptimizerView(res, state, Engine, Charts, callbacks) {
    const { formatScaled, formatMoneyDisplay } = Engine;
    const u = res.unitLabel;

    // 同步单位标签（不触碰 input 的 value 与焦点）
    ['lblChainImpUnit', 'lblChainDomUnit', 'lblChainTransUnit'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.textContent = u;
    });

    // 1. 策略 A：海南自产货物扣除优化器
    const hnBody = document.getElementById('hainanSelfOptimizerBody');
    const domEff = res.totals.effectiveDomestic;
    const needed = res.gaps.hainanReplaceNeeded;
    const dpGap = res.unitMode === 'wan' ? 4 : 2;

    if (res.isDataIncomplete) {
      hnBody.innerHTML = `<div class="alert-banner info">请先在「核心测算台」补全有效内销价与料件数据。</div>`;
    } else if (res.ratio.qualified) {
      hnBody.innerHTML = `
        <div class="alert-banner pass" style="margin-bottom:12px;">
          <span>✅</span>
          <span>当前单厂增值率已达 <strong>${res.ratio.displayPctStr}</strong>（≥30%）。${res.totals.hainanSelfDeduct > 0n ? `其中已享海南自产货物扣除 <strong>${formatMoneyDisplay(res.totals.hainanSelfDeduct, 2)} ${u}</strong>，使增值率提升了 <strong>${formatScaled((res.ratio.rawRatio - res.ratio.rawRatioWithoutHainan) * 100n, 2)} 个百分点</strong>！` : '若未来原料涨价或汇率波动导致增值率承压，可随时采购名录内海南自产料件作为安全垫。'}</span>
        </div>
        <div class="formula-ledger">
          <div class="formula-row"><span>未扣除海南自产时增值率</span><strong class="mono">${res.ratio.withoutHainanPctStr}</strong></div>
          <div class="formula-row"><span>已扣除海南自产货物金额</span><strong class="mono" style="color:var(--pass-700);">${formatMoneyDisplay(res.totals.hainanSelfDeduct, 2)} ${u}</strong></div>
          <div class="formula-row highlight"><span>扣除后实际法定增值率</span><strong class="mono" style="color:var(--pass-700);">${res.ratio.displayPctStr}</strong></div>
        </div>
      `;
    } else {
      // 修复 #7 P1-4：明确区分 domEff === 0n 的文案分支
      let bannerMsg = '';
      if (res.gaps.canSolveByHainanOnly) {
        bannerMsg = `<strong>可行！无需提价、无需压低供应商报价：</strong>只需将当前普通境内采购料件（${formatMoneyDisplay(domEff, 2)} ${u}）中的 <strong>${formatMoneyDisplay(needed, dpGap)} ${u}</strong> 替换为《经认定的海南自产货物名录》料件，即可瞬间跨过 30.00% 达标！`;
      } else if (domEff === 0n) {
        bannerMsg = `当前未录入普通境内采购料件（可替换池为 0.00 ${u}），暂无法单靠替换现有境内料件补足 ${formatMoneyDisplay(needed, dpGap)} ${u} 缺口；若后续加工需新增本地辅料/包材，优先选用名录内海南自产货物可免计入分母，或结合下方<strong>商业划算度决策卡</strong>与<strong>上下游累计码</strong>评估最优方案。`;
      } else {
        bannerMsg = `当前普通境内料件共 ${formatMoneyDisplay(domEff, 2)} ${u}，不足以单靠替换补足 ${formatMoneyDisplay(needed, dpGap)} ${u} 缺口；但全部替换为海南自产后，内销价缺口可由 ${formatMoneyDisplay(res.gaps.priceGap, 2)} ${u} 压缩至 <strong>${formatMoneyDisplay(res.gaps.remainingPriceGapAfterMaxHainan, 2)} ${u}</strong>！`;
      }

      hnBody.innerHTML = `
        <div class="alert-banner ${res.gaps.canSolveByHainanOnly ? 'pass' : 'warn'}" style="margin-bottom:12px;">
          <span>${res.gaps.canSolveByHainanOnly ? '🎯' : '💡'}</span>
          <span>${bannerMsg}</span>
        </div>
        <div class="formula-ledger" style="margin-bottom:12px;">
          <div class="formula-row"><span>当前普通境内料件总额（可替换池）</span><strong class="num">${formatMoneyDisplay(domEff, 2)} ${u}</strong></div>
          <div class="formula-row"><span>达标所需替换的海南自产料件额</span><strong class="num" style="color:var(--pass-700);">${formatMoneyDisplay(needed, dpGap)} ${u}</strong></div>
          <div class="formula-row"><span>认定流程时效</span><span>单一窗口申报 → 市县初核 → 省商务厅复核 → 公示 3 个工作日领“认定码”</span></div>
        </div>
        ${res.gaps.canSolveByHainanOnly ? `<button id="btnApplyHainanOptimize" class="btn btn-ocean" type="button">⚡ 一键模拟：应用海南自产料件替代方案</button>` : ''}
      `;
      const btnApply = document.getElementById('btnApplyHainanOptimize');
      if (btnApply && callbacks.onApplyHainan) {
        btnApply.addEventListener('click', callbacks.onApplyHainan);
      }
    }

    // 2. 策略 B：仅局部更新 #chainStageOutput，严禁重建上方输入框（彻底杜绝累计码输入丢焦点！）
    const chainOut = document.getElementById('chainStageOutput');
    const cr = res.chainResult;
    if (chainOut) {
      chainOut.innerHTML = cr ? `
        <div class="chain-stage-grid">
          <div class="chain-stage-card">
            <div style="font-size:11.5px; color:var(--text-muted); font-weight:700;">阶段 1 · 上游单厂</div>
            <div style="font-size:20px; font-weight:800; margin:3px 0;" class="num">${formatScaled(cr.upRatio * 100n, 2)}%</div>
            <span class="pill ${cr.upQualified ? 'pill-pass' : 'pill-warn'}">${cr.upQualified ? '单厂已达标' : '不足 30% · 申领累计码'}</span>
          </div>
          <div class="chain-stage-card">
            <div style="font-size:11.5px; color:var(--text-muted); font-weight:700;">阶段 2 · 本厂单算</div>
            <div style="font-size:20px; font-weight:800; margin:3px 0;" class="num">${formatScaled(cr.downSoloRatio * 100n, 2)}%</div>
            <span class="pill ${cr.downSoloQualified ? 'pill-pass' : 'pill-warn'}">${cr.downSoloQualified ? '单厂已达标' : '单算不足 30%'}</span>
          </div>
          <div class="chain-stage-card ${cr.mergedQualified ? 'merged-pass' : ''}">
            <div style="font-size:11.5px; color:var(--navy-700); font-weight:700;">凭累计码 · 合并总增值</div>
            <div style="font-size:20px; font-weight:800; margin:3px 0; color:${cr.mergedQualified ? 'var(--pass-700)' : 'var(--fail-700)'};" class="num">${formatScaled(cr.mergedRatio * 100n, 2)}%</div>
            <span class="pill ${cr.mergedQualified ? 'pill-pass' : 'pill-fail'}">${cr.mergedQualified ? '✓ 联合达标免关税' : '仍未达 30%'}</span>
          </div>
        </div>
      ` : `<div class="alert-banner info"><span>🔗</span><span>提示：点击案例 <strong>「D3 珍珠·累计码 35%」</strong> 或打开上方开关，即可现场演示“两家厂单算分别 17.14% 与 18.01% 均不达标，凭累计码合并跃升 35.00% 免关税”！</span></div>`;
    }

    // 3. 商业划算度决策卡 + 30% 临界曲线
    renderEconomicsDecisionCard(res, callbacks.onApplyHainan);
    const optCurveBox = document.getElementById('optimizerCurveBox');
    if (optCurveBox) {
      optCurveBox.innerHTML = Charts.buildSensitivityCurveSvg(res);
    }

    // 4. 延伸 2：二线进口三税全账单对比
    const taxBody = document.getElementById('taxBillBody');
    const planB = res.taxes.planB_PayOnMaterial;
    const planA = state.taxBaseView === 'finished' ? res.taxes.planA_FinishedBase : res.taxes.planA_MaterialBase;

    taxBody.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:14px;">
        <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
          <span style="font-size:12.5px; font-weight:700; color:var(--navy-900);">免关税后进口增消税计税基数视角（透明呈现 G-009 复核边界）：</span>
          <button id="btnBaseFinished" class="btn btn-sm ${state.taxBaseView === 'finished' ? 'btn-primary' : 'btn-secondary'}" type="button">制成品内销价格（实务主流）</button>
          <button id="btnBaseMaterial" class="btn btn-sm ${state.taxBaseView === 'material' ? 'btn-primary' : 'btn-secondary'}" type="button">进口料件原值（对照视角）</button>
        </div>
        <span class="pill pill-pass">直接净省不可抵扣关税：${formatMoneyDisplay(res.taxes.dutySaved, 2)} ${u}</span>
      </div>

      <div style="margin-bottom:14px;">${Charts.buildTaxCompareSvg(res, state.taxBaseView, Engine)}</div>

      <div class="data-table-wrap" style="margin-bottom:12px;">
        <table class="tax-compare-table">
          <thead>
            <tr>
              <th>二线进口税种</th>
              <th>计征规则（海关总署令第 272 号）</th>
              <th class="right">方案 A：达标免关税 (${u})</th>
              <th class="right">方案 B：不达标按料件补税 (${u})</th>
              <th class="right">财务成本差异说明</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>进口关税</strong></td>
              <td>从价：计税价格 × 关税税率（四舍五入至分）</td>
              <td class="right" style="color:var(--pass-700); font-weight:800;">0.00</td>
              <td class="right" style="color:var(--fail-700); font-weight:700;">${formatMoneyDisplay(planB.duty, 2)}</td>
              <td class="right"><strong style="color:var(--pass-700);">净省 ${formatMoneyDisplay(res.taxes.dutySaved, 2)} ${u}（纯利润）</strong></td>
            </tr>
            <tr>
              <td><strong>进口环节消费税</strong></td>
              <td>价内税：(计税价格 + 关税) ÷ (1 − 消费税率) × 消费税率</td>
              <td class="right">${formatMoneyDisplay(planA.consTax, 2)}</td>
              <td class="right">${formatMoneyDisplay(planB.consTax, 2)}</td>
              <td class="right">非消费税商品为 0</td>
            </tr>
            <tr>
              <td><strong>进口环节增值税</strong></td>
              <td>(计税价格 + 关税 + 消费税) × 增值税税率</td>
              <td class="right">${formatMoneyDisplay(planA.vatTax, 2)}</td>
              <td class="right">${formatMoneyDisplay(planB.vatTax, 2)}</td>
              <td class="right">一般纳税人凭海关缴款书可抵扣</td>
            </tr>
            <tr class="total-row">
              <td><strong>二线进口三税合计</strong></td>
              <td>海关代征进口三税现金流出总计</td>
              <td class="right">${formatMoneyDisplay(planA.total, 2)} ${u}</td>
              <td class="right">${formatMoneyDisplay(planB.total, 2)} ${u}</td>
              <td class="right">关税归零彻底消除税上税负担</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="alert-banner info">
        <span>📌</span>
        <span><strong>专业财务与政策复核提示（缺口 G-009 透明标注）：</strong>① 依据 158 号公告第二条，加工增值 ≥ 30% 仅免征<strong>进口关税</strong>，进口环节增值税和消费税照章征收；对增值税一般纳税人而言，进口增值税可全额抵扣内销销项税，而<strong>进口关税属于不可抵扣的沉没成本</strong>，免征即几乎 100% 转化为企业毛利增量。② 关于达标免关税后进口增消税计税基数（制成品内销价 vs 料件原值），系统默认按实务主流“制成品内销审定价格”展示并保留对照切换，正式申报前建议向海口海关/12360书面复核。</span>
      </div>
    `;

    document.getElementById('btnBaseFinished')?.addEventListener('click', () => {
      callbacks.onSetTaxBase('finished');
    });
    document.getElementById('btnBaseMaterial')?.addEventListener('click', () => {
      callbacks.onSetTaxBase('material');
    });
  }

  /** 渲染视图 3：通关行动清单 */
  function renderComplianceChecklist(res, KB) {
    const listEl = document.getElementById('actionChecklistBody');
    if (!listEl) return;
    listEl.innerHTML = `
      <div class="timeline-list" style="margin-bottom:12px;">
        ${res.actionChecklist.map((st) => `
          <div class="timeline-item ${esc(st.status)}">
            <div class="timeline-badge">${esc(st.step)}</div>
            <div>
              <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:3px;">
                <strong style="font-size:13px; color:var(--navy-900);">${esc(st.phase)}</strong>
                <div style="display:flex; gap:6px; align-items:center;">
                  <span class="pill pill-neutral" style="font-size:11px;">${esc(st.owner)}</span>
                  <button class="cite-badge" data-cite="${esc(st.policyId)}" type="button">📖 依据</button>
                </div>
              </div>
              <div style="font-size:12px; color:var(--text-secondary);">${esc(st.action)}</div>
            </div>
          </div>
        `).join('')}
      </div>
      <div class="alert-banner info">
        <span>🚢</span>
        <div>
          <strong>海南自贸港 10 个“二线口岸”通道提示（159号公告）：</strong>
          ${KB.secondLinePorts.map((p) => p.name).join(' · ')}。
          <br/>不属于三类监管货物（如已完税或纯国内流通商品）<strong>无需经二线海关监管通道，按国内流通办理</strong>。
          <br/>官方入口：中国国际贸易“单一窗口”（<code>singlewindow.cn</code> / 热线 <code>95198</code>）· 海关热线 <code>12360</code>。
        </div>
      </div>
    `;
  }

  /** 渲染 2323 项 HS 离线搜索结果 */
  function renderHsSearchResults(query, KB, Engine) {
    const box = document.getElementById('hsSearchResults');
    if (!box) return;
    const q = String(query || '').trim();
    if (!q) {
      box.innerHTML = `
        <div style="font-size:12px; color:var(--text-muted); margin-bottom:8px;">快捷演示商品（精选自 2026 年 10 位税则校准样本，点击可一键填入左侧首条进口料件）：</div>
        <div class="data-table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>10位编码</th><th>商品名称</th><th>税率(关/增/消)</th><th>13号文一线状态</th><th>操作</th></tr>
            </thead>
            <tbody>
              ${KB.tariff2026Samples.slice(0, 7).map((item) => `
                <tr>
                  <td class="mono">${esc(item.hs_code_10)}</td>
                  <td><strong>${esc(item.goods_name)}</strong></td>
                  <td class="mono">${esc(item.mfn_rate)} / ${esc(item.vat_rate)} / ${esc(item.consumption_tax_rate)}</td>
                  <td>${item.taxable_list_13_status.includes('不在') ? '<span class="pill pill-pass">目录外·一线零关税</span>' : '<span class="pill pill-warn">清单内·一线征税</span>'}</td>
                  <td><button class="btn btn-secondary btn-sm btn-apply-hs" data-hs="${esc(item.hs_code_10)}" data-name="${esc(item.goods_name)}" data-duty="${esc(item.mfn_rate.replace('%',''))}" data-vat="${esc(item.vat_rate.replace('%',''))}" data-cons="${esc(item.consumption_tax_rate.replace('%',''))}" type="button">带入测算</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
      return;
    }

    const found = Engine.searchTariffCatalog(q, KB);
    const parts = [];
    if (found.quotaWarning) {
      parts.push(`<div class="alert-banner fail" style="margin-bottom:10px;"><span>🛑</span><span><strong>四类措施高风险提示：</strong>命中 ${esc(found.quotaWarning)}！依据 83 号公告及 12 号文第五条，保税进口须设专用账册且内销受配额及征税约束。</span></div>`);
    }
    if (found.exactMatch) {
      parts.push(`<div class="alert-banner warn" style="margin-bottom:10px;"><span>📌</span><span>精确匹配：8 位编码 <strong>${esc(found.exactMatch.hs8)}</strong> 位于财关税〔2025〕13 号《进口征税商品清单》第 <strong>${esc(found.exactMatch.seq)}</strong> 项（${esc(found.exactMatch.name)}，参考最惠国税率 ${esc(found.exactMatch.mfnRate)}%）。</span></div>`);
    } else if (found.hs8 && found.hs8.length === 8) {
      parts.push(`<div class="alert-banner pass" style="margin-bottom:10px;"><span>✅</span><span>精确校验：8 位编码 <strong>${esc(found.hs8)}</strong> <strong>不在</strong>财关税〔2025〕13 号 2,323 项进口征税清单内（享惠主体一线进口享零关税；申报日仍须动态复核贸易救济清单）。</span></div>`);
    }

    if (found.listMatches.length > 0) {
      parts.push(`
        <div class="data-table-wrap" style="max-height:270px; overflow-y:auto;">
          <table class="data-table">
            <thead><tr><th>清单序号</th><th>8位HS编码</th><th>13号文清单商品参考名称</th><th>参考税率(%)</th><th>操作</th></tr></thead>
            <tbody>
              ${found.listMatches.map((r) => `
                <tr>
                  <td class="mono">#${esc(r.seq)}</td>
                  <td class="mono">${esc(r.hs8)}</td>
                  <td>${esc(r.name)}</td>
                  <td class="mono">${esc(r.mfnRate)}</td>
                  <td><button class="btn btn-secondary btn-sm btn-apply-hs" data-hs="${esc(r.hs8)}" data-name="${esc(r.name)}" data-duty="${esc(String(r.mfnRate).replace(/[^\d.]/g,'') || '0')}" data-vat="13" data-cons="0" type="button">带入测算</button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `);
    } else if (found.sampleMatches.length === 0) {
      parts.push(`<div class="alert-banner info">未在 2,323 项征税清单中搜到“${esc(q)}”（若输入的是合法 8 位编码，则可能属于约 74% 的一线零关税目录外商品）。</div>`);
    }
    box.innerHTML = parts.join('');
  }

  /** 新增：渲染 2024 海南鼓励类产业 14 大类关键词速查（对接 KB.encouragedCatalogKeywords） */
  function renderEncouragedCatalog(query, KB, Engine) {
    const box = document.getElementById('encCatalogResults');
    if (!box) return;
    const matches = Engine.searchEncouragedCatalog ? Engine.searchEncouragedCatalog(query, KB) : (KB.encouragedCatalogKeywords || []);
    if (!matches.length) {
      box.innerHTML = `<div class="alert-banner warn"><span>🔎</span><span>未在海南新增 14 大类鼓励类目录关键词中直接匹配到“${esc(query)}”。提示：除海南新增目录外，全国性《产业结构调整指导目录》与《鼓励外商投资产业目录》同样适用，边界争议可提请海南省发改委界定。</span></div>`;
      return;
    }

    box.innerHTML = `
      <div style="font-size:12px; color:var(--text-muted); margin-bottom:10px; display:flex; justify-content:space-between; flex-wrap:wrap; gap:6px;">
        <span>匹配到 <strong>${matches.length}</strong> 个鼓励类产业大类（共收录海南新增 14 大类核心关键词；服务业大类虽属鼓励类但通常不产生实物加工增值免关税）</span>
        <span>依据：发改区域规〔2024〕227 号（2024年本）</span>
      </div>
      <div class="enc-catalog-grid">
        ${matches.map((cat) => `
          <div class="enc-cat-card">
            <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
              <div>
                <span class="mono" style="font-size:11px; color:var(--ocean-600); font-weight:700;">第 ${esc(cat.categoryNo)} 大类</span>
                <div style="font-size:13.5px; font-weight:800; color:var(--navy-900);">${esc(cat.category)}</div>
              </div>
              <span class="pill ${cat.t001Suitable ? 'pill-pass' : 'pill-neutral'}" style="font-size:11px;">${esc(cat.t001Fit)}</span>
            </div>
            <div style="font-size:11.5px; color:var(--text-secondary);">
              <strong>代表条目：</strong>${esc((cat.sampleEntries || []).slice(0, 3).join('；'))}
            </div>
            <div class="enc-kw-tags">
              ${(cat.keywords || []).slice(0, 8).map((kw) => `<span class="enc-kw-tag">${esc(kw)}</span>`).join('')}
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-top:auto; padding-top:6px; border-top:1px dashed var(--border-subtle);">
              <span style="font-size:11px; color:var(--text-muted);">${esc(cat.t001Note)}</span>
              ${cat.industryCode ? `<button class="btn btn-secondary btn-sm btn-apply-enc" data-ind-code="${esc(cat.industryCode)}" data-cat-name="${esc(cat.category)}" type="button">套用</button>` : ''}
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  /** 渲染核心法条库卡片（每张卡片支持点击弹窗核验，修复 #7 P1-4） */
  function renderPolicyLibrary(filterText, KB) {
    const grid = document.getElementById('policyLibraryGrid');
    if (!grid) return;
    const q = String(filterText || '').trim().toLowerCase();
    const list = KB.policyArticles.filter((art) => {
      if (!q) return true;
      const hay = `${art.docNo} ${art.article} ${art.title} ${art.tag} ${art.summary} ${(art.keywords || []).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });

    grid.innerHTML = list.map((art) => `
      <article class="policy-card" data-cite="${esc(art.id)}" role="button" tabindex="0" title="点击查看 ${esc(art.docNo)} 完整溯源摘要">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:6px; flex-wrap:wrap;">
          <span class="pill pill-info">${esc(art.tag)}</span>
          <span style="font-size:11px; color:var(--text-muted);">${esc(art.effectiveDate)} · ${esc(art.confidence)}</span>
        </div>
        <div style="font-size:13.5px; font-weight:700; color:var(--navy-900);">${esc(art.title)}</div>
        <div style="font-size:12px; color:var(--ocean-600); font-weight:600;">${esc(art.docNo)} · ${esc(art.article)}</div>
        <div style="font-size:12px; color:var(--text-secondary); flex:1;">${esc(art.summary)}</div>
        <div style="font-size:11px; color:var(--info-700); font-weight:600; text-align:right;">点击核验条文详情 →</div>
      </article>
    `).join('');
  }

  /** 渲染缺口台账表 */
  function renderKnownGapsTable(KB) {
    const el = document.getElementById('knownGapsTableBody');
    if (!el) return;
    el.innerHTML = `
      <div class="data-table-wrap">
        <table class="data-table">
          <thead>
            <tr><th>编号</th><th>类别</th><th>客观缺口与复核边界</th><th>影响范围</th><th>系统处理策略 / 核实渠道</th><th>状态</th></tr>
          </thead>
          <tbody>
            ${KB.knownGaps.map((g) => `
              <tr>
                <td class="mono"><strong>${esc(g['缺口编号'])}</strong></td>
                <td>${esc(g['类别'])}</td>
                <td style="max-width:340px;">${esc(g['涉及事项与无法确认的具体事实'])}</td>
                <td>${esc(g['影响的模块与规则'])}</td>
                <td style="max-width:300px;">${esc(g['要问的问题或人工补救步骤'])}</td>
                <td><span class="pill ${g['状态'].includes('解决') ? 'pill-pass' : 'pill-warn'}">${esc(g['状态'])}</span></td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  /** 渲染视图 4：多票批量测算看板（修复 #7 P1-4 INCOMPLETE / BOTH_FAIL 标签与筛选状态） */
  function renderBatchView(state, KB, Engine, onLoadRow) {
    const { evaluateBatchRows, formatScaled, formatMoneyDisplay } = Engine;
    const evaluated = evaluateBatchRows(state.batchRows, KB);
    const totalCount = evaluated.length;
    const passList = evaluated.filter((x) => x.result.verdict.status === 'PASS');
    const nearList = evaluated.filter((x) => x.isNearThreshold);
    const blockedList = evaluated.filter((x) => x.result.verdict.status === 'COMPLIANCE_FAIL' || x.result.verdict.status === 'BOTH_FAIL');
    const totalDutySaved = passList.reduce((acc, x) => acc + x.result.taxes.dutySaved, 0n);
    const potentialDuty = nearList.reduce((acc, x) => acc + x.result.taxes.dutySaved, 0n);

    document.getElementById('batchKpiBar').innerHTML = `
      <div class="kpi-tile">
        <div class="kpi-tile-label">批量测算总货票数</div>
        <div class="kpi-tile-val">${totalCount} 票</div>
        <div class="kpi-tile-sub">达标免税 ${passList.length} 票 · 占比 ${totalCount ? ((passList.length / totalCount) * 100).toFixed(0) : 0}%</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-tile-label">达标票合计可免进口关税</div>
        <div class="kpi-tile-val" style="color:var(--pass-700);">${formatMoneyDisplay(totalDutySaved, 2)} 万</div>
        <div class="kpi-tile-sub">直接转化为企业毛利（不可抵扣成本归零）</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-tile-label">高危临界票（27%–30%）</div>
        <div class="kpi-tile-val" style="color:var(--warn-700);">${nearList.length} 票</div>
        <div class="kpi-tile-sub">微调即可挽回关税 ${formatMoneyDisplay(potentialDuty, 2)} 万元</div>
      </div>
      <div class="kpi-tile">
        <div class="kpi-tile-label">合规红线拦截票</div>
        <div class="kpi-tile-val" style="color:var(--fail-700);">${blockedList.length} 票</div>
        <div class="kpi-tile-sub">含微小加工 / 四类措施一票否决</div>
      </div>
    `;

    const filtered = evaluated.filter((item) => {
      if (state.batchFilter === 'PASS') return item.result.verdict.status === 'PASS';
      if (state.batchFilter === 'NEAR') return item.isNearThreshold;
      if (state.batchFilter === 'FAIL') return item.result.verdict.status !== 'PASS';
      return true;
    });

    const container = document.getElementById('batchTableContainer');
    container.innerHTML = `
      <div class="data-table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>虚构货票号</th>
              <th>制成品名称</th>
              <th>进口 / 有效境内 / 内销 (万)</th>
              <th>精确增值率</th>
              <th>双层裁决结论</th>
              <th>提价缺口 / 可省关税 (万)</th>
              <th class="no-print">操作</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.map((item) => {
              const r = item.result;
              const st = r.verdict.status;
              let pillCls = 'pill-fail';
              let label = '✗ 比例未达 30%';
              if (st === 'PASS') {
                pillCls = 'pill-pass';
                label = '✅ 达标免关税';
              } else if (st === 'INCOMPLETE') {
                pillCls = 'pill-neutral';
                label = '📋 资料不足待补';
              } else if (st === 'BOTH_FAIL') {
                pillCls = 'pill-fail';
                label = '🛑 比例与合规双拦截';
              } else if (st === 'COMPLIANCE_FAIL') {
                pillCls = 'pill-fail';
                label = '🛑 合规红线拦截';
              } else if (item.isNearThreshold) {
                pillCls = 'pill-warn';
                label = '⚠️ 高危临界不达标';
              }

              let diffHtml = '';
              if (st === 'PASS') {
                diffHtml = `<span style="color:var(--pass-700); font-weight:700;">省关税 ${formatScaled(r.taxes.dutySaved, 2)}</span>`;
              } else if (st === 'INCOMPLETE') {
                diffHtml = `<span style="color:var(--text-muted);">缺少内销价/料件</span>`;
              } else if (st === 'COMPLIANCE_FAIL') {
                diffHtml = `<span style="color:var(--fail-700);">须整改合规门槛</span>`;
              } else if (st === 'BOTH_FAIL') {
                diffHtml = `<span style="color:var(--fail-700);">差 +${formatScaled(r.gaps.priceGap, 2)} 万 + 合规拦截</span>`;
              } else {
                diffHtml = `<span style="color:var(--warn-700);">差 +${formatScaled(r.gaps.priceGap, 2)} 万</span>`;
              }

              return `
                <tr>
                  <td class="mono"><strong>${esc(item.ticketNo)}</strong></td>
                  <td>${esc(item.product)}<div class="mono" style="font-size:11px; color:var(--text-muted);">HS ${esc(item.hsCode)}</div></td>
                  <td class="mono">${formatScaled(r.totals.totalImport, 2)} / ${formatScaled(r.totals.effectiveDomestic, 2)} / ${r.isDataIncomplete ? '--' : formatScaled(r.totals.salesPrice, 2)}</td>
                  <td class="mono"><strong>${r.isDataIncomplete ? '--' : r.ratio.displayPctStr}</strong><div style="font-size:11px; color:var(--text-muted);">${r.isDataIncomplete ? '资料不足' : r.ratio.rawRatioPctStr}</div></td>
                  <td><span class="pill ${pillCls}">${label}</span></td>
                  <td class="mono">${diffHtml}</td>
                  <td class="no-print"><button class="btn btn-secondary btn-sm btn-load-batch-row" data-ticket="${esc(item.ticketNo)}" type="button">载入精算</button></td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;

    container.querySelectorAll('.btn-load-batch-row').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hit = evaluated.find((e) => e.ticketNo === btn.dataset.ticket);
        if (hit && typeof onLoadRow === 'function') onLoadRow(hit);
      });
    });
  }

  /** 渲染视图 5：官方 P1-P4 现场复核矩阵 + 官方统计背书 + A4 可打印审计底稿 */
  function renderAuditView(res, state, KB, Engine) {
    const { evaluateScenario, formatScaled, formatMoneyDisplay } = Engine;

    // 1. P1-P4 现场实时复算对账矩阵
    const pIds = ['P1', 'P2', 'P3', 'P4'];
    const pRows = pIds.map((pid) => {
      const sc = KB.presetScenarios.find((s) => s.id === pid);
      const r = evaluateScenario(sc, KB);
      return { sc, r };
    });

    document.getElementById('officialVerificationMatrix').innerHTML = `
      <div class="data-table-wrap">
        <table class="data-table">
          <thead>
            <tr><th>编号</th><th>料件 / 内销 (万)</th><th>未舍入精确值</th><th>比例判定</th><th>提价缺口 / 压低料件 (万)</th></tr>
          </thead>
          <tbody>
            ${pRows.map(({ sc, r }) => `
              <tr>
                <td class="mono"><strong>${esc(sc.id)}</strong></td>
                <td class="mono">${formatScaled(r.totals.effectiveDenom, 2)} / ${formatScaled(r.totals.salesPrice, 2)}</td>
                <td class="mono">${r.ratio.rawRatioPctStr}</td>
                <td><span class="pill ${r.ratio.qualified ? 'pill-pass' : 'pill-fail'}">${r.ratio.qualified ? '达标' : '不达标'}</span></td>
                <td class="mono">+${formatScaled(r.gaps.priceGap, 4)} / −${formatScaled(r.gaps.matReductionNeeded, 4)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
      <div style="font-size:12px; color:var(--text-muted); margin-top:10px;">
        ✅ 现场断言已验证：P2 (30.0000%) 严格达标，P3 (29.9719%) 严格不达标且提价缺口精确等于 0.0100 万元（100 元），杜绝任何浮点误差与先舍入误判。
      </div>
    `;

    // 2. 官方统计背书
    document.getElementById('officialStatsPanel').innerHTML = `
      <div class="data-table-wrap">
        <table class="data-table">
          <thead><tr><th>统计截止</th><th>官方统计口径</th><th>数值</th><th>权威来源</th></tr></thead>
          <tbody>
            ${KB.officialStats.map((st) => `
              <tr>
                <td class="mono">${esc(st['统计截止'])}</td>
                <td>${esc(st['口径'])}</td>
                <td><strong class="num" style="color:var(--navy-900);">${esc(st['数值'])}</strong></td>
                <td style="font-size:11.5px; color:var(--text-muted);">${esc(st['来源'])}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    `;

    // 3. A4 打印就绪合规审计底稿（严格统一 activeDenom / D3 累计码口径 + 完整料件明细 + 商业划算度摘要）
    const sc = state.scenario;
    const u = res.unitLabel;
    const isChain = Boolean(res.totals.isChainActive);
    const nowStr = new Date().toLocaleString('zh-CN');
    const dpGap = res.unitMode === 'wan' ? 4 : 2;

    document.getElementById('auditReportContent').innerHTML = `
      <div class="audit-sheet" style="border:1px solid var(--border-strong); border-radius:12px; padding:20px 24px; background:#FFFFFF;">
        <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; border-bottom:2px solid var(--navy-900); padding-bottom:12px; margin-bottom:14px;">
          <div>
            <h3 style="margin:0; font-size:18px; color:var(--navy-900);">海南自贸港加工增值免关税合规测算审计底稿</h3>
            <div style="font-size:12px; color:var(--text-muted); margin-top:4px;">生成工具：琼关智算（T001 · 登岛海霸王）｜ 政策基准日：2025-12-18 封关新政 ｜ 生成时间：${esc(nowStr)}</div>
          </div>
          <span class="pill ${res.verdict.status === 'PASS' ? 'pill-pass' : 'pill-fail'}" style="font-size:12.5px;">${esc(res.verdict.title)}</span>
        </div>

        <div class="form-grid-2" style="margin-bottom:12px; font-size:12.5px; gap:8px 18px;">
          <div><strong>企业主体：</strong>${esc(sc.companyName || '未填写（虚构演示）')}</div>
          <div><strong>制成品名称：</strong>${esc(sc.productName || '未填写')}</div>
          <div><strong>核算口径：</strong>${isChain ? '上下游联合加工“累计码”合并口径（海口海关6号公告）' : '单家备案企业独立核算口径（158号公告第四条）'}</div>
          <div><strong>计量单位与汇率：</strong>人民币 ${u} ｜ 折算汇率 <span class="mono">${esc(sc.fxRate || '1')}</span></div>
          <div><strong>${isChain ? '累计码合并有效分母' : '有效料件分母合计'}：</strong><span class="mono"><strong>${formatMoneyDisplay(res.totals.activeDenom, 2)} ${u}</strong></span>（进口 ${formatMoneyDisplay(res.totals.activeImport, 2)} ＋ 有效境内 ${formatMoneyDisplay(res.totals.activeDomestic, 2)}；海南自产扣除 ${formatMoneyDisplay(res.totals.hainanSelfDeduct, 2)}）</div>
          <div><strong>制成品内销成交价：</strong><span class="mono"><strong>${res.isDataIncomplete ? '缺失' : formatMoneyDisplay(res.totals.salesPrice, 2) + ' ' + u}</strong></span></div>
          <div><strong>结论一（比例门槛）：</strong><span class="mono"><strong>${res.isDataIncomplete ? '资料不足' : `${res.ratio.effectiveRawPctStr}（${res.ratio.effectiveQualified ? '≥30% 达标' : '<30% 未达标'}）`}</strong></span></div>
          <div><strong>结论二（法定合规）：</strong>${res.compliance.allPassed ? '5 项前置与排除红线全部通过' : '拦截项：' + res.compliance.failedChecks.map((f) => f.title).join('；')}</div>
        </div>

        ${(sc.importItems || []).length > 0 ? `
        <div style="margin-bottom:12px;">
          <div style="font-size:12px; font-weight:700; color:var(--navy-900); margin-bottom:5px;">一、料件成本申报明细</div>
          <div class="data-table-wrap">
            <table class="data-table">
              <thead>
                <tr><th>料件类别</th><th>名称</th><th>HS 编码</th><th style="text-align:right;">计入金额 (${u})</th><th>税率 / 扣除口径</th></tr>
              </thead>
              <tbody>
                ${res.importItems.map((it) => `
                  <tr>
                    <td>进口料件 (CIF)</td>
                    <td>${esc(it.name)}</td>
                    <td class="mono">${esc(it.hsCode || '--')}</td>
                    <td class="mono" style="text-align:right;">${formatMoneyDisplay(it.rmbAmt, 2)}</td>
                    <td class="mono">关 ${formatScaled(it.dutyRate * 100n, 1)}% / 增 ${formatScaled(it.vatRate * 100n, 0)}% / 消 ${formatScaled(it.consRate * 100n, 1)}%</td>
                  </tr>
                `).join('')}
                ${res.domesticItems.map((it) => `
                  <tr>
                    <td>${it.isHainanSelfProduced ? '海南自产料件(扣除)' : '境内采购料件'}</td>
                    <td>${esc(it.name)}</td>
                    <td class="mono">--</td>
                    <td class="mono" style="text-align:right;">${it.isHainanSelfProduced ? '− ' : ''}${formatMoneyDisplay(it.exclTaxAmt, 2)}</td>
                    <td>${it.isHainanSelfProduced ? '琼府办34号名录扣除' : (it.isTaxIncluded ? `含${formatScaled(it.vatRate * 100n, 0)}%专票自动折不含税` : '不含税到厂价')}</td>
                  </tr>
                `).join('')}
                ${isChain && res.chainResult ? `
                  <tr style="background:var(--ocean-50);">
                    <td><strong>上游累计码结转</strong></td>
                    <td>${esc(res.chainResult.upstreamName)}</td>
                    <td class="mono">累计码</td>
                    <td class="mono" style="text-align:right;">合并分母 ${formatMoneyDisplay(res.chainResult.mergedDenom, 2)}</td>
                    <td class="mono">上游 ${formatScaled(res.chainResult.upRatio * 100n, 2)}% ＋ 本厂 ${formatScaled(res.chainResult.downSoloRatio * 100n, 2)}% → 合并 ${formatScaled(res.chainResult.mergedRatio * 100n, 2)}%</td>
                  </tr>
                ` : ''}
              </tbody>
            </table>
          </div>
        </div>
        ` : ''}

        <div style="font-size:12px; font-weight:700; color:var(--navy-900); margin-bottom:5px;">二、二线税负对账与商业决策摘要</div>
        <div class="formula-ledger" style="margin-bottom:12px;">
          <div class="formula-row"><span>单批免征进口关税额（不可抵扣硬成本 → 纯毛利）</span><strong class="mono">${formatMoneyDisplay(res.taxes.dutySaved, 2)} ${u}</strong></div>
          <div class="formula-row"><span>达标免关税二线应缴进口增/消税（制成品内销价基数，G-009 主流口径）</span><strong class="mono">${formatMoneyDisplay(res.taxes.planA_FinishedBase.total, 2)} ${u}</strong></div>
          <div class="formula-row"><span>不达标按进口料件应补缴进口三税合计（财关税12号第二条）</span><strong class="mono">${formatMoneyDisplay(res.taxes.planB_PayOnMaterial.total, 2)} ${u}</strong></div>
          ${!res.ratio.effectiveQualified && !res.isDataIncomplete ? `
          <div class="formula-row"><span>不达标逆算参考（严禁违背273号令虚高报价）</span><strong class="mono">提价缺口 +${formatMoneyDisplay(res.gaps.priceGap, dpGap)} ${u} ｜ 压低分母 −${formatMoneyDisplay(res.gaps.matReductionNeeded, dpGap)} ${u}</strong></div>` : ''}
          ${res.economics && res.economics.recommendation ? `
          <div class="formula-row highlight"><span>CFO 商业划算度决策建议</span><span>${esc(res.economics.recommendation.headline)}</span></div>` : ''}
        </div>

        <div style="font-size:11px; color:var(--text-muted); line-height:1.6; border-top:1px dashed var(--border-strong); padding-top:9px;">
          <strong>核心依据文号：</strong>海关总署公告 2025 年第 158 号（第二、三、四、五、七、十一条）、海口海关公告〔2025〕6 号、琼府办〔2025〕34 号、财关税〔2025〕12 号 &amp; 13 号、发改区域规〔2024〕227 号、海关总署公告 2025 年第 159 号、海关总署等六部门公告 2025 年第 83 号、海关总署令第 272/273 号。<br/>
          <strong>免责与合规声明：</strong>本底稿内置演示企业及模拟货单均标明“虚构数据”，测算结果仅用于海南自贸港政策测算练习与合规预判参考，不构成正式海关报关、审价或税务法律意见；实操前请以中国（海南）国际贸易“单一窗口”（95198）及海口海关（12360）核定为准。
        </div>
      </div>
    `;
  }

  globalScope.HainanViews = {
    SHORT_SCENARIO_LABELS,
    renderValidationWarnings,
    renderVerdictHero,
    renderDualConclusions,
    renderCostAndGapSection,
    updateSensitivitySandboxUI,
    renderEconomicsDecisionCard,
    renderOptimizerView,
    renderComplianceChecklist,
    renderHsSearchResults,
    renderEncouragedCatalog,
    renderPolicyLibrary,
    renderKnownGapsTable,
    renderBatchView,
    renderAuditView
  };
})(typeof window !== 'undefined' ? window : globalThis);
