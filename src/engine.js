/**
 * 海南自贸港加工增值免关税智能测算引擎（T001 核心确定性内核）
 *
 * 法规依据：
 * - 海关总署公告 2025 年第 158 号（加工增值免关税暂行办法）
 * - 海口海关公告〔2025〕6 号（实施要求、确认码与累计码）
 * - 琼府办〔2025〕34 号（海南自产货物认定与扣除）
 * - 财关税〔2025〕12 号 & 13 号（封关税收政策与进口征税商品清单）
 * - 海关总署等六部门公告 2025 年第 83 号（四类措施隔离）
 * - 海关总署令第 272 号 & 第 273 号（计征公式、四舍五入至分与审价规范）
 *
 * 设计红线：
 * 1. 全程使用 BigInt 定点精确计算，杜绝 IEEE 754 浮点误差。
 * 2. 30% 门槛判定采用精确交叉相乘（10 * S >= 13 * D），严禁先四舍五入再比较。
 * 3. 双层结论严格解耦：结论一（比例达标）与结论二（法定合规门槛）独立评估。
 */

(function (globalScope) {
  'use strict';

  const SCALE_DIGITS = 12;
  const SCALE = 10n ** BigInt(SCALE_DIGITS);

  /**
   * 精确解析十进制数字字符串为放大 10^12 倍的 BigInt
   * @param {string|number|bigint} input - 输入数值
   * @returns {bigint} 定点整数值
   */
  function toScaled(input) {
    if (typeof input === 'bigint') return input;
    if (input === null || input === undefined) return 0n;
    const raw = String(input).trim().replace(/,/g, '').replace(/%$/, '');
    if (raw === '' || raw === '-' || raw === '+') return 0n;
    if (!/^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/.test(raw)) {
      return 0n;
    }
    // 处理科学计数法
    let normalized = raw;
    if (/[eE]/.test(raw)) {
      normalized = Number(raw).toFixed(SCALE_DIGITS);
    }
    const neg = normalized.startsWith('-');
    const body = normalized.replace(/^[+-]/, '');
    const parts = body.split('.');
    const intPart = parts[0] || '0';
    let fracPart = parts[1] || '';
    if (fracPart.length > SCALE_DIGITS) {
      // 超出 12 位小数按传统四舍五入截断
      const roundDigit = Number(fracPart[SCALE_DIGITS]);
      fracPart = fracPart.slice(0, SCALE_DIGITS);
      let val = BigInt(intPart) * SCALE + BigInt(fracPart);
      if (roundDigit >= 5) val += 1n;
      return neg ? -val : val;
    }
    fracPart = fracPart.padEnd(SCALE_DIGITS, '0');
    const val = BigInt(intPart) * SCALE + BigInt(fracPart);
    return neg ? -val : val;
  }

  /**
   * BigInt 传统四舍五入除法（ROUND_HALF_UP）
   * @param {bigint} num - 分子
   * @param {bigint} den - 分母（非零）
   * @returns {bigint} 舍入后的商
   */
  function divRoundHalfUp(num, den) {
    if (den === 0n) return 0n;
    const neg = (num < 0n) !== (den < 0n);
    const a = num < 0n ? -num : num;
    const b = den < 0n ? -den : den;
    const q = a / b;
    const r = a % b;
    const res = r * 2n >= b ? q + 1n : q;
    return neg ? -res : res;
  }

  /**
   * BigInt 向上取整除法（用于确保逆算缺口足够跨过 30% 门槛）
   * @param {bigint} num - 非负分子
   * @param {bigint} den - 正分母
   * @returns {bigint} 向上取整后的商
   */
  function divCeilNonNeg(num, den) {
    if (den <= 0n || num <= 0n) return 0n;
    return (num + den - 1n) / den;
  }

  /**
   * 定点乘法（返回放大 10^12 的结果）
   */
  function mulScaled(a, b) {
    return divRoundHalfUp(a * b, SCALE);
  }

  /**
   * 定点除法（返回放大 10^12 的结果）
   */
  function divScaled(a, b) {
    if (b === 0n) return 0n;
    return divRoundHalfUp(a * SCALE, b);
  }

  /**
   * 将放大 10^12 的定点值按 ROUND_HALF_UP 格式化为指定小数位字符串
   * @param {bigint} scaled - 定点值
   * @param {number} dp - 小数位数
   * @returns {string}
   */
  function formatScaled(scaled, dp = 2) {
    const neg = scaled < 0n;
    const absVal = neg ? -scaled : scaled;
    const factor = 10n ** BigInt(SCALE_DIGITS - dp);
    const rounded = dp < SCALE_DIGITS ? divRoundHalfUp(absVal, factor) : absVal * (10n ** BigInt(dp - SCALE_DIGITS));
    const str = rounded.toString().padStart(dp + 1, '0');
    if (dp === 0) return (neg && rounded !== 0n ? '-' : '') + str;
    const intStr = str.slice(0, -dp);
    const fracStr = str.slice(-dp);
    return (neg && rounded !== 0n ? '-' : '') + intStr + '.' + fracStr;
  }

  /**
   * 将放大 10^12 的定点值按指定小数位舍入并返回新的定点值（对应海关 272 号令四舍五入至分）
   */
  function roundScaledTo(scaled, dp = 2) {
    return toScaled(formatScaled(scaled, dp));
  }

  /**
   * 千分位金额美化展示
   */
  function formatMoneyDisplay(scaled, dp = 2) {
    const s = formatScaled(scaled, dp);
    const parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return parts.join('.');
  }

  /**
   * 四类措施高风险 HS 前 4 位快速提示表（辅助识别，最终仍以动态业务日官方查询为准）
   */
  const QUOTA_PREFIXES = {
    '1001': '小麦（关税配额管理）',
    '1005': '玉米（关税配额管理）',
    '1006': '大米（关税配额管理）',
    '1701': '食糖（关税配额管理）',
    '5101': '羊毛（关税配额管理）',
    '5105': '毛条（关税配额管理）',
    '5201': '棉花（关税配额管理）',
    '3102': '氮肥/化肥（关税配额管理）',
    '3105': '复合肥/化肥（关税配额管理）'
  };

  /**
   * 在离线 13 号文 2323 项征税商品清单与 2026 样本表中检索 HS 编码或商品名称
   * @param {string} query - 8位/10位HS编码或中文关键词
   * @param {object} kb - 离线知识库对象
   * @returns {object} 检索结果
   */
  function searchTariffCatalog(query, kb) {
    const q = String(query || '').trim();
    if (!q || !kb) return { exactMatch: null, listMatches: [], sampleMatches: [], quotaWarning: null };

    const hs8 = q.replace(/\D/g, '').slice(0, 8);
    const hs4 = hs8.slice(0, 4);
    const quotaWarning = QUOTA_PREFIXES[hs4] || null;

    // 精确匹配 8 位编码（13 号文）
    let exactMatch = null;
    const listMatches = [];
    const list13 = kb.taxableList13 || [];
    for (let i = 0; i < list13.length; i++) {
      const row = list13[i];
      if (hs8.length === 8 && row[1] === hs8) {
        exactMatch = { seq: row[0], hs8: row[1], name: row[2], mfnRate: row[3], inList13: true };
      }
      if (listMatches.length < 30) {
        if ((hs8 && row[1].startsWith(hs8)) || row[2].includes(q)) {
          listMatches.push({ seq: row[0], hs8: row[1], name: row[2], mfnRate: row[3], inList13: true });
        }
      }
    }

    // 匹配 2026 精选 10 位税率表
    const sampleMatches = (kb.tariff2026Samples || []).filter((item) => {
      return (hs8 && item.hs_code_8.startsWith(hs8)) || item.goods_name.includes(q);
    });

    return { exactMatch, listMatches, sampleMatches, quotaWarning, hs8 };
  }

  /**
   * 依据海关总署令第 272 号从价计征进口三税（关税、消费税、增值税）
   * 单位：按传入的统一货币单位（元或万元），四舍五入精确到 2 位小数（若单位为万元，保留 4 位小数即分位精度）
   * @param {object} params
   * @param {bigint} params.customsVal - 计税价格（定点值）
   * @param {bigint} params.dutyRate - 关税税率（小数，如 12% 为 0.12）
   * @param {bigint} params.vatRate - 增值税税率（小数，如 13% 为 0.13）
   * @param {bigint} params.consRate - 消费税税率（小数，如 10% 为 0.10）
   * @param {boolean} params.exemptDuty - 是否免征进口关税
   * @param {number} params.roundDp - 舍入小数位（元=2，万元=6以保证换算成元仍精确至分）
   */
  function calcImportTaxesAdValorem({ customsVal, dutyRate, vatRate, consRate = 0n, exemptDuty = false, roundDp = 2 }) {
    const duty = exemptDuty ? 0n : roundScaledTo(mulScaled(customsVal, dutyRate), roundDp);
    let consTax = 0n;
    if (consRate > 0n && consRate < SCALE) {
      const consBase = divScaled(customsVal + duty, SCALE - consRate);
      consTax = roundScaledTo(mulScaled(consBase, consRate), roundDp);
    }
    const vatBase = customsVal + duty + consTax;
    const vatTax = roundScaledTo(mulScaled(vatBase, vatRate), roundDp);
    return {
      duty,
      consTax,
      vatTax,
      total: duty + consTax + vatTax
    };
  }

  /**
   * 加工增值免关税全维度主测算函数
   * @param {object} input - 完整业务输入对象
   * @param {object} [kb] - 可选离线知识库（用于 HS 编码与四类措施自动校验）
   * @returns {object} 结构化、可溯源的完整测算与诊断结果
   */
  function evaluateScenario(input, kb) {
    const unitMode = input.unitMode === 'yuan' ? 'yuan' : 'wan'; // 'wan' = 万元, 'yuan' = 元
    const unitLabel = unitMode === 'wan' ? '万元' : '元';
    const taxRoundDp = unitMode === 'wan' ? 4 : 2; // 万元下 4 位小数 = 1 元，6 位 = 1 分；展示保留 2~4 位
    const validationWarnings = [];

    const rawFxRate = toScaled(input.fxRate || '1');
    let effectiveFx = SCALE;
    if (input.fxRate !== undefined && input.fxRate !== '' && rawFxRate <= 0n) {
      validationWarnings.push({
        field: 'fxRate',
        severity: 'warn',
        message: '外币折算汇率须大于 0，当前已按 1.0000 兜底处理，请检查汇率输入。'
      });
    } else if (rawFxRate > 0n) {
      effectiveFx = rawFxRate;
    }

    const hundredPct = 100n * SCALE;

    // 1. 汇总进口料件（含运保费，按汇率折算人民币）
    const importItems = (input.importItems || []).map((item, idx) => {
      const label = item.name || `进口料件 #${idx + 1}`;
      const rawOrigAmt = toScaled(item.amount);
      let origAmt = rawOrigAmt;
      if (rawOrigAmt < 0n) {
        origAmt = 0n;
        validationWarnings.push({
          field: `importItems[${idx}].amount`,
          severity: 'error',
          message: `进口料件「${label}」金额不能为负数，已按 0 钳制处理。`
        });
      }
      const rmbAmt = mulScaled(origAmt, effectiveFx);
      const rawDutyPct = toScaled(item.dutyRate || '0');
      const rawVatPct = toScaled(item.vatRate || '13');
      const rawConsPct = toScaled(item.consRate || '0');

      let dutyRatePct = rawDutyPct;
      if (rawDutyPct < 0n) {
        dutyRatePct = 0n;
        validationWarnings.push({
          field: `importItems[${idx}].dutyRate`,
          severity: 'warn',
          message: `进口料件「${label}」关税率不能为负数，已按 0% 处理。`
        });
      }
      let vatRatePct = rawVatPct;
      if (rawVatPct < 0n || rawVatPct > 50n * SCALE) {
        vatRatePct = rawVatPct < 0n ? 0n : 50n * SCALE;
        validationWarnings.push({
          field: `importItems[${idx}].vatRate`,
          severity: 'warn',
          message: `进口料件「${label}」增值税率超出常规范围（0%–50%），已钳制处理。`
        });
      }
      let consRatePct = rawConsPct;
      if (rawConsPct < 0n || rawConsPct >= hundredPct) {
        consRatePct = 0n;
        validationWarnings.push({
          field: `importItems[${idx}].consRate`,
          severity: 'error',
          message: `进口料件「${label}」消费税率须在 0%–99.99% 之间（价内税率不可 ≥ 100%），该项已按 0% 钳制，请立即核正。`
        });
      }
      const dutyRate = divScaled(dutyRatePct, hundredPct);
      const vatRate = divScaled(vatRatePct, hundredPct);
      const consRate = divScaled(consRatePct, hundredPct);

      const hsInfo = item.hsCode && kb ? searchTariffCatalog(item.hsCode, kb) : null;
      const itemTaxesIfPaid = calcImportTaxesAdValorem({
        customsVal: rmbAmt,
        dutyRate,
        vatRate,
        consRate,
        exemptDuty: false,
        roundDp: unitMode === 'wan' ? 6 : 2
      });

      return {
        ...item,
        origAmt,
        rmbAmt,
        dutyRate,
        vatRate,
        consRate,
        hsInfo,
        taxesIfPaid: itemTaxesIfPaid
      };
    });

    const totalImport = importItems.reduce((acc, it) => acc + it.rmbAmt, 0n);

    // 2. 汇总境内采购料件（自动处理“含国内增值税价 → 不含税到厂价”换算 + 海南自产货物扣除）
    let totalDomesticGross = 0n;
    let totalDomesticExclTax = 0n;
    let totalHainanSelfFromItems = 0n;
    let hasItemLevelHainanFlag = false;

    const domesticItems = (input.domesticItems || []).map((item, idx) => {
      const label = item.name || `境内料件 #${idx + 1}`;
      const rawAmtSigned = toScaled(item.amount);
      let rawAmt = rawAmtSigned;
      if (rawAmtSigned < 0n) {
        rawAmt = 0n;
        validationWarnings.push({
          field: `domesticItems[${idx}].amount`,
          severity: 'error',
          message: `境内料件「${label}」金额不能为负数（严禁负数抵消分母拉高增值率），已按 0 钳制处理。`
        });
      }
      const rawVatPct = toScaled(item.vatRate || '13');
      const vatRatePct = rawVatPct < 0n ? 0n : rawVatPct;
      const vatRate = divScaled(vatRatePct, hundredPct);
      // 158号公告第四条：境内采购料件按不含国内增值税的到厂价计算
      const exclTaxAmt = item.isTaxIncluded ? divScaled(rawAmt, SCALE + vatRate) : rawAmt;
      totalDomesticGross += rawAmt;
      totalDomesticExclTax += exclTaxAmt;
      if (typeof item.isHainanSelfProduced === 'boolean') {
        hasItemLevelHainanFlag = true;
      }
      if (item.isHainanSelfProduced) {
        totalHainanSelfFromItems += exclTaxAmt;
      }
      return {
        ...item,
        rawAmt,
        exclTaxAmt,
        vatRate
      };
    });

    // 若明细行已显式声明 isHainanSelfProduced 布尔标志，以明细勾选汇总为准（防止取消勾选后残留旧独立值）；
    // 否则回退到独立的 hainanSelfProducedAmount（兼容无行级标记的编程调用）
    const rawExplicitHainanSelf = toScaled(input.hainanSelfProducedAmount || '0');
    let explicitHainanSelf = rawExplicitHainanSelf;
    if (rawExplicitHainanSelf < 0n) {
      explicitHainanSelf = 0n;
      validationWarnings.push({
        field: 'hainanSelfProducedAmount',
        severity: 'warn',
        message: '海南自产货物扣除额不能为负数，已按 0 处理。'
      });
    }
    const hainanSelfDeduct = hasItemLevelHainanFlag
      ? totalHainanSelfFromItems
      : (explicitHainanSelf > totalDomesticExclTax ? totalDomesticExclTax : explicitHainanSelf);

    const effectiveDomestic = totalDomesticExclTax - hainanSelfDeduct;
    const effectiveDenom = totalImport + effectiveDomestic;
    const denomWithoutHainanDeduct = totalImport + totalDomesticExclTax;

    // 3. 内销价格检查（资料完整性校验，对应官方“椰浆粉案例”）
    const rawSalesPrice = (input.salesPrice !== '' && input.salesPrice !== null && input.salesPrice !== undefined)
      ? toScaled(input.salesPrice)
      : 0n;
    if (rawSalesPrice < 0n) {
      validationWarnings.push({
        field: 'salesPrice',
        severity: 'error',
        message: '制成品内销成交价格不能为负数，已暂停判定，请输入有效正数。'
      });
    }
    const hasSalesPrice = input.salesPrice !== '' && input.salesPrice !== null && input.salesPrice !== undefined && rawSalesPrice > 0n;
    const salesPrice = hasSalesPrice ? rawSalesPrice : 0n;
    const complianceInput = input.compliance || {};
    const isDataIncomplete = !hasSalesPrice || totalImport <= 0n || complianceInput.isInfoComplete === false;

    // 4. 加工增值率精确计算（含“未扣除海南自产”对照值）
    let rawRatio = 0n;
    let rawRatioWithoutHainan = 0n;
    let ratioQualified = false;
    let valueAddedAmount = 0n;
    let minSalesNeeded = 0n;
    let priceGap = 0n;
    let maxMatAllowed = 0n;
    let matReductionNeeded = 0n;
    let pctPointGap = 0n;
    let hainanReplaceNeeded = 0n;
    let canSolveByHainanOnly = false;
    let remainingPriceGapAfterMaxHainan = 0n;

    if (!isDataIncomplete && effectiveDenom > 0n) {
      valueAddedAmount = salesPrice - effectiveDenom;
      rawRatio = divScaled(valueAddedAmount, effectiveDenom);
      // 严禁先四舍五入：直接用 10 * salesPrice >= 13 * effectiveDenom 精确比较
      ratioQualified = 10n * salesPrice >= 13n * effectiveDenom;

      if (denomWithoutHainanDeduct > 0n) {
        rawRatioWithoutHainan = divScaled(salesPrice - denomWithoutHainanDeduct, denomWithoutHainanDeduct);
      }

      // 逆算 1：固定料件，所需最低内销价 = effectiveDenom * 1.3
      minSalesNeeded = divCeilNonNeg(effectiveDenom * 13n, 10n);
      priceGap = ratioQualified ? 0n : (minSalesNeeded > salesPrice ? minSalesNeeded - salesPrice : 0n);

      // 逆算 2：固定内销价，允许的最高料件合计 = floor(salesPrice * 10 / 13)
      maxMatAllowed = (salesPrice * 10n) / 13n;
      matReductionNeeded = ratioQualified ? 0n : (effectiveDenom > maxMatAllowed ? effectiveDenom - maxMatAllowed : 0n);

      // 距离 30% 的百分点差值
      const threshold = (3n * SCALE) / 10n;
      pctPointGap = ratioQualified ? 0n : (threshold > rawRatio ? (threshold - rawRatio) * 100n : 0n);

      // 延伸 1（路径 A）：琼府办〔2025〕34号 海南自产料件替代逆算
      // 把普通境内料件中的 X 替换为海南自产货物，分母减少 X、分子增加 X，达标需 X >= matReductionNeeded
      hainanReplaceNeeded = matReductionNeeded;
      canSolveByHainanOnly = !ratioQualified && effectiveDomestic >= hainanReplaceNeeded && hainanReplaceNeeded > 0n;
      if (!ratioQualified && effectiveDomestic < hainanReplaceNeeded) {
        const denomAfterAllHainan = totalImport; // 全部境内料件换成海南自产后，分母只剩进口料件
        const minSalesAfterAllHainan = divCeilNonNeg(denomAfterAllHainan * 13n, 10n);
        remainingPriceGapAfterMaxHainan = minSalesAfterAllHainan > salesPrice ? minSalesAfterAllHainan - salesPrice : 0n;
      }
    }

    // 5. 延伸 1（路径 B）：上下游联合保税加工“累计码”测算（海口海关 6 号公告）
    let chainResult = null;
    if (input.chain && input.chain.enabled && !isDataIncomplete) {
      const rawUpImp = toScaled(input.chain.upstreamImport || '0');
      const rawUpDom = toScaled(input.chain.upstreamDomestic || '0');
      const rawUpTransfer = toScaled(input.chain.upstreamTransfer || '0');
      if (rawUpImp < 0n || rawUpDom < 0n || rawUpTransfer < 0n) {
        validationWarnings.push({
          field: 'chain',
          severity: 'error',
          message: '累计码上下游料件及结转金额不能为负数，已按 0 钳制处理。'
        });
      }
      const upImp = rawUpImp < 0n ? 0n : rawUpImp;
      const upDom = rawUpDom < 0n ? 0n : rawUpDom;
      const upTransfer = rawUpTransfer < 0n ? 0n : rawUpTransfer;
      const upDenom = upImp + upDom;
      const upRatio = upDenom > 0n ? divScaled(upTransfer - upDenom, upDenom) : 0n;
      const upQualified = upDenom > 0n && 10n * upTransfer >= 13n * upDenom;

      // 下游单独看（把上游结转价当料件 + 本厂有效境内料件）
      const downSoloDenom = upTransfer + effectiveDomestic;
      const downSoloRatio = downSoloDenom > 0n ? divScaled(salesPrice - downSoloDenom, downSoloDenom) : 0n;
      const downSoloQualified = downSoloDenom > 0n && 10n * salesPrice >= 13n * downSoloDenom;

      // 凭累计码全链条合并：进口料件取上游原保税进口料件（若本厂另有新增进口料件则累加，此处兼容演示设 upImp 为链条初始保税料件）
      const mergedImport = upImp > 0n ? upImp : totalImport;
      const mergedDomestic = upDom + effectiveDomestic;
      const mergedDenom = mergedImport + mergedDomestic;
      const mergedRatio = mergedDenom > 0n ? divScaled(salesPrice - mergedDenom, mergedDenom) : 0n;
      const mergedQualified = mergedDenom > 0n && 10n * salesPrice >= 13n * mergedDenom;

      chainResult = {
        enabled: true,
        upstreamName: input.chain.upstreamName || '上游备案加工企业（虚构数据）',
        upImp,
        upDom,
        upTransfer,
        upRatio,
        upQualified,
        downSoloDenom,
        downSoloRatio,
        downSoloQualified,
        mergedImport,
        mergedDomestic,
        mergedDenom,
        mergedRatio,
        mergedQualified
      };
    }

    // 若启用了累计码，统一按合并口径同步主分母、百分点缺口与逆算缺口（杜绝 D3 上下视图打架）
    const isChainActive = Boolean(chainResult && chainResult.enabled);
    const effectiveRatioQualified = isChainActive ? chainResult.mergedQualified : ratioQualified;
    const effectiveDisplayRatio = isChainActive ? chainResult.mergedRatio : rawRatio;
    const activeImport = isChainActive ? chainResult.mergedImport : totalImport;
    const activeDomestic = isChainActive ? chainResult.mergedDomestic : effectiveDomestic;
    const activeDenom = isChainActive ? chainResult.mergedDenom : effectiveDenom;
    const activeValueAdded = (!isDataIncomplete && activeDenom > 0n) ? (salesPrice - activeDenom) : 0n;

    const singleFactoryMinSalesNeeded = minSalesNeeded;
    if (!isDataIncomplete && isChainActive && activeDenom > 0n) {
      const threshold = (3n * SCALE) / 10n;
      pctPointGap = effectiveRatioQualified ? 0n : (threshold > effectiveDisplayRatio ? (threshold - effectiveDisplayRatio) * 100n : 0n);
      minSalesNeeded = divCeilNonNeg(activeDenom * 13n, 10n);
      priceGap = effectiveRatioQualified ? 0n : (minSalesNeeded > salesPrice ? minSalesNeeded - salesPrice : 0n);
      maxMatAllowed = (salesPrice * 10n) / 13n;
      matReductionNeeded = effectiveRatioQualified ? 0n : (activeDenom > maxMatAllowed ? activeDenom - maxMatAllowed : 0n);
      hainanReplaceNeeded = matReductionNeeded;
      canSolveByHainanOnly = !effectiveRatioQualified && effectiveDomestic >= hainanReplaceNeeded && hainanReplaceNeeded > 0n;
    }

    // 6. 结论二：法定合规门槛逐项体检（与比例达标严格解耦）
    const autoQuotaHits = importItems
      .filter((it) => it.hsInfo && it.hsInfo.quotaWarning)
      .map((it) => `${it.name || it.hsCode}（${it.hsInfo.quotaWarning}）`);
    const hitFourMeasures = Boolean(complianceInput.isFourMeasures) || autoQuotaHits.length > 0;

    const complianceChecks = [
      {
        id: 'data_completeness',
        title: '申报价格与料件明细完整性',
        passed: !isDataIncomplete,
        severity: 'blocker',
        detail: isDataIncomplete
          ? '缺少内销成交价或关键料件税基，依据审慎原则暂停测算，不输出免税结论（参考官方“椰浆粉案例”）。'
          : '进口料件、境内采购料件及内销成交价齐备，可进入法定公式核算。',
        policyId: 'P-158-4'
      },
      {
        id: 'encouraged_industry',
        title: '鼓励类产业企业主体资格',
        passed: complianceInput.isEncouraged !== false && input.industryCode !== 'NON-ENC-00',
        severity: 'blocker',
        detail: (complianceInput.isEncouraged !== false && input.industryCode !== 'NON-ENC-00')
          ? '符合《海南自由贸易港鼓励类产业目录（2024年本）》范围，具有独立法人资格。'
          : '未落入鼓励类产业目录或非海南独立法人，不符合享惠主体前置要求。',
        policyId: 'P-227-CAT'
      },
      {
        id: 'filing_and_erp',
        title: '公共平台备案、专用账册与 ERP 联网',
        passed: complianceInput.isFiledAndErp !== false,
        severity: 'warning_blocker',
        detail: complianceInput.isFiledAndErp !== false
          ? '已完成省商务厅审核与海口海关备案，设立加工增值专用账册并实现 ERP 数据联网。'
          : '尚未完成加工增值备案或未建立 ERP 与海关联网监管，需补办备案后方可申请确认码。',
        policyId: 'P-158-5-7'
      },
      {
        id: 'substantial_processing',
        title: '实质性加工工艺校验（排除微小加工）',
        passed: complianceInput.isSubstantialProcessing !== false,
        severity: 'blocker',
        detail: complianceInput.isSubstantialProcessing !== false
          ? `已确认发生实质性生产加工${complianceInput.processingDesc ? '：' + complianceInput.processingDesc : ''}。`
          : '命中“仅贴标、换包装、分装、简单混合”等微小加工红线！即便增值率 ≥ 30%，依法亦不予免征进口关税。',
        policyId: 'P-158-11'
      },
      {
        id: 'four_measures',
        title: '四类贸易措施与关税配额排查',
        passed: !hitFourMeasures,
        severity: 'blocker',
        detail: !hitFourMeasures
          ? '未命中关税配额、反倾销/反补贴/保障措施等四类措施（注：实操申报日仍须核查中国贸易救济信息网最新动态）。'
          : `触发四类措施监管红线${autoQuotaHits.length ? '（自动检出：' + autoQuotaHits.join('；') + '）' : ''}！须设立专用账册隔离，成品内销按全部保税进口料件征税并执行四类措施。`,
        policyId: 'P-83-FOUR'
      }
    ];

    const allCompliancePassed = complianceChecks.every((c) => c.passed);
    const failedChecks = complianceChecks.filter((c) => !c.passed);

    // 最终综合状态码
    let finalStatus = 'PASS'; // PASS | RATIO_FAIL | COMPLIANCE_FAIL | BOTH_FAIL | INCOMPLETE
    let finalTitle = '双门槛全部达标：依法可申请免征进口关税';
    let finalSummary = '加工增值比例达到或超过 30%，且全部法定合规前提校验通过，可凭“单一窗口”生成的确认码办理二线免关税申报（照章缴纳进口环节增值税和消费税）。';

    if (isDataIncomplete) {
      finalStatus = 'INCOMPLETE';
      finalTitle = '资料不足，暂停输出免税结论';
      finalSummary = '缺少必需的成交价格或料件成本明细，严禁拍脑袋估算，请补全单证后再复算。';
    } else if (effectiveRatioQualified && !allCompliancePassed) {
      finalStatus = 'COMPLIANCE_FAIL';
      finalTitle = '比例已达 30%，但触发法定排除/门槛拦截——不能免关税！';
      finalSummary = `虽然加工增值率达到 ${formatScaled(effectiveDisplayRatio * 100n, 2)}%，但未通过 ${failedChecks.length} 项法定合规条件（${failedChecks.map((f) => f.title).join('、')}），依据 158 号公告不得免征进口关税。`;
    } else if (!effectiveRatioQualified && allCompliancePassed) {
      finalStatus = 'RATIO_FAIL';
      finalTitle = '合规前提通过，但加工增值率未达 30%——暂不能免关税';
      finalSummary = `当前未舍入精确增值率为 ${formatScaled(effectiveDisplayRatio * 100n, 4)}%（显示 ${formatScaled(effectiveDisplayRatio * 100n, 2)}%），距 30% 红线还差 ${formatScaled(pctPointGap, 2)} 个百分点。`;
    } else if (!effectiveRatioQualified && !allCompliancePassed) {
      finalStatus = 'BOTH_FAIL';
      finalTitle = '比例未达 30% 且存在法定合规拦截——不能免关税';
      finalSummary = '当前既未满足 30% 加工增值比例，又存在前置合规缺口，须同步整改合规门槛与优化增值结构。';
    }

    // 7. 延伸 2：“真省多少钱”二线进口三税全账单对比
    const rawFinishedVatPct = toScaled(input.finishedVatRate || '13');
    let finishedVatPct = rawFinishedVatPct;
    if (rawFinishedVatPct < 0n || rawFinishedVatPct > 50n * SCALE) {
      finishedVatPct = rawFinishedVatPct < 0n ? 0n : 50n * SCALE;
      validationWarnings.push({
        field: 'finishedVatRate',
        severity: 'warn',
        message: '制成品进口增值税率超出常规范围（0%–50%），已钳制处理。'
      });
    }
    const rawFinishedConsPct = toScaled(input.finishedConsRate || '0');
    let finishedConsPct = rawFinishedConsPct;
    if (rawFinishedConsPct < 0n || rawFinishedConsPct >= hundredPct) {
      finishedConsPct = 0n;
      validationWarnings.push({
        field: 'finishedConsRate',
        severity: 'error',
        message: '制成品进口消费税率须在 0%–99.99% 之间（价内税率不可 ≥ 100%），该项已按 0% 钳制，请立即核正。'
      });
    }
    const finishedVatRate = divScaled(finishedVatPct, hundredPct);
    const finishedConsRate = divScaled(finishedConsPct, hundredPct);

    // 方案 B（不免关税：按各进口料件原值与税率补缴进口三税，对应财关税12号第二条）
    const planB = importItems.reduce(
      (acc, it) => ({
        duty: acc.duty + it.taxesIfPaid.duty,
        consTax: acc.consTax + it.taxesIfPaid.consTax,
        vatTax: acc.vatTax + it.taxesIfPaid.vatTax,
        total: acc.total + it.taxesIfPaid.total
      }),
      { duty: 0n, consTax: 0n, vatTax: 0n, total: 0n }
    );

    // 方案 A（达标免征进口关税，照章征收进口环节增消税）
    // 口径 1（实务主流，标注 G-009 待书面复核）：以制成品内销价格为基数计征进口环节消费税与增值税（关税=0）
    const planA_FinishedBase = hasSalesPrice
      ? calcImportTaxesAdValorem({
          customsVal: salesPrice,
          dutyRate: 0n,
          vatRate: finishedVatRate,
          consRate: finishedConsRate,
          exemptDuty: true,
          roundDp: unitMode === 'wan' ? 6 : 2
        })
      : { duty: 0n, consTax: 0n, vatTax: 0n, total: 0n };

    // 口径 2（对照参考）：以进口料件原值为基数免关税照章征进口环节增消税
    const planA_MaterialBase = importItems.reduce(
      (acc, it) => {
        const t = calcImportTaxesAdValorem({
          customsVal: it.rmbAmt,
          dutyRate: 0n,
          vatRate: it.vatRate,
          consRate: it.consRate,
          exemptDuty: true,
          roundDp: unitMode === 'wan' ? 6 : 2
        });
        return {
          duty: 0n,
          consTax: acc.consTax + t.consTax,
          vatTax: acc.vatTax + t.vatTax,
          total: acc.total + t.total
        };
      },
      { duty: 0n, consTax: 0n, vatTax: 0n, total: 0n }
    );

    // 直接免征的进口关税额（关税为不可抵扣硬成本，免征即 100% 转化为企业毛利！）
    const dutySaved = planB.duty;
    // 连带减少的消费税与增值税（在料件基数口径下，因关税归零引起的税上税减少）
    const cascadeTaxSavedMaterialBase = planB.total - planA_MaterialBase.total;

    // 8. 动态生成下一步通关行动清单（延伸 4：衔接 T005 与 159 号 / 6 号 / 4 号公告）
    const actionChecklist = buildActionChecklist({
      finalStatus,
      isAeo: Boolean(complianceInput.isAeo),
      useHainanSelf: hainanSelfDeduct > 0n,
      useChain: Boolean(chainResult && chainResult.mergedQualified),
      hitFourMeasures,
      failedChecks
    });

    // 9. 商业划算度决策分析（“调优凑 30% vs 放弃免税直接补税”四路径横向对比）
    const economics = buildEconomicsAnalysis({
      isDataIncomplete,
      unitMode,
      unitLabel,
      finalStatus,
      effectiveRatioQualified,
      effectiveDisplayRatio,
      allCompliancePassed,
      hitFourMeasures,
      isSubstantialProcessing: complianceInput.isSubstantialProcessing !== false,
      failedChecks,
      totalImport,
      effectiveDomestic,
      activeDenom,
      salesPrice,
      dutySaved,
      priceGap,
      matReductionNeeded,
      hainanReplaceNeeded,
      canSolveByHainanOnly,
      remainingPriceGapAfterMaxHainan
    });

    // 10. 盈亏与增值率敏感度曲线数据（内销价变动 -15% ~ +25%，步长 5%，精确插入 30% 达标临界点）
    const sensitivityCurve = buildSensitivityCurve({
      isDataIncomplete,
      activeDenom,
      salesPrice,
      unitMode
    });

    return {
      unitMode,
      unitLabel,
      taxRoundDp,
      isDataIncomplete,
      validationWarnings,
      totals: {
        totalImport,
        totalDomesticGross,
        totalDomesticExclTax,
        hainanSelfDeduct,
        effectiveDomestic,
        effectiveDenom,
        denomWithoutHainanDeduct,
        salesPrice,
        valueAddedAmount,
        isChainActive,
        activeImport,
        activeDomestic,
        activeDenom,
        activeValueAdded
      },
      importItems,
      domesticItems,
      ratio: {
        rawRatio,
        rawRatioPctStr: formatScaled(rawRatio * 100n, 4) + '%',
        displayPctStr: formatScaled(rawRatio * 100n, 2) + '%',
        effectiveDisplayRatio,
        effectiveDisplayPctStr: formatScaled(effectiveDisplayRatio * 100n, 2) + '%',
        effectiveRawPctStr: formatScaled(effectiveDisplayRatio * 100n, 4) + '%',
        rawRatioWithoutHainan,
        withoutHainanPctStr: formatScaled(rawRatioWithoutHainan * 100n, 2) + '%',
        qualified: ratioQualified,
        effectiveQualified: effectiveRatioQualified,
        pctPointGap,
        pctPointGapStr: formatScaled(pctPointGap, 2)
      },
      gaps: {
        minSalesNeeded,
        singleFactoryMinSalesNeeded,
        priceGap,
        maxMatAllowed,
        matReductionNeeded,
        hainanReplaceNeeded,
        canSolveByHainanOnly,
        remainingPriceGapAfterMaxHainan
      },
      chainResult,
      compliance: {
        checks: complianceChecks,
        allPassed: allCompliancePassed,
        failedChecks
      },
      verdict: {
        status: finalStatus,
        title: finalTitle,
        summary: finalSummary
      },
      taxes: {
        planB_PayOnMaterial: planB,
        planA_FinishedBase,
        planA_MaterialBase,
        dutySaved,
        cascadeTaxSavedMaterialBase
      },
      economics,
      sensitivityCurve,
      actionChecklist
    };
  }

  /**
   * 商业划算度决策分析：“调优凑 30% vs 放弃免税直接补税”四路径横向对比
   * 全程基于 BigInt 定点计算，提供务实 CFO 级经营洞察
   */
  function buildEconomicsAnalysis({
    isDataIncomplete,
    unitMode,
    unitLabel,
    finalStatus,
    effectiveRatioQualified,
    effectiveDisplayRatio,
    allCompliancePassed,
    hitFourMeasures,
    isSubstantialProcessing,
    failedChecks,
    totalImport,
    effectiveDomestic,
    activeDenom,
    salesPrice,
    dutySaved,
    priceGap,
    matReductionNeeded,
    hainanReplaceNeeded,
    canSolveByHainanOnly,
    remainingPriceGapAfterMaxHainan
  }) {
    const dpExact = unitMode === 'wan' ? 4 : 2;
    const dutySavedStr = formatMoneyDisplay(dutySaved, 2);
    const dutySavedExactStr = formatScaled(dutySaved, dpExact);
    const vatDeductibleNote = '进口增值税对一般纳税人可抵扣销项税，进口关税属于不可抵扣硬成本，免征即 100% 增厚企业税前毛利。';

    if (isDataIncomplete || activeDenom <= 0n || salesPrice <= 0n) {
      return {
        available: false,
        dutySaved,
        dutySavedStr,
        dutySavedExactStr,
        dutySavedPctOfSales: 0n,
        dutySavedPctOfSalesStr: '--',
        dutySavedPctOfImport: 0n,
        dutySavedPctOfImportStr: '--',
        vatDeductibleNote,
        priceGap: 0n,
        priceGapPct: 0n,
        priceGapPctStr: '--',
        matReductionNeeded: 0n,
        matReductionPct: 0n,
        matReductionPctStr: '--',
        priceGapToDutyRatio: 0n,
        priceGapToDutyRatioStr: '--',
        matReductionToDutyRatio: 0n,
        matReductionToDutyRatioStr: '--',
        hainanReplacePool: effectiveDomestic,
        hainanReplaceNeeded: 0n,
        canSolveByHainanOnly: false,
        remainingPriceGapAfterMaxHainan: 0n,
        isWorthChasingExemption: false,
        bestOptionId: 'complete_data',
        options: [],
        recommendation: {
          headline: '请先补齐成交价与料件明细，再评估免税商业划算度',
          badge: '待补齐单证',
          tone: 'info',
          detail: '缺少内销成交价或有效进口料件税基，无法准确量化免征关税毛利收益与四条调优路径成本。',
          actionHint: '补齐报价与采购单证后重新测算'
        }
      };
    }

    const dutySavedPctOfSales = divScaled(dutySaved, salesPrice);
    const dutySavedPctOfSalesStr = formatScaled(dutySavedPctOfSales * 100n, 2) + '%';
    const dutySavedPctOfImport = totalImport > 0n ? divScaled(dutySaved, totalImport) : 0n;
    const dutySavedPctOfImportStr = formatScaled(dutySavedPctOfImport * 100n, 2) + '%';

    const priceGapPct = divScaled(priceGap, salesPrice);
    const priceGapPctStr = formatScaled(priceGapPct * 100n, 2) + '%';
    const matReductionPct = divScaled(matReductionNeeded, activeDenom);
    const matReductionPctStr = formatScaled(matReductionPct * 100n, 2) + '%';

    const priceGapToDutyRatio = dutySaved > 0n ? divScaled(priceGap, dutySaved) : 0n;
    const priceGapToDutyRatioStr = dutySaved > 0n ? formatScaled(priceGapToDutyRatio, 2) + 'x' : '--';
    const matReductionToDutyRatio = dutySaved > 0n ? divScaled(matReductionNeeded, dutySaved) : 0n;
    const matReductionToDutyRatioStr = dutySaved > 0n ? formatScaled(matReductionToDutyRatio, 2) + 'x' : '--';

    const hainanNeedShareOfPool = effectiveDomestic > 0n
      ? divScaled(hainanReplaceNeeded > effectiveDomestic ? effectiveDomestic : hainanReplaceNeeded, effectiveDomestic)
      : 0n;

    // 判断商业决策建议与最优路径
    let bestOptionId = 'already_qualified';
    let isWorthChasingExemption = true;
    let recommendation = null;

    const threePct = (3n * SCALE) / 100n;
    const tenPct = (10n * SCALE) / 100n;
    const twoPctPoints = (2n * SCALE) / 100n;
    const thirtyPct = (30n * SCALE) / 100n;

    if (finalStatus === 'COMPLIANCE_FAIL' || finalStatus === 'BOTH_FAIL') {
      bestOptionId = 'fix_compliance';
      isWorthChasingExemption = false;
      if (hitFourMeasures) {
        recommendation = {
          headline: `触发四类措施红线：禁止免税，建议按常规补税（${dutySavedStr} ${unitLabel}）或改走一线复运出口`,
          badge: '红线阻断·不可免税',
          tone: 'danger',
          detail: `涉及关税配额/贸易救济等四类措施商品须设专用账册隔离（83号公告），即使增值率达标也无法享受 30% 免关税政策。内销须按进口料件补缴关税 ${dutySavedStr} ${unitLabel} 并执行配额/救济措施，建议评估改走一线复运出口或调整非受限原料。`,
          actionHint: '核查专用账册隔离与一线出口可行性'
        };
      } else if (!isSubstantialProcessing) {
        const tinyDuty = dutySaved <= (1n * SCALE) && unitMode === 'wan';
        recommendation = {
          headline: '仅属微小加工被一票否决：须权衡产线升级成本 vs 直接补税',
          badge: '工艺拦截·谨慎投入',
          tone: 'danger',
          detail: `当前仅贴标/分装/换包装无法免税（158号公告第十一条）。本批直接可免关税为 ${dutySavedStr} ${unitLabel}（占内销额 ${dutySavedPctOfSalesStr}），${tinyDuty ? '单批关税额相对有限，若仅为凑实质性加工投入高额设备改造成本可能得不偿失，请结合全年出货量核算投资回收期；' : '如全年批量大，'}可评估升级为实质性深加工工艺，否则直接按进口料件补税更稳妥。`,
          actionHint: '核算年化免税额与实质性工艺改造 ROI'
        };
      } else {
        recommendation = {
          headline: `前置资格拦截（${failedChecks.map((f) => f.title).join('、')}）：先补齐资质再享 ${dutySavedStr} ${unitLabel} 免税红利`,
          badge: '资质待整改',
          tone: 'danger',
          detail: `当前每批可免征不可抵扣进口关税 ${dutySavedStr} ${unitLabel}（增厚毛利 ${dutySavedPctOfSalesStr}），但因前置合规门槛未通过暂无法申领确认码，建议先完成鼓励类认定、公共平台备案及 ERP 联网验收。`,
          actionHint: '优先整改前置合规门槛'
        };
      }
    } else if (finalStatus === 'PASS') {
      bestOptionId = 'already_qualified';
      isWorthChasingExemption = dutySaved > 0n;
      const safetyBuffer = effectiveDisplayRatio > thirtyPct ? effectiveDisplayRatio - thirtyPct : 0n;
      if (dutySaved === 0n) {
        recommendation = {
          headline: '已满足 30% 与合规双门槛，但当前进口料件关税率为 0%',
          badge: '达标·零关税原料',
          tone: 'info',
          detail: '加工增值率已达标且合规通过，因进口料件关税率为 0%，免征关税直接收益为 0.00，仍须照章核算二线进口环节增值税与消费税。',
          actionHint: '核对进口料件 10 位税则号与实际税率'
        };
      } else if (safetyBuffer < twoPctPoints) {
        recommendation = {
          headline: `已达标且直接省税 ${dutySavedStr} ${unitLabel}，但安全垫较薄（仅超红线 ${formatScaled(safetyBuffer * 100n, 2)} 个百分点）`,
          badge: '达标·注意安全垫',
          tone: 'pass',
          detail: `本批可免征不可抵扣进口关税 ${dutySavedStr} ${unitLabel}（直接增厚毛利率 ${dutySavedPctOfSalesStr}）。但当前增值率贴近 30% 临界线，若申报当日海关计征汇率或料价微幅波动极易跌破 30%，建议提前锁定汇率或储备海南自产料件作为安全垫。`,
          actionHint: '申报确认码并预留 2% 以上增值安全垫'
        };
      } else {
        recommendation = {
          headline: `达标且商业收益显著：立即申领确认码，单批净增毛利 ${dutySavedStr} ${unitLabel}`,
          badge: '强烈推荐·立享免税',
          tone: 'pass',
          detail: `本批免征不可抵扣进口关税 ${dutySavedStr} ${unitLabel}（占内销额 ${dutySavedPctOfSalesStr}），安全垫充足（高于 30% 红线 ${formatScaled(safetyBuffer * 100n, 2)} 个百分点），建议立即通过海南“单一窗口”申报加工增值确认码并办理二线免关税通关。`,
          actionHint: '通过单一窗口申领确认码出岛'
        };
      }
    } else {
      // RATIO_FAIL（合规通过但未达 30%）：横向权衡四条路径的真实生意划算度
      if (dutySaved === 0n) {
        bestOptionId = 'pay_duty';
        isWorthChasingExemption = false;
        recommendation = {
          headline: '当前进口关税率为 0%：无需为凑 30% 强行提价或调整供应链',
          badge: '直接走常规通关',
          tone: 'warn',
          detail: '当前进口料件应缴关税额为 0.00，强行调优凑 30% 无任何关税节余，建议维持正常定价与采购节奏。',
          actionHint: '无需调优，维持原经营定价'
        };
      } else if (canSolveByHainanOnly) {
        bestOptionId = 'hainan_self';
        isWorthChasingExemption = true;
        recommendation = {
          headline: `最优商业路径：替换 ${formatMoneyDisplay(hainanReplaceNeeded, dpExact)} ${unitLabel} 海南自产料件，零改价立省 ${dutySavedStr} ${unitLabel} 关税`,
          badge: '首选·海南自产替代',
          tone: 'pass',
          detail: `无需冒客户丢单风险抬高内销价，也无需强压海外供应商！只需将现有普通境内料件（${formatMoneyDisplay(effectiveDomestic, 2)} ${unitLabel}）中的 ${formatMoneyDisplay(hainanReplaceNeeded, dpExact)} ${unitLabel} 替换为《经认定的海南自产货物名录》料件（琼府办〔2025〕34号），即可合规跨过 30% 门槛，净省不可抵扣关税 ${dutySavedStr} ${unitLabel}（增厚毛利 ${dutySavedPctOfSalesStr}）。`,
          actionHint: '在「合规优化器」一键模拟海南自产替代'
        };
      } else if (priceGap <= dutySaved / 2n || (priceGapPct <= threePct && priceGap <= dutySaved)) {
        bestOptionId = 'raise_price';
        isWorthChasingExemption = true;
        recommendation = {
          headline: `极高性价比临界批：微调 ${formatMoneyDisplay(priceGap, dpExact)} ${unitLabel}（+${priceGapPctStr}）即可撬动 ${dutySavedStr} ${unitLabel} 纯毛利`,
          badge: '高杠杆·微调达标',
          tone: 'pass',
          detail: `距 30% 门槛仅一步之遥！只需合理提价 ${formatMoneyDisplay(priceGap, dpExact)} ${unitLabel}（涨幅仅 ${priceGapPctStr}，仅为免税收益的 ${priceGapToDutyRatioStr}）或压降料件成本 ${formatMoneyDisplay(matReductionNeeded, dpExact)} ${unitLabel}（-${matReductionPctStr}），即可免征 ${dutySavedStr} ${unitLabel} 不可抵扣关税。注意：调价须基于真实商业成交与产品升级，严禁违背海关总署令第 273 号虚构报价。`,
          actionHint: '优先通过产品升级温和议价或供应链微降本'
        };
      } else if (priceGap > dutySaved || priceGapPct > tenPct) {
        bestOptionId = 'pay_duty';
        isWorthChasingExemption = false;
        recommendation = {
          headline: `理性止损提醒：强行提价（需涨 ${formatMoneyDisplay(priceGap, 2)} ${unitLabel}）可能得不偿失，建议优先评估直接补税（${dutySavedStr} ${unitLabel}）`,
          badge: '慎防得不偿失·权衡补税',
          tone: 'warn',
          detail: `无足够普通境内料件可替换海南自产，若单靠提价凑 30%，需涨价 ${formatMoneyDisplay(priceGap, 2)} ${unitLabel}（涨幅 +${priceGapPctStr}），已达到可免关税额 ${dutySavedStr} ${unitLabel} 的 ${priceGapToDutyRatioStr}！强行提价极易引发客户丢单与海关 273 号令审价稽查风险。务实建议：① 优先对接岛内上下游备案厂申请“累计码”联合增值；② 若无联产条件，理性放弃本批免税、直接按进口料件补缴关税 ${dutySavedStr} ${unitLabel} 以保住市场与现金流。`,
          actionHint: '评估上下游累计码，或理性接受直接补税'
        };
      } else {
        bestOptionId = effectiveDomestic > 0n ? 'hainan_self' : 'cut_cost';
        isWorthChasingExemption = true;
        recommendation = {
          headline: `中等缺口可博弈：可免关税 ${dutySavedStr} ${unitLabel} 高于提价缺口，建议组合优化达标`,
          badge: '组合优化·审慎权衡',
          tone: 'info',
          detail: `本批免征关税收益 ${dutySavedStr} ${unitLabel} 高于单靠提价缺口 ${formatMoneyDisplay(priceGap, 2)} ${unitLabel}（+${priceGapPctStr}）与降本缺口 ${formatMoneyDisplay(matReductionNeeded, 2)} ${unitLabel}（-${matReductionPctStr}）。${effectiveDomestic > 0n ? `建议先将现有 ${formatMoneyDisplay(effectiveDomestic, 2)} ${unitLabel} 普通境内料件全部替换为海南自产（可将提价缺口压缩至 ${formatMoneyDisplay(remainingPriceGapAfterMaxHainan, 2)} ${unitLabel}），` : ''}再结合工艺深加工、供应链议价或上下游“累计码”达标；如终端客户对价格高度敏感，则直接补税更稳妥。`,
          actionHint: '组合测算海南自产替代 + 降本/温和议价'
        };
      }
    }

    // 横向对比 4 条商业路径
    const options = [
      {
        id: 'pay_duty',
        index: 1,
        title: '① 直接放弃免税按进口料件补缴关税',
        shortTitle: '放弃免税直接补税',
        feasible: true,
        recommended: bestOptionId === 'pay_duty',
        riskLevel: 'low',
        riskLabel: '零改价风险·确定性强',
        metricLabel: '硬关税成本（不可抵扣）',
        amount: dutySaved,
        amountStr: `${dutySavedStr} ${unitLabel}`,
        pct: dutySavedPctOfSales,
        pctStr: `占内销 ${dutySavedPctOfSalesStr}`,
        costBenefitNote: dutySaved > 0n
          ? `放弃免税需承担 ${dutySavedStr} ${unitLabel} 不可抵扣关税硬成本（进口增值税仍可抵扣），但无需调价、不丢客户、无审价争议。`
          : '当前进口料件关税为 0%，直接按常规路径通关无额外关税损失。',
        complianceTip: '依据财关税〔2025〕12号第二条，按进口料件原值补缴进口三税，不触发 30% 审价核查。'
      },
      {
        id: 'raise_price',
        index: 2,
        title: '② 提高制成品内销价格凑满 30%',
        shortTitle: '提价达标',
        feasible: !effectiveRatioQualified && priceGap > 0n,
        recommended: bestOptionId === 'raise_price',
        riskLevel: priceGap > dutySaved || priceGapPct > tenPct ? 'high' : (priceGapPct > threePct ? 'medium' : 'low'),
        riskLabel: priceGap > dutySaved || priceGapPct > tenPct ? '高丢单+审价红线风险' : '须真实成交·注意审价',
        metricLabel: '需提价缺口（涨幅）',
        amount: priceGap,
        amountStr: effectiveRatioQualified ? `0.00 ${unitLabel}（已达标）` : `+${formatMoneyDisplay(priceGap, dpExact)} ${unitLabel}`,
        pct: priceGapPct,
        pctStr: effectiveRatioQualified ? '0.00%' : `+${priceGapPctStr}`,
        costBenefitNote: effectiveRatioQualified
          ? '当前增值率已达 30%，无需额外提价。'
          : (priceGap > dutySaved
            ? `需提价 ${formatMoneyDisplay(priceGap, 2)} ${unitLabel} 超过可免关税 ${dutySavedStr} ${unitLabel}（${priceGapToDutyRatioStr}），强行提价可能得不偿失！`
            : `提价 ${formatMoneyDisplay(priceGap, dpExact)} ${unitLabel}（+${priceGapPctStr}）可换取 ${dutySavedStr} ${unitLabel} 免税纯利（提价/省税比 ${priceGapToDutyRatioStr}）。`),
        complianceTip: '审价合规红线（海关总署令第273号）：内销价必须真实反映公允成交价值，严禁关联方高报或虚构提价套取免税。'
      },
      {
        id: 'cut_cost',
        index: 3,
        title: '③ 压低进口/境内料件采购成本达标',
        shortTitle: '压低料件成本',
        feasible: !effectiveRatioQualified && matReductionNeeded > 0n,
        recommended: bestOptionId === 'cut_cost',
        riskLevel: matReductionPct > tenPct ? 'high' : 'medium',
        riskLabel: matReductionPct > tenPct ? '供应链降本难度高' : '需供应链议价周期',
        metricLabel: '需降本金额（降幅）',
        amount: matReductionNeeded,
        amountStr: effectiveRatioQualified ? `0.00 ${unitLabel}（已达标）` : `-${formatMoneyDisplay(matReductionNeeded, dpExact)} ${unitLabel}`,
        pct: matReductionPct,
        pctStr: effectiveRatioQualified ? '0.00%' : `-${matReductionPctStr}`,
        costBenefitNote: effectiveRatioQualified
          ? '当前增值率已达 30%，无需强压采购成本。'
          : `通过大宗集采、优化单耗或汇率锁汇将料件降本 ${formatMoneyDisplay(matReductionNeeded, dpExact)} ${unitLabel}（-${matReductionPctStr}），叠加免税 ${dutySavedStr} ${unitLabel} 实现双重降本。`,
        complianceTip: '须以真实采购发票、运保单及海关备案单耗为准（158号公告第四条），境内采购务必按不含国内增值税的到厂价入账。'
      },
      {
        id: 'hainan_self',
        index: 4,
        title: '④ 合规替换经认定的海南自产料件（琼府办34号）',
        shortTitle: '替换海南自产料件',
        feasible: canSolveByHainanOnly || (!effectiveRatioQualified && effectiveDomestic > 0n),
        recommended: bestOptionId === 'hainan_self',
        riskLevel: canSolveByHainanOnly ? 'low' : 'medium',
        riskLabel: canSolveByHainanOnly ? '零改价风险·可单独解决' : (effectiveDomestic > 0n ? '可部分减负·需组合' : '当前无普通境内料件池'),
        metricLabel: '需替换自产额（可替换池）',
        amount: hainanReplaceNeeded,
        amountStr: effectiveRatioQualified
          ? `已达标（已扣除 ${formatMoneyDisplay(effectiveDomestic >= 0n ? 0n : 0n, 2)}）`
          : `${formatMoneyDisplay(hainanReplaceNeeded, dpExact)} ${unitLabel}`,
        pct: hainanNeedShareOfPool,
        pctStr: effectiveRatioQualified
          ? '已达标'
          : (canSolveByHainanOnly ? `占境内池 ${formatScaled(hainanNeedShareOfPool * 100n, 1)}%` : (effectiveDomestic > 0n ? `境内池仅 ${formatMoneyDisplay(effectiveDomestic, 2)} ${unitLabel}` : '无境内替换空间')),
        costBenefitNote: effectiveRatioQualified
          ? '已达 30%，可将名录内海南自产料件作为未来汇率/料价波动的安全垫。'
          : (canSolveByHainanOnly
            ? `可单独解决！替换 ${formatMoneyDisplay(hainanReplaceNeeded, dpExact)} ${unitLabel}（≤现有普通境内料件 ${formatMoneyDisplay(effectiveDomestic, 2)} ${unitLabel}），不涨价不丢单立省 ${dutySavedStr} ${unitLabel}。`
            : (effectiveDomestic > 0n
              ? `现有普通境内料件 ${formatMoneyDisplay(effectiveDomestic, 2)} ${unitLabel} 全部替换后不能单独达标，但可将提价缺口压降至 ${formatMoneyDisplay(remainingPriceGapAfterMaxHainan, 2)} ${unitLabel}。`
              : '本批未配置普通境内采购料件，暂无直接替换池；可评估改用海南本地辅料或上下游“累计码”。')),
        complianceTip: '依据琼府办〔2025〕34号，供应商须纳入《经认定的海南自产货物企业（货物）名录》（公示3个工作日）并绑定“海南自产货物认定码”。'
      }
    ];

    // 修正已达标时第 4 项的展示文案，避免冗余占位
    if (effectiveRatioQualified) {
      options[3].amountStr = `0.00 ${unitLabel}（已达标）`;
    }

    return {
      available: true,
      dutySaved,
      dutySavedStr,
      dutySavedExactStr,
      dutySavedPctOfSales,
      dutySavedPctOfSalesStr,
      dutySavedPctOfImport,
      dutySavedPctOfImportStr,
      vatDeductibleNote,
      priceGap,
      priceGapPct,
      priceGapPctStr,
      matReductionNeeded,
      matReductionPct,
      matReductionPctStr,
      priceGapToDutyRatio,
      priceGapToDutyRatioStr,
      matReductionToDutyRatio,
      matReductionToDutyRatioStr,
      hainanReplacePool: effectiveDomestic,
      hainanReplaceNeeded,
      canSolveByHainanOnly,
      remainingPriceGapAfterMaxHainan,
      isWorthChasingExemption,
      bestOptionId,
      options,
      recommendation
    };
  }

  /**
   * 生成内销价变动 -15% ~ +25%（步长 5%，并精确插入 30% 达标临界点）的有序敏感度曲线数据
   * 供前端绘制原生 SVG 盈亏与增值率临界曲线图；达标判定严格沿用 BigInt 10*S >= 13*D
   */
  function buildSensitivityCurve({ isDataIncomplete, activeDenom, salesPrice, unitMode }) {
    if (isDataIncomplete || activeDenom <= 0n || salesPrice <= 0n) {
      return [];
    }

    const dpMoney = unitMode === 'wan' ? 2 : 2;
    const gridDeltas = [-15, -10, -5, 0, 5, 10, 15, 20, 25];
    const thresholdSales = divCeilNonNeg(activeDenom * 13n, 10n);
    const exactThreshold = (activeDenom * 13n) % 10n === 0n;

    const makePoint = (deltaPct, simSales, isCurrent, isThreshold) => {
      const ratioScaled = divScaled(simSales - activeDenom, activeDenom);
      const ratioPctNum = Number(formatScaled(ratioScaled * 100n, 4));
      const qualified = 10n * simSales >= 13n * activeDenom;
      const sign = deltaPct > 0 ? '+' : '';
      let deltaLabel = `${sign}${deltaPct}%`;
      if (isCurrent && isThreshold) deltaLabel = '0% (当前·临界)';
      else if (isCurrent) deltaLabel = '0% (当前)';
      else if (isThreshold) deltaLabel = `${sign}${deltaPct}% (30%临界)`;

      return {
        deltaPct,
        deltaLabel,
        salesPrice: Number(formatScaled(simSales, 4)),
        salesPriceScaled: simSales,
        salesPriceStr: formatMoneyDisplay(simSales, dpMoney),
        ratioPct: ratioPctNum,
        ratioPctStr: formatScaled(ratioScaled * 100n, 2) + '%',
        qualified,
        isCurrent,
        isThreshold
      };
    };

    const points = [];
    let matchedGridThreshold = false;

    for (const d of gridDeltas) {
      const factor = BigInt(100 + d);
      const simSales = divRoundHalfUp(salesPrice * factor, 100n);
      const isExactThresholdHere = exactThreshold && (10n * simSales === 13n * activeDenom);
      if (isExactThresholdHere) matchedGridThreshold = true;
      points.push(makePoint(d, simSales, d === 0, isExactThresholdHere));
    }

    // 精确插入 30% 达标临界点（当落在 [-15%, +25%] 区间内且未与网格点精确重合时）
    if (!matchedGridThreshold) {
      const threshDeltaScaled = divScaled(thresholdSales - salesPrice, salesPrice) * 100n;
      const threshDeltaExact = Number(formatScaled(threshDeltaScaled, 4));
      if (threshDeltaExact >= -15 && threshDeltaExact <= 25) {
        let threshDeltaPct = Number(formatScaled(threshDeltaScaled, 2));
        // 若四舍五入到 2 位小数恰好与某个网格点撞号（如 29.999% -> +0.0008%），保留 4 位以防覆盖当前点
        if (gridDeltas.some((g) => Math.abs(g - threshDeltaPct) < 0.0001)) {
          threshDeltaPct = threshDeltaExact;
        }
        points.push(makePoint(threshDeltaPct, thresholdSales, false, true));
      }
    }

    // 按内销价与 deltaPct 严格升序排列（若极端微差 deltaPct 相同则按 salesPriceScaled 排）
    points.sort((a, b) => {
      if (a.deltaPct !== b.deltaPct) return a.deltaPct - b.deltaPct;
      if (a.salesPriceScaled < b.salesPriceScaled) return -1;
      if (a.salesPriceScaled > b.salesPriceScaled) return 1;
      return 0;
    });

    return points;
  }

  /**
   * 离线检索《海南自由贸易港鼓励类产业目录（2024年本）》14 大类关键词与代表条目
   * @param {string} query - 关键词（行业/产品/大类名）
   * @param {object} kb - 离线知识库对象
   * @returns {Array<object>} 匹配的大类列表（空查询返回全量 14 大类）
   */
  function searchEncouragedCatalog(query, kb) {
    const list = (kb && kb.encouragedCatalogKeywords) || [];
    const q = String(query || '').trim().toLowerCase();
    if (!q) return list;
    return list.filter((cat) => {
      const hay = [
        cat.category,
        cat.t001Fit,
        cat.t001Note,
        cat.docRef,
        ...(cat.sampleEntries || []),
        ...(cat.keywords || [])
      ].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }

  /**
   * 生成场景化通关行动清单
   */
  function buildActionChecklist({ finalStatus, isAeo, useHainanSelf, useChain, hitFourMeasures, failedChecks }) {
    const steps = [];

    if (finalStatus === 'INCOMPLETE') {
      steps.push({
        step: 'STEP 1',
        phase: '补齐核算基础单证',
        status: 'blocked',
        owner: '企业财务 / 关务',
        action: '补齐境外采购商业发票/运保单、境内不含税增值税专票、内销意向合同价格及单耗说明后重新测算。',
        policyId: 'P-158-4'
      });
      return steps;
    }

    if (hitFourMeasures) {
      steps.push({
        step: '红线阻断',
        phase: '四类措施专用账册隔离与补税',
        status: 'blocked',
        owner: '企业关务 / 海口海关',
        action: '涉及关税配额/贸易救济等四类措施商品须设专用账册管理，不可混入普通账册；成品内销按全部保税进口料件征税并执行配额或救济措施（或改走一线复运出口）。',
        policyId: 'P-83-FOUR'
      });
      return steps;
    }

    if (finalStatus === 'COMPLIANCE_FAIL' || finalStatus === 'BOTH_FAIL') {
      failedChecks.forEach((fc, idx) => {
        steps.push({
          step: `整改 ${idx + 1}`,
          phase: fc.title,
          status: 'blocked',
          owner: '企业管理层 / 关务',
          action: fc.detail,
          policyId: fc.policyId
        });
      });
    }

    if (finalStatus === 'RATIO_FAIL' || finalStatus === 'BOTH_FAIL') {
      steps.push({
        step: '优化方案',
        phase: '合规提升加工增值率至 ≥ 30%',
        status: 'pending',
        owner: '采购 / 生产 / 财务',
        action: '优先评估：① 替换部分普通境内料件为经认定的海南自产货物（琼府办34号）；② 与岛内上下游备案企业开展联合保税加工申请“累计码”；③ 优化深加工工艺提升产品真实附加值（严禁违背273号令人为虚高报价）。',
        policyId: 'P-HN-34'
      });
    }

    steps.push({
      step: '节点 1',
      phase: '鼓励类备案与专用账册建立',
      status: finalStatus === 'PASS' ? 'ready' : 'pending',
      owner: '海南省商务厅 → 海口海关（单一窗口）',
      action: '通过中国（海南）国际贸易“单一窗口”完成鼓励类企业与产品备案，通过专库监控与 ERP 联网评估，建立加工增值专用账册并完成单耗备案。',
      policyId: 'P-HK-6'
    });

    if (useHainanSelf) {
      steps.push({
        step: '节点 1B',
        phase: '核验“海南自产货物认定码”',
        status: 'ready',
        owner: '上游海南供应商 / 省商务厅',
        action: '确认所采购本地料件已纳入《经认定的海南自产货物企业（货物）名录》（公示3个工作日），取得并绑定“海南自产货物认定码”用于扣除核验。',
        policyId: 'P-HN-34'
      });
    }

    if (useChain) {
      steps.push({
        step: '节点 1C',
        phase: '上游申请“累计码”随账册结转',
        status: 'ready',
        owner: '上游备案厂 → 下游备案厂',
        action: '上游保税加工企业通过“单一窗口”申请“内销免征进口关税累计编号（累计码）”，随专用账册结转流转至本厂合并累计核算。',
        policyId: 'P-HK-6'
      });
    }

    steps.push({
      step: '节点 2',
      phase: '出岛前申报增值，获取“确认码”',
      status: finalStatus === 'PASS' ? 'ready' : 'pending',
      owner: '企业关务（单一窗口）',
      action: '制成品出岛前在“单一窗口”提交加工增值申报，系统核验 ≥ 30% 后自动生成“内销免征进口关税确认编号（确认码）”。',
      policyId: 'P-158-5-7'
    });

    steps.push({
      step: '节点 3',
      phase: isAeo ? '二线口岸“分批出岛、集中申报”通关' : '经 10 个“二线口岸”海关监管通道报关纳税',
      status: finalStatus === 'PASS' ? 'ready' : 'pending',
      owner: '企业报关员 / 承运商',
      action: isAeo
        ? '贵司为 AEO/白名单企业，可先经 10 个“二线口岸”分批办理货物实际出岛，于次月 25 日前凭确认码集中办理报关及进口环节增消税缴纳。'
        : '凭确认码、报关单、合同、发票、装箱单，经海口港/洋浦港/新海港/美兰机场等 10 个“二线口岸”海关监管通道放行，免征进口关税并照章缴纳进口环节增值税、消费税。',
      policyId: isAeo ? 'P-HK-4' : 'P-159-L2'
    });

    return steps;
  }

  /**
   * 批量测算多票 CSV/对象数组
   */
  function evaluateBatchRows(rows, kb) {
    return (rows || []).map((row, idx) => {
      const parseBool = (v, def = true) => {
        if (typeof v === 'boolean') return v;
        const s = String(v || '').trim().toLowerCase();
        if (['否', 'no', 'false', '0', 'n'].includes(s)) return false;
        if (['是', 'yes', 'true', '1', 'y'].includes(s)) return true;
        return def;
      };
      const rawDomTotal = toScaled(row.domesticMat || '0');
      const domTotal = rawDomTotal < 0n ? 0n : rawDomTotal;
      const rawHnSelf = toScaled(row.hainanSelf || '0');
      const hnSelf = rawHnSelf < 0n ? 0n : (rawHnSelf > domTotal ? domTotal : rawHnSelf);
      const domItems = [];
      if (domTotal > 0n) {
        if (hnSelf > 0n) {
          if (domTotal - hnSelf > 0n) {
            domItems.push({ name: '普通境内料件', amount: formatScaled(domTotal - hnSelf, 4), isTaxIncluded: false, vatRate: '13', isHainanSelfProduced: false });
          }
          domItems.push({ name: '海南自产料件', amount: formatScaled(hnSelf, 4), isTaxIncluded: false, vatRate: '9', isHainanSelfProduced: true });
        } else {
          domItems.push({ name: '境内料件', amount: formatScaled(domTotal, 4), isTaxIncluded: false, vatRate: '13', isHainanSelfProduced: false });
        }
      }

      const scenario = {
        unitMode: 'wan',
        fxRate: '1',
        importItems: [
          {
            name: row.product || `货品-${idx + 1}`,
            hsCode: String(row.hsCode || ''),
            amount: String(row.importMat || '0'),
            dutyRate: String(row.dutyRate || '0'),
            vatRate: String(row.vatRate || '13'),
            consRate: String(row.consRate || '0')
          }
        ],
        domesticItems: domItems,
        hainanSelfProducedAmount: String(row.hainanSelf || '0'),
        salesPrice: String(row.salesPrice || ''),
        finishedVatRate: String(row.vatRate || '13'),
        finishedConsRate: String(row.consRate || '0'),
        compliance: {
          isEncouraged: parseBool(row.encouraged, true),
          isIndependentLegal: true,
          isFiledAndErp: true,
          isSubstantialProcessing: parseBool(row.substantial, true),
          isFourMeasures: parseBool(row.fourMeasures, false),
          isInfoComplete: true
        }
      };

      const res = evaluateScenario(scenario, kb);
      // 识别高危临界票（27% <= ratio < 30%）
      const isNearThreshold = !res.isDataIncomplete && !res.ratio.effectiveQualified && res.ratio.effectiveDisplayRatio >= (27n * SCALE) / 100n;
      return {
        ticketNo: row.ticketNo || `BATCH-${idx + 1}`,
        product: row.product || `未命名商品 ${idx + 1}`,
        hsCode: String(row.hsCode || ''),
        rawRow: row,
        scenario,
        result: res,
        isNearThreshold
      };
    });
  }

  /**
   * 轻量 RFC-4180 CSV 解析器（支持引号转义、UTF-8 BOM、空行过滤）
   */
  function parseCsvText(text) {
    const clean = String(text || '').replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let cell = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      const next = clean[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          cell += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cell += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ',') {
          row.push(cell.trim());
          cell = '';
        } else if (ch === '\r' && next === '\n') {
          row.push(cell.trim());
          if (row.some((c) => c !== '')) rows.push(row);
          row = [];
          cell = '';
          i++;
        } else if (ch === '\n' || ch === '\r') {
          row.push(cell.trim());
          if (row.some((c) => c !== '')) rows.push(row);
          row = [];
          cell = '';
        } else {
          cell += ch;
        }
      }
    }
    row.push(cell.trim());
    if (row.some((c) => c !== '')) rows.push(row);
    if (rows.length < 2) return [];

    const headers = rows[0];
    return rows.slice(1).map((cols) => {
      const obj = {};
      headers.forEach((h, i) => {
        obj[h] = cols[i] !== undefined ? cols[i] : '';
      });
      return obj;
    });
  }

  /**
   * 本地离线文本规则解析器（无 AI Key 也能从自然语言/备忘录快速提取关键数字）
   */
  function parseTextLocally(text) {
    const src = String(text || '');
    const pick = (patterns) => {
      for (const re of patterns) {
        const m = src.match(re);
        if (m && m[1]) return m[1];
      }
      return null;
    };
    const importAmt = pick([
      /进口(?:料件|原料|货物|货值|成本)[^\d]{0,12}(\d+(?:\.\d+)?)/,
      /(?:保税|零关税)(?:料件|原料)[^\d]{0,12}(\d+(?:\.\d+)?)/
    ]);
    const domesticAmt = pick([
      /(?:境内|国内|内地)(?:采购|料件|辅料|包材)[^\d]{0,12}(\d+(?:\.\d+)?)/
    ]);
    const hainanSelf = pick([
      /海南自产[^\d]{0,12}(\d+(?:\.\d+)?)/
    ]);
    const salesPrice = pick([
      /(?:内销|出岛|销售|成交)(?:价|价格|货值|总额|额)?[^\d]{0,12}(\d+(?:\.\d+)?)/,
      /(?:打算|计划|拟)?(?:按|以|报价|定价|售价)\s*(\d+(?:\.\d+)?)\s*(?:万元|万|元)?[^，。；\n]{0,8}(?:卖|销|内销|出岛|发往内地)/,
      /(\d+(?:\.\d+)?)\s*(?:万元|万|元)\s*(?:卖|销|内销|出岛|发往内地)/,
      /卖(?:到内地|往内地|给内地)?[^\d]{0,8}(\d+(?:\.\d+)?)/
    ]);
    const dutyRate = pick([
      /(?:关税|进口关税)(?:税率|率)?[^\d]{0,8}(\d+(?:\.\d+)?)%/
    ]);
    const hsCode = pick([/(?:HS|税号|编码)[^\d]{0,4}(\d{8,10})(?!\d)/i, /\b(\d{8,10})\b/]);
    const isTinyProcess = /仅.*(?:贴标|换包装|分装|简单混合)|贴标换包装/.test(src);
    const isFour = /小麦|玉米|大米|食糖|棉花|羊毛|化肥|反倾销|关税配额|四类措施/.test(src);
    const unitMode = /(?:\d+(?:\.\d+)?)\s*万/.test(src) ? 'wan' : (/元/.test(src) && !/万/.test(src) ? 'yuan' : 'wan');

    return {
      importAmt,
      domesticAmt,
      hainanSelf,
      salesPrice,
      dutyRate,
      hsCode,
      isTinyProcess,
      isFour,
      unitMode
    };
  }

  const Engine = {
    SCALE_DIGITS,
    SCALE,
    toScaled,
    mulScaled,
    divScaled,
    formatScaled,
    formatMoneyDisplay,
    roundScaledTo,
    searchTariffCatalog,
    searchEncouragedCatalog,
    calcImportTaxesAdValorem,
    evaluateScenario,
    evaluateBatchRows,
    parseCsvText,
    parseTextLocally
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = Engine;
  } else {
    globalScope.HainanEngine = Engine;
  }
})(typeof window !== 'undefined' ? window : globalThis);
