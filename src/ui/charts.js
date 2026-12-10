/**
 * 琼关智算 · 原生 SVG 精密可视化图表模块（100% 离线零依赖）
 *
 * 包含：
 * 1. buildGaugeSvg: 半圆 30% 精密仪表盘（外环高亮游标，绝不遮挡中心大号数值）
 * 2. buildTaxCompareSvg: 二线进口三税对比瀑布条形图（大屏投影零裁切）
 * 3. buildSensitivityCurveSvg: 内销价变动 vs 加工增值率 30% 临界曲线图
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

  /**
   * 1. 原生 SVG 半圆 30% 精密仪表盘
   * - 刻度范围 0% ~ 60%，30% 法定门槛位于 12 点钟正上方
   * - 采用轨道内发光刻度与外环指针游标，彻底避免指针斜穿中心数字
   */
  function buildGaugeSvg(evalRes, Engine) {
    const { formatScaled } = Engine;
    if (evalRes.isDataIncomplete) {
      return `
        <svg width="212" height="126" viewBox="0 0 220 130" aria-label="资料不足无法计算">
          <path d="M 28 104 A 82 82 0 0 1 192 104" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="13" stroke-linecap="round"/>
          <line x1="110" y1="12" x2="110" y2="30" stroke="rgba(254,240,138,0.75)" stroke-width="2" stroke-dasharray="3 2"/>
          <text x="110" y="84" text-anchor="middle" fill="#FFFFFF" font-size="22" font-weight="800">待补齐</text>
          <text x="110" y="108" text-anchor="middle" fill="rgba(255,255,255,0.78)" font-size="11">缺少成交价或料件税基</text>
        </svg>
      `;
    }

    const pctNum = Number(formatScaled(evalRes.ratio.effectiveDisplayRatio * 100n, 4));
    const clamped = Math.max(0, Math.min(60, pctNum));
    const frac = clamped / 60;
    const radius = 80;
    const cx = 110;
    const cy = 104;
    const arcLen = Math.PI * radius; // ~251.33
    const dashOffset = arcLen * (1 - frac);

    // 游标在圆弧上的精确坐标：角度从 PI (左 0%) 顺时针扫到 0 (右 60%)
    const theta = Math.PI * (1 - frac);
    const dotX = cx + radius * Math.cos(theta);
    const dotY = cy - radius * Math.sin(theta);
    // 外沿指向圆心的短三角标针（位于半径 88~96 处，完全在弧外，绝不触碰数字）
    const angleDeg = -90 + frac * 180;

    const strokeColor = evalRes.ratio.effectiveQualified ? '#6EE7B7' : '#FDE68A';
    const badgeColor = evalRes.ratio.effectiveQualified ? '#A7F3D0' : '#FEF08A';
    const subLabel = evalRes.ratio.effectiveQualified ? '已跨过 30% 红线' : '低于 30% 法定门槛';

    return `
      <svg width="212" height="126" viewBox="0 0 220 130" aria-label="加工增值率仪表盘">
        <!-- 底层轨道 -->
        <path d="M 30 104 A 80 80 0 0 1 190 104" fill="none" stroke="rgba(255,255,255,0.20)" stroke-width="13" stroke-linecap="round"/>
        <!-- 30% 门槛左侧半区微弱警示底带 -->
        <path d="M 30 104 A 80 80 0 0 1 110 24" fill="none" stroke="rgba(254,240,138,0.12)" stroke-width="13" stroke-linecap="round"/>
        <!-- 动态进度弧 -->
        <path d="M 30 104 A 80 80 0 0 1 190 104" fill="none" stroke="${strokeColor}" stroke-width="13" stroke-linecap="round"
              stroke-dasharray="${arcLen.toFixed(2)}" stroke-dashoffset="${dashOffset.toFixed(2)}"
              style="transition: stroke-dashoffset 320ms cubic-bezier(0.22,1,0.36,1);"/>
        <!-- 30% 法定红线顶部精准标尺 -->
        <line x1="110" y1="14" x2="110" y2="33" stroke="#FEF08A" stroke-width="2.5" stroke-linecap="round"/>
        <text x="110" y="10" text-anchor="middle" fill="#FEF08A" font-size="10.5" font-weight="800">30% 法定红线</text>
        <text x="20" y="122" text-anchor="middle" fill="rgba(255,255,255,0.72)" font-size="10" class="num">0%</text>
        <text x="200" y="122" text-anchor="middle" fill="rgba(255,255,255,0.72)" font-size="10" class="num">60%+</text>
        <!-- 外环精准游标点（零遮挡中心数字） -->
        <g style="transition: transform 320ms cubic-bezier(0.22,1,0.36,1);">
          <circle cx="${dotX.toFixed(2)}" cy="${dotY.toFixed(2)}" r="8.5" fill="rgba(255,255,255,0.28)"/>
          <circle cx="${dotX.toFixed(2)}" cy="${dotY.toFixed(2)}" r="5" fill="#FFFFFF" stroke="#061529" stroke-width="1.5"/>
        </g>
        <g transform="translate(${cx}, ${cy}) rotate(${angleDeg.toFixed(2)})" style="transition: transform 320ms cubic-bezier(0.22,1,0.36,1);">
          <polygon points="-4,-93 4,-93 0,-86" fill="#FFFFFF"/>
        </g>
        <!-- 中心大号主数值（完全洁净无遮挡） -->
        <text x="110" y="84" text-anchor="middle" fill="#FFFFFF" font-size="27" font-weight="800" letter-spacing="-0.5" class="num">${esc(evalRes.ratio.effectiveDisplayPctStr)}</text>
        <text x="110" y="104" text-anchor="middle" fill="${badgeColor}" font-size="10.5" font-weight="700">${subLabel}</text>
      </svg>
    `;
  }

  /**
   * 2. 二线进口三税对比瀑布条形图（支持大额万元与元模式，永不右端裁切）
   */
  function buildTaxCompareSvg(res, taxBaseView, Engine) {
    const { formatScaled, formatMoneyDisplay } = Engine;
    const unit = res.unitLabel;
    const planB = res.taxes.planB_PayOnMaterial;
    const planA = taxBaseView === 'finished' ? res.taxes.planA_FinishedBase : res.taxes.planA_MaterialBase;

    const bDuty = Number(formatScaled(planB.duty, 4));
    const bCons = Number(formatScaled(planB.consTax, 4));
    const bVat = Number(formatScaled(planB.vatTax, 4));
    const aCons = Number(formatScaled(planA.consTax, 4));
    const aVat = Number(formatScaled(planA.vatTax, 4));
    const bTotal = bDuty + bCons + bVat;
    const aTotal = aCons + aVat;
    const maxVal = Math.max(bTotal, aTotal, 0.01);

    const barMaxW = 360;
    const w = (v) => (v > 0 ? Math.max(3, (v / maxVal) * barMaxW) : 0);

    const wBDuty = w(bDuty);
    const wBCons = w(bCons);
    const wBVat = w(bVat);
    const wACons = w(aCons);
    const wAVat = w(aVat);

    const baseLabel = taxBaseView === 'finished' ? '制成品内销价基数' : '进口料件原值对照';

    return `
      <svg width="100%" viewBox="0 0 720 172" style="max-width:820px; display:block;" aria-label="二线税负对比瀑布图">
        <!-- 方案 B：不达标按料件补税 -->
        <text x="0" y="18" fill="#0F172A" font-size="12.5" font-weight="700">方案 B · 不达标：按进口料件补缴进口三税</text>
        <text x="720" y="18" text-anchor="end" fill="#BE123C" font-size="12.5" font-weight="800" class="num">
          合计 ${esc(formatMoneyDisplay(planB.total, 2))} ${esc(unit)}（含不可抵扣关税 ${esc(formatMoneyDisplay(planB.duty, 2))}）
        </text>
        <g transform="translate(0, 28)">
          <rect x="0" y="0" width="${barMaxW}" height="28" rx="6" fill="#F1F5F9"/>
          ${wBDuty > 0 ? `<rect x="0" y="0" width="${wBDuty.toFixed(1)}" height="28" rx="5" fill="#E11D48"/>` : ''}
          ${wBCons > 0 ? `<rect x="${wBDuty.toFixed(1)}" y="0" width="${wBCons.toFixed(1)}" height="28" fill="#F59E0B"/>` : ''}
          ${wBVat > 0 ? `<rect x="${(wBDuty + wBCons).toFixed(1)}" y="0" width="${wBVat.toFixed(1)}" height="28" rx="5" fill="#0284C7"/>` : ''}
          <!-- 右侧分项摘要列 -->
          <text x="${barMaxW + 18}" y="12" fill="#475569" font-size="11.5" class="num">
            关税 ${esc(formatMoneyDisplay(planB.duty, 2))} ｜ 消费税 ${esc(formatMoneyDisplay(planB.consTax, 2))}
          </text>
          <text x="${barMaxW + 18}" y="26" fill="#475569" font-size="11.5" class="num">
            进口增值税 ${esc(formatMoneyDisplay(planB.vatTax, 2))} ${esc(unit)}（可抵扣）
          </text>
        </g>

        <!-- 方案 A：达标免关税 -->
        <text x="0" y="88" fill="#047857" font-size="12.5" font-weight="700">方案 A · 达标免关税：进口关税归零，照章缴增/消税（${baseLabel}）</text>
        <text x="720" y="88" text-anchor="end" fill="#047857" font-size="12.5" font-weight="800" class="num">
          合计 ${esc(formatMoneyDisplay(planA.total, 2))} ${esc(unit)}（关税 0.00 · 净省毛利 ${esc(formatMoneyDisplay(res.taxes.dutySaved, 2))}）
        </text>
        <g transform="translate(0, 98)">
          <rect x="0" y="0" width="${barMaxW}" height="28" rx="6" fill="#ECFDF5"/>
          ${wACons > 0 ? `<rect x="0" y="0" width="${wACons.toFixed(1)}" height="28" rx="5" fill="#F59E0B"/>` : ''}
          ${wAVat > 0 ? `<rect x="${wACons.toFixed(1)}" y="0" width="${wAVat.toFixed(1)}" height="28" rx="5" fill="#10B981"/>` : ''}
          <!-- 免税收益标签块 -->
          <rect x="${barMaxW + 18}" y="2" width="328" height="24" rx="6" fill="#D1FAE5" stroke="#A7F3D0"/>
          <text x="${barMaxW + 30}" y="18" fill="#047857" font-size="11.5" font-weight="700" class="num">
            ✓ 直接免征进口关税 ${esc(formatMoneyDisplay(res.taxes.dutySaved, 2))} ${esc(unit)}（100% 增厚纯毛利）
          </text>
        </g>

        <!-- 底部图例 -->
        <g transform="translate(0, 158)" font-size="11.5" fill="#475569">
          <rect x="0" y="-10" width="11" height="11" rx="2.5" fill="#E11D48"/>
          <text x="16" y="0">进口关税（不可抵扣沉没成本）</text>
          <rect x="200" y="-10" width="11" height="11" rx="2.5" fill="#F59E0B"/>
          <text x="216" y="0">进口消费税</text>
          <rect x="302" y="-10" width="11" height="11" rx="2.5" fill="#0284C7"/>
          <text x="318" y="0">补税方案增值税</text>
          <rect x="430" y="-10" width="11" height="11" rx="2.5" fill="#10B981"/>
          <text x="446" y="0">免关税方案增值税（一般纳税人可抵扣）</text>
        </g>
      </svg>
    `;
  }

  /**
   * 3. 原生 SVG「内销价变动 vs 加工增值率 30% 临界曲线图」
   * 对接 res.sensitivityCurve 数组
   */
  function buildSensitivityCurveSvg(res) {
    const curve = res.sensitivityCurve || [];
    if (!curve.length || res.isDataIncomplete) {
      return `<div class="alert-banner info"><span>📈</span><span>补齐有效内销成交价与料件明细后，将自动绘制「内销价变动 vs 加工增值率 30% 临界曲线」。</span></div>`;
    }

    const u = res.unitLabel;
    const W = 680;
    const H = 252;
    const padL = 56;
    const padR = 28;
    const padT = 36;
    const padB = 42;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const minX = -15;
    const maxX = 25;

    const ratios = curve.map((p) => p.ratioPct);
    const dataMinY = Math.min(...ratios, 20);
    const dataMaxY = Math.max(...ratios, 40);
    // 给上下留出清晰留白并对齐 5% 网格（顶部多留空间容纳左上角临界标签）
    let minY = Math.floor((dataMinY - 5) / 5) * 5;
    let maxY = Math.ceil((dataMaxY + 10) / 5) * 5;
    if (minY > 10) minY = 10;
    if (maxY < 48) maxY = 48;
    if (maxY - minY < 25) maxY = minY + 25;

    const xOf = (d) => padL + ((d - minX) / (maxX - minX)) * plotW;
    const yOf = (r) => padT + ((maxY - r) / (maxY - minY)) * plotH;
    const deltaOfX = (x) => minX + ((x - padL) / plotW) * (maxX - minX);

    // 线性插值任意 X 对应的曲线 Y，用于精确避让上升折线
    const firstPt = curve[0];
    const lastPt = curve[curve.length - 1];
    const slopePerDelta = (lastPt.deltaPct !== firstPt.deltaPct)
      ? (lastPt.ratioPct - firstPt.ratioPct) / (lastPt.deltaPct - firstPt.deltaPct)
      : 0;
    const curveYAtX = (x) => {
      const d = deltaOfX(x);
      const r = firstPt.ratioPct + (d - firstPt.deltaPct) * slopePerDelta;
      return yOf(r);
    };

    const y30 = yOf(30);
    const clampedY30 = Math.max(padT, Math.min(padT + plotH, y30));

    // 生成 Y 轴 5~10% 刻度
    const yStep = (maxY - minY) > 65 ? 20 : ((maxY - minY) > 35 ? 10 : 5);
    const yTicks = [];
    for (let v = Math.ceil(minY / yStep) * yStep; v <= maxY; v += yStep) {
      yTicks.push(v);
    }
    if (!yTicks.includes(30) && 30 >= minY && 30 <= maxY) {
      yTicks.push(30);
    }

    const xTicks = [-15, -10, -5, 0, 5, 10, 15, 20, 25];

    // 折线坐标
    const polylinePts = curve.map((p) => `${xOf(p.deltaPct).toFixed(1)},${yOf(p.ratioPct).toFixed(1)}`).join(' ');
    // 填充渐变面积路径
    const areaPath = `M ${xOf(firstPt.deltaPct).toFixed(1)} ${(padT + plotH).toFixed(1)} ` +
      curve.map((p) => `L ${xOf(p.deltaPct).toFixed(1)} ${yOf(p.ratioPct).toFixed(1)}`).join(' ') +
      ` L ${xOf(lastPt.deltaPct).toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;

    const curPt = curve.find((p) => p.isCurrent) || null;
    const threshPt = curve.find((p) => p.isThreshold) || null;
    const isCombinedPoint = Boolean(curPt && threshPt && curPt === threshPt);

    // 精确计算防遮挡标签盒位置：
    // - 临界点标签优先置于“左上方”（单调上升折线的左上方永远为空旷区），通过牵引线指向菱形节点
    // - 当前点标签置于“右下方”（单调上升折线的右下方永远为空旷区，彻底避开 -5% 圆点与上升折线）
    let threshBadgeSvg = '';
    if (threshPt && !isCombinedPoint) {
      const tx = xOf(threshPt.deltaPct);
      const ty = yOf(threshPt.ratioPct);
      const sign = threshPt.deltaPct > 0 ? '+' : '';
      const labelText = `30%临界: ${threshPt.salesPriceStr}${u} (${sign}${threshPt.deltaPct}%)`;
      const bw = Math.max(156, Math.min(212, labelText.length * 7.2 + 18));
      const bh = 21;

      let bx = tx - 14 - bw;
      let by = ty - bh - 16;
      if (bx < padL + 6) {
        bx = padL + 6;
        const curveYRight = curveYAtX(bx + bw);
        by = Math.min(ty - bh - 14, curveYRight - bh - 12);
      }
      by = Math.max(6, Math.min(padT + plotH - bh - 4, by));

      const anchorX = Math.max(bx + 12, Math.min(bx + bw - 8, tx - 6));
      const anchorY = by + bh;

      threshBadgeSvg = `
        <line x1="${tx.toFixed(1)}" y1="${ty.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${(padT + plotH).toFixed(1)}" stroke="#E11D48" stroke-width="1.1" stroke-dasharray="3 3" opacity="0.7"/>
        <line x1="${tx.toFixed(1)}" y1="${(ty - 7).toFixed(1)}" x2="${anchorX.toFixed(1)}" y2="${anchorY.toFixed(1)}" stroke="#E11D48" stroke-width="1.2"/>
        <polygon points="${tx.toFixed(1)},${(ty - 6.5).toFixed(1)} ${(tx + 6.5).toFixed(1)},${ty.toFixed(1)} ${tx.toFixed(1)},${(ty + 6.5).toFixed(1)} ${(tx - 6.5).toFixed(1)},${ty.toFixed(1)}"
                 fill="#E11D48" stroke="#FFFFFF" stroke-width="1.8">
          <title>30% 达标临界点：内销 ${esc(threshPt.salesPriceStr)} ${esc(u)}（${sign}${threshPt.deltaPct}%）</title>
        </polygon>
        <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh}" rx="5" fill="#FFF1F2" stroke="#FDA4AF" stroke-width="1.1"/>
        <text x="${(bx + bw / 2).toFixed(1)}" y="${(by + 14).toFixed(1)}" text-anchor="middle" fill="#BE123C" font-size="10.5" font-weight="800" class="num">
          ${esc(labelText)}
        </text>
      `;
    }

    let curBadgeSvg = '';
    if (curPt) {
      const cx = xOf(curPt.deltaPct);
      const cy = yOf(curPt.ratioPct);
      const fill = curPt.qualified ? '#059669' : '#D97706';
      const bg = curPt.qualified ? '#ECFDF5' : '#FFFBEB';
      const bd = curPt.qualified ? '#6EE7B7' : '#FCD34D';
      const txCol = curPt.qualified ? '#047857' : '#B45309';
      const labelText = isCombinedPoint
        ? `当前·30%临界: ${curPt.ratioPctStr} (${curPt.salesPriceStr}${u})`
        : `当前: ${curPt.ratioPctStr} (${curPt.salesPriceStr}${u})`;
      const bw = Math.max(148, Math.min(224, labelText.length * 7.2 + 18));
      const bh = 21;

      // 置于当前点右下方（严格在上升折线之下、0% 垂直线之右，绝不触碰左侧 -5% 圆点或右侧上升折线）
      let bx = cx + 18;
      if (bx + bw > W - padR - 4) bx = W - padR - 4 - bw;
      const curveYLeft = curveYAtX(bx);
      let by = Math.max(cy + 16, curveYLeft + 12);
      by = Math.min(padT + plotH - bh - 5, by);

      curBadgeSvg = `
        <line x1="${(cx + 5).toFixed(1)}" y1="${(cy + 5).toFixed(1)}" x2="${bx.toFixed(1)}" y2="${(by + bh / 2).toFixed(1)}" stroke="${fill}" stroke-width="1.2"/>
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="9" fill="${fill}" opacity="0.22"/>
        <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="5.2" fill="${fill}" stroke="#FFFFFF" stroke-width="2">
          <title>当前测算点：内销 ${esc(curPt.salesPriceStr)} ${esc(u)}｜增值率 ${esc(curPt.ratioPctStr)}</title>
        </circle>
        <rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh}" rx="5" fill="${bg}" stroke="${bd}" stroke-width="1.1"/>
        <text x="${(bx + bw / 2).toFixed(1)}" y="${(by + 14).toFixed(1)}" text-anchor="middle" fill="${txCol}" font-size="10.5" font-weight="800" class="num">
          ${esc(labelText)}
        </text>
      `;
    }

    return `
      <svg width="100%" viewBox="0 0 ${W} ${H}" style="display:block; max-width:100%;" aria-label="内销价变动与加工增值率临界曲线图">
        <defs>
          <linearGradient id="curveAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#0284C7" stop-opacity="0.18"/>
            <stop offset="100%" stop-color="#0284C7" stop-opacity="0.01"/>
          </linearGradient>
        </defs>

        <!-- 达标区 (>=30%) 与未达标区 (<30%) 柔和底色 -->
        <rect x="${padL}" y="${padT}" width="${plotW}" height="${Math.max(0, clampedY30 - padT).toFixed(1)}" fill="rgba(16, 185, 129, 0.08)"/>
        <rect x="${padL}" y="${clampedY30.toFixed(1)}" width="${plotW}" height="${Math.max(0, padT + plotH - clampedY30).toFixed(1)}" fill="rgba(244, 63, 94, 0.05)"/>

        <!-- 区域右上角/右下角水印标签 -->
        <text x="${W - padR - 6}" y="${padT + 14}" text-anchor="end" fill="#047857" font-size="10.5" font-weight="700" opacity="0.85">免关税达标区 (≥ 30%)</text>
        <text x="${W - padR - 6}" y="${padT + plotH - 6}" text-anchor="end" fill="#BE123C" font-size="10.5" font-weight="700" opacity="0.78">未达标补税区 (&lt; 30%)</text>

        <!-- 水平网格线与 Y 轴刻度 -->
        ${yTicks.map((v) => {
          const y = yOf(v);
          const is30 = v === 30;
          return `
            <line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}"
                  stroke="${is30 ? '#E11D48' : '#E2E8F0'}"
                  stroke-width="${is30 ? '1.8' : '1'}"
                  stroke-dasharray="${is30 ? '6 4' : 'none'}"/>
            <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end"
                  fill="${is30 ? '#BE123C' : '#64748B'}"
                  font-size="${is30 ? '11.5' : '10.5'}"
                  font-weight="${is30 ? '800' : '600'}" class="num">${v}%</text>
          `;
        }).join('')}

        <!-- 垂直网格线与 X 轴刻度 -->
        ${xTicks.map((d) => {
          const x = xOf(d);
          const isZero = d === 0;
          return `
            <line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${padT + plotH}"
                  stroke="${isZero ? '#94A3B8' : '#F1F5F9'}"
                  stroke-width="${isZero ? '1.2' : '1'}"
                  stroke-dasharray="${isZero ? '3 3' : 'none'}"/>
            <text x="${x.toFixed(1)}" y="${padT + plotH + 17}" text-anchor="middle"
                  fill="${isZero ? '#0B2545' : '#64748B'}"
                  font-size="10.5" font-weight="${isZero ? '800' : '600'}" class="num">${d > 0 ? '+' + d : d}%</text>
          `;
        }).join('')}

        <!-- X 轴标题 -->
        <text x="${(padL + W - padR) / 2}" y="${H - 6}" text-anchor="middle" fill="#64748B" font-size="11" font-weight="600">
          制成品内销成交价相对当前变动幅度（%）
        </text>

        <!-- 面积与主曲线 -->
        <path d="${areaPath}" fill="url(#curveAreaGrad)"/>
        <polyline points="${polylinePts}" fill="none" stroke="#0B2545" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/>

        <!-- 曲线常规数据点 -->
        ${curve.filter((p) => !p.isCurrent && !p.isThreshold).map((p) => {
          const cx = xOf(p.deltaPct);
          const cy = yOf(p.ratioPct);
          const color = p.qualified ? '#059669' : '#D97706';
          return `
            <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="3.6" fill="#FFFFFF" stroke="${color}" stroke-width="2">
              <title>${esc(p.deltaLabel)}｜内销 ${esc(p.salesPriceStr)} ${esc(u)}｜增值率 ${esc(p.ratioPctStr)} (${p.qualified ? '达标' : '未达标'})</title>
            </circle>
          `;
        }).join('')}

        <!-- 30% 达标临界点（左上空旷区带牵引线，零遮挡） -->
        ${threshBadgeSvg}

        <!-- 当前点（右下空旷区带牵引线，零遮挡） -->
        ${curBadgeSvg}
      </svg>
    `;
  }

  globalScope.HainanCharts = {
    buildGaugeSvg,
    buildTaxCompareSvg,
    buildSensitivityCurveSvg
  };
})(typeof window !== 'undefined' ? window : globalThis);
