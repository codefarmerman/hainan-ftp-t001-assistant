#!/usr/bin/env node
/**
 * 自动化单元测试与双引擎对账脚本（Node.js Engine vs 官方 verify_tax_calc.py）
 */
'use strict';

const assert = require('assert');
const Engine = require('../src/engine.js');
const KB_DATA = require('../src/data/kb_data.js');

const fs = require('fs');
const path = require('path');
const {
  toScaled,
  formatScaled,
  evaluateScenario,
  calcImportTaxesAdValorem,
  searchTariffCatalog,
  searchEncouragedCatalog,
  evaluateBatchRows,
  parseCsvText,
  parseTextLocally
} = Engine;

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    console.error(`  ✗ ${name}`);
    console.error(err);
    process.exit(1);
  }
}

console.log('=== 开始运行海南自贸港 T001 测算引擎全量自动化校验 ===\n');

// 1. 官方配套练习表 P1-P4 严格对账
const byId = Object.fromEntries(KB_DATA.presetScenarios.map((s) => [s.id, s]));

test('官方练习表 P1：牛肉干原案例 (35.6 / 0 / 50) -> 40.45% 达标，免征关税 4.272 万', () => {
  const res = evaluateScenario(byId.P1, KB_DATA);
  assert.strictEqual(res.ratio.qualified, true);
  assert.strictEqual(res.ratio.displayPctStr, '40.45%');
  assert.strictEqual(res.verdict.status, 'PASS');
  assert.strictEqual(formatScaled(res.taxes.dutySaved, 3), '4.272');
});

test('官方练习表 P2：牛肉干临界达标 (35.6 / 0 / 46.28) -> 精确 30.0000% 达标', () => {
  const res = evaluateScenario(byId.P2, KB_DATA);
  assert.strictEqual(res.ratio.qualified, true);
  assert.strictEqual(res.ratio.rawRatioPctStr, '30.0000%');
  assert.strictEqual(formatScaled(res.gaps.priceGap, 4), '0.0000');
  assert.strictEqual(res.verdict.status, 'PASS');
});

test('官方练习表 P3：牛肉干差 0.01 万 (35.6 / 0 / 46.27) -> 29.9719% 不达标，提价缺口恰好 0.0100 万', () => {
  const res = evaluateScenario(byId.P3, KB_DATA);
  assert.strictEqual(res.ratio.qualified, false);
  assert.strictEqual(res.ratio.displayPctStr, '29.97%');
  assert.strictEqual(formatScaled(res.gaps.priceGap, 4), '0.0100');
  assert.strictEqual(res.verdict.status, 'RATIO_FAIL');
});

test('严禁先舍入极限临界测试：29.999% 即使显示 30.00% 也必须严格判不达标', () => {
  const res = evaluateScenario({
    unitMode: 'yuan',
    importItems: [{ name: '测试料件', amount: '100000', dutyRate: '10', vatRate: '13', consRate: '0' }],
    domesticItems: [],
    salesPrice: '129999', // 29.999%，保留2位会显示30.00%，但绝不能误判达标！
    compliance: { isEncouraged: true, isFiledAndErp: true, isSubstantialProcessing: true, isFourMeasures: false, isInfoComplete: true }
  }, KB_DATA);
  assert.strictEqual(res.ratio.qualified, false);
  assert.strictEqual(res.ratio.displayPctStr, '30.00%');
  assert.strictEqual(res.ratio.rawRatioPctStr, '29.9990%');
  assert.strictEqual(formatScaled(res.gaps.priceGap, 2), '1.00');
});

test('官方练习表 P4：加入境内采购 5 万 (35.6 / 5 / 50) -> 23.15% 不达标', () => {
  const res = evaluateScenario(byId.P4, KB_DATA);
  assert.strictEqual(res.ratio.qualified, false);
  assert.strictEqual(res.ratio.displayPctStr, '23.15%');
  assert.strictEqual(formatScaled(res.totals.effectiveDenom, 2), '40.60');
  assert.strictEqual(formatScaled(res.gaps.priceGap, 2), '2.78'); // 40.6 * 1.3 - 50 = 52.78 - 50 = 2.78
});

test('158 号公告第四条：境内含 13% 增值税采购 113 万元自动换算不含税到厂价 100 万元', () => {
  const res = evaluateScenario({
    unitMode: 'wan',
    importItems: [{ name: '进口料件', amount: '100', dutyRate: '10', vatRate: '13', consRate: '0' }],
    domesticItems: [{ name: '境内含税料件', amount: '113', isTaxIncluded: true, vatRate: '13', isHainanSelfProduced: false }],
    salesPrice: '260', // (260 - 200) / 200 = 30.00%
    compliance: { isEncouraged: true, isFiledAndErp: true, isSubstantialProcessing: true, isFourMeasures: false, isInfoComplete: true }
  }, KB_DATA);
  assert.strictEqual(formatScaled(res.totals.totalDomesticExclTax, 2), '100.00');
  assert.strictEqual(res.ratio.qualified, true);
  assert.strictEqual(res.ratio.rawRatioPctStr, '30.0000%');
});

test('琼府办〔2025〕34 号：D1 海南自产货物 8 万扣除后增值率从 28.89% 跃升至 41.46%', () => {
  const res = evaluateScenario(byId.D1, KB_DATA);
  assert.strictEqual(res.ratio.withoutHainanPctStr, '28.89%');
  assert.strictEqual(res.ratio.displayPctStr, '41.46%');
  assert.strictEqual(res.verdict.status, 'PASS');
});

test('琼府办〔2025〕34 号：D2 可仅通过替换海南自产料件合法达标', () => {
  const res = evaluateScenario(byId.D2, KB_DATA);
  assert.strictEqual(res.ratio.qualified, false);
  assert.strictEqual(res.gaps.canSolveByHainanOnly, true);
  // 126.8 / 1.3 = 97.53846... -> 需替换约 2.4616 万（<= 境内 20 万）
  const replaceVal = Number(formatScaled(res.gaps.hainanReplaceNeeded, 4));
  assert(replaceVal > 2.46 && replaceVal < 2.47);
});

test('海口海关 6 号公告：D3 上下游联合保税加工“累计码”合并达标 35.00%', () => {
  const res = evaluateScenario(byId.D3, KB_DATA);
  assert.strictEqual(res.chainResult.upQualified, false);
  assert.strictEqual(res.chainResult.downSoloQualified, false);
  assert.strictEqual(res.chainResult.mergedQualified, true);
  assert.strictEqual(res.ratio.effectiveDisplayPctStr, '35.00%');
});

test('双层解耦：D4 比例 42% 但仅贴标换包装 -> COMPLIANCE_FAIL 拦截', () => {
  const res = evaluateScenario(byId.D4, KB_DATA);
  assert.strictEqual(res.ratio.qualified, true);
  assert.strictEqual(res.compliance.allPassed, false);
  assert.strictEqual(res.verdict.status, 'COMPLIANCE_FAIL');
});

test('四类措施自动识别与拦截：D5 小麦 10019900 比例 36% 但触发关税配额拦截', () => {
  const res = evaluateScenario(byId.D5, KB_DATA);
  assert.strictEqual(res.ratio.qualified, true);
  assert.strictEqual(res.compliance.allPassed, false);
  assert.strictEqual(res.verdict.status, 'COMPLIANCE_FAIL');
  assert(res.importItems[0].hsInfo.quotaWarning.includes('小麦'));
});

test('资料完整性拦截：D6 椰浆粉缺少内销价 -> INCOMPLETE 拒绝盲算', () => {
  const res = evaluateScenario(byId.D6, KB_DATA);
  assert.strictEqual(res.isDataIncomplete, true);
  assert.strictEqual(res.verdict.status, 'INCOMPLETE');
});

test('进口三税公式与 verify_tax_calc.py 逐分对账：葡萄酒 (10万, 14%, 10%, 13%)', () => {
  // verify_tax_calc.py: duty=14000.00, cons=12666.67, vat=16466.67, total=43133.34
  const wine = calcImportTaxesAdValorem({
    customsVal: toScaled('100000.00'),
    dutyRate: toScaled('0.14'),
    vatRate: toScaled('0.13'),
    consRate: toScaled('0.10'),
    exemptDuty: false,
    roundDp: 2
  });
  assert.strictEqual(formatScaled(wine.duty, 2), '14000.00');
  assert.strictEqual(formatScaled(wine.consTax, 2), '12666.67');
  assert.strictEqual(formatScaled(wine.vatTax, 2), '16466.67');
  assert.strictEqual(formatScaled(wine.total, 2), '43133.34');
});

test('进口三税公式与 verify_tax_calc.py 逐分对账：高档化妆品 (10万, 6.5%, 15%, 13%)', () => {
  // duty=6500.00, cons_base=106500/0.85=125294.117647, cons=18794.12, vat_base=125294.12, vat=16288.24, total=41582.36
  const cos = calcImportTaxesAdValorem({
    customsVal: toScaled('100000.00'),
    dutyRate: toScaled('0.065'),
    vatRate: toScaled('0.13'),
    consRate: toScaled('0.15'),
    exemptDuty: false,
    roundDp: 2
  });
  assert.strictEqual(formatScaled(cos.duty, 2), '6500.00');
  assert.strictEqual(formatScaled(cos.consTax, 2), '18794.12');
  assert.strictEqual(formatScaled(cos.vatTax, 2), '16288.24');
  assert.strictEqual(formatScaled(cos.total, 2), '41582.36');
});

test('2323 项 13 号文离线秒查校验：02023000 命中清单，09011100 不在清单', () => {
  const beef = searchTariffCatalog('0202300000', KB_DATA);
  assert(beef.exactMatch && beef.exactMatch.seq === '10');
  const coffee = searchTariffCatalog('0901110000', KB_DATA);
  assert.strictEqual(coffee.exactMatch, null);
  assert.strictEqual(coffee.sampleMatches.length, 1);
});

test('8 票批量测算与 CSV 解析校验', () => {
  const results = evaluateBatchRows(KB_DATA.batchSampleRows, KB_DATA);
  assert.strictEqual(results.length, 8);
  assert.strictEqual(results[0].result.verdict.status, 'PASS');
  assert.strictEqual(results[2].result.verdict.status, 'RATIO_FAIL');
  assert.strictEqual(results[2].isNearThreshold, true);
  assert.strictEqual(results[6].result.verdict.status, 'COMPLIANCE_FAIL');
  assert.strictEqual(results[7].result.verdict.status, 'COMPLIANCE_FAIL');

  const parsed = parseCsvText('a,b\n"1,2",hello\n3,world');
  assert.strictEqual(parsed.length, 2);
  assert.strictEqual(parsed[0].a, '1,2');
});

// === 新增断言（17-28）：商业划算度、敏感度曲线、边界校验、外币/元模式、四类措施、鼓励类速查与体检回归 ===

test('商业划算度 economics（D2）：有境内替换池时首选海南自产替代，4 路径横向完整对比', () => {
  const res = evaluateScenario(byId.D2, KB_DATA);
  const eco = res.economics;
  assert.strictEqual(eco.available, true);
  assert.strictEqual(formatScaled(eco.dutySaved, 2), '8.00');
  assert.strictEqual(eco.bestOptionId, 'hainan_self');
  assert.strictEqual(eco.isWorthChasingExemption, true);
  assert.strictEqual(eco.canSolveByHainanOnly, true);
  assert.strictEqual(eco.options.length, 4);
  assert.deepStrictEqual(eco.options.map((o) => o.id), ['pay_duty', 'raise_price', 'cut_cost', 'hainan_self']);
  assert.strictEqual(eco.options[3].recommended, true);
  assert.strictEqual(eco.recommendation.tone, 'pass');
  assert(eco.recommendation.headline.includes('海南自产'));
});

test('商业划算度 economics（P3 临界微差）：微调 0.01 万撬动 4.272 万关税，判定极高性价比', () => {
  const res = evaluateScenario(byId.P3, KB_DATA);
  const eco = res.economics;
  assert.strictEqual(eco.available, true);
  assert.strictEqual(eco.bestOptionId, 'raise_price');
  assert.strictEqual(eco.isWorthChasingExemption, true);
  assert.strictEqual(eco.priceGapPctStr, '0.02%');
  assert(eco.recommendation.headline.includes('微调'));
  assert(eco.options[1].complianceTip.includes('273'));
});

test('商业划算度 economics（得不偿失反例）：无自产替换池且提价额 20 万远超可免关税 3 万 -> 警示权衡直接补税', () => {
  const res = evaluateScenario({
    unitMode: 'wan',
    importItems: [{ name: '低关税精密零件（虚构数据）', amount: '100', dutyRate: '3', vatRate: '13', consRate: '0' }],
    domesticItems: [],
    salesPrice: '110', // 10% 增值率，需提价 20 万，但免征关税仅 3 万！
    compliance: { isEncouraged: true, isFiledAndErp: true, isSubstantialProcessing: true, isFourMeasures: false, isInfoComplete: true }
  }, KB_DATA);
  const eco = res.economics;
  assert.strictEqual(eco.available, true);
  assert.strictEqual(formatScaled(eco.dutySaved, 2), '3.00');
  assert.strictEqual(formatScaled(eco.priceGap, 2), '20.00');
  assert.strictEqual(eco.bestOptionId, 'pay_duty');
  assert.strictEqual(eco.isWorthChasingExemption, false);
  assert.strictEqual(eco.options[0].recommended, true);
  assert.strictEqual(eco.recommendation.tone, 'warn');
  assert(eco.recommendation.headline.includes('得不偿失'));
});

test('商业划算度 economics（P2 薄安全垫 / D4 微小加工 / D5 四类措施 / D6 资料不足）全分支校验', () => {
  const p2 = evaluateScenario(byId.P2, KB_DATA);
  assert.strictEqual(p2.economics.bestOptionId, 'already_qualified');
  assert(p2.economics.recommendation.headline.includes('安全垫'));

  const d4 = evaluateScenario(byId.D4, KB_DATA);
  assert.strictEqual(d4.economics.bestOptionId, 'fix_compliance');
  assert.strictEqual(d4.economics.recommendation.tone, 'danger');
  assert(d4.economics.recommendation.headline.includes('微小加工'));

  const d5 = evaluateScenario(byId.D5, KB_DATA);
  assert.strictEqual(d5.economics.bestOptionId, 'fix_compliance');
  assert(d5.economics.recommendation.headline.includes('四类措施'));

  const d6 = evaluateScenario(byId.D6, KB_DATA);
  assert.strictEqual(d6.economics.available, false);
  assert.strictEqual(d6.economics.bestOptionId, 'complete_data');
});

test('敏感度曲线 sensitivityCurve（P3/P2/D6）：有序区间 -15%~+25% 并精确插入 30% 临界点', () => {
  const p3 = evaluateScenario(byId.P3, KB_DATA);
  const curve = p3.sensitivityCurve;
  assert.strictEqual(curve.length, 10); // 9 grid points + 1 exact threshold point
  assert.strictEqual(curve[0].deltaPct, -15);
  assert.strictEqual(curve[curve.length - 1].deltaPct, 25);
  for (let i = 1; i < curve.length; i++) {
    assert(curve[i].deltaPct >= curve[i - 1].deltaPct, '曲线必须按 deltaPct 升序排列');
    assert(curve[i].salesPrice >= curve[i - 1].salesPrice, '曲线必须按内销价升序排列');
  }
  const curPt = curve.find((p) => p.isCurrent);
  const thrPt = curve.find((p) => p.isThreshold);
  assert(curPt && curPt.deltaPct === 0 && curPt.qualified === false);
  assert(thrPt && thrPt.salesPrice === 46.28 && thrPt.ratioPct === 30 && thrPt.qualified === true);

  // P2 恰好 0% 即临界点，不重复生成双点
  const p2 = evaluateScenario(byId.P2, KB_DATA);
  assert.strictEqual(p2.sensitivityCurve.length, 9);
  const p2Cur = p2.sensitivityCurve.find((p) => p.isCurrent);
  assert(p2Cur && p2Cur.isThreshold === true && p2Cur.qualified === true);

  // D6 资料不足返回空数组
  const d6 = evaluateScenario(byId.D6, KB_DATA);
  assert.deepStrictEqual(d6.sensitivityCurve, []);
});

test('敏感度曲线极限防碰撞：29.999% 当前不达标点与 30.000% 临界达标点严格分离', () => {
  const res = evaluateScenario({
    unitMode: 'yuan',
    importItems: [{ name: '极限测试料件', amount: '100000', dutyRate: '10', vatRate: '13', consRate: '0' }],
    domesticItems: [],
    salesPrice: '129999',
    compliance: { isEncouraged: true, isFiledAndErp: true, isSubstantialProcessing: true, isFourMeasures: false, isInfoComplete: true }
  }, KB_DATA);
  const curPt = res.sensitivityCurve.find((p) => p.isCurrent);
  const thrPt = res.sensitivityCurve.find((p) => p.isThreshold);
  assert(curPt && thrPt);
  assert.strictEqual(curPt.qualified, false);
  assert.strictEqual(thrPt.qualified, true);
  assert(thrPt.deltaPct > curPt.deltaPct);
  assert.strictEqual(thrPt.salesPrice, 130000);
});

test('外币汇率折算精确测试：10 万美元 × 汇率 7.25 = 72.50 万人民币，临界内销价 94.25 万', () => {
  const res = evaluateScenario({
    unitMode: 'wan',
    fxRate: '7.25',
    importItems: [{ name: '进口美元原料（虚构数据）', amount: '10', dutyRate: '8', vatRate: '13', consRate: '0' }],
    domesticItems: [],
    salesPrice: '94.25', // 72.5 * 1.3 = 94.25 精确达标
    compliance: { isEncouraged: true, isFiledAndErp: true, isSubstantialProcessing: true, isFourMeasures: false, isInfoComplete: true }
  }, KB_DATA);
  assert.strictEqual(formatScaled(res.totals.totalImport, 2), '72.50');
  assert.strictEqual(res.ratio.qualified, true);
  assert.strictEqual(res.ratio.rawRatioPctStr, '30.0000%');
  assert.strictEqual(formatScaled(res.taxes.dutySaved, 2), '5.80'); // 72.5 * 8% = 5.80
});

test('元/万元双模式一致性校验：356000 元 / 500000 元与 P1 万元模式增值率及关税完全一致', () => {
  const resYuan = evaluateScenario({
    unitMode: 'yuan',
    importItems: [{ name: '冻去骨牛肉', hsCode: '02023000', amount: '356000', dutyRate: '12', vatRate: '9', consRate: '0' }],
    domesticItems: [],
    salesPrice: '500000',
    finishedVatRate: '9',
    compliance: { isEncouraged: true, isFiledAndErp: true, isSubstantialProcessing: true, isFourMeasures: false, isInfoComplete: true }
  }, KB_DATA);
  assert.strictEqual(resYuan.unitLabel, '元');
  assert.strictEqual(resYuan.ratio.displayPctStr, '40.45%');
  assert.strictEqual(formatScaled(resYuan.taxes.dutySaved, 2), '42720.00');
  assert.strictEqual(resYuan.verdict.status, 'PASS');
});

test('多料件混算与取消海南自产勾选：多进口税率 + 含税/不含税境内料件 + 取消勾选后不残留旧扣除额', () => {
  const d1Unchecked = JSON.parse(JSON.stringify(byId.D1));
  // 模拟用户在前端取消勾选 D1 的海南自产复选框，同时对象上仍留有旧的 hainanSelfProducedAmount: "8.00"
  d1Unchecked.domesticItems[1].isHainanSelfProduced = false;
  const res = evaluateScenario(d1Unchecked, KB_DATA);
  assert.strictEqual(formatScaled(res.totals.hainanSelfDeduct, 2), '0.00');
  assert.strictEqual(res.ratio.displayPctStr, '28.89%');
  assert.strictEqual(res.ratio.qualified, false);

  // 多进口料件不同税率 + 含 13% 增值税境内料件混算
  const mixed = evaluateScenario({
    unitMode: 'wan',
    importItems: [
      { name: '进口料件A', amount: '40', dutyRate: '10', vatRate: '13', consRate: '0' },
      { name: '进口料件B', amount: '20', dutyRate: '5', vatRate: '9', consRate: '0' }
    ],
    domesticItems: [
      { name: '含税辅料', amount: '22.6', isTaxIncluded: true, vatRate: '13', isHainanSelfProduced: false },
      { name: '海南自产果浆', amount: '10', isTaxIncluded: false, vatRate: '9', isHainanSelfProduced: true }
    ],
    salesPrice: '104', // effectiveDenom = 60 + 20 = 80, (104-80)/80 = 30.00%
    compliance: { isEncouraged: true, isFiledAndErp: true, isSubstantialProcessing: true, isFourMeasures: false, isInfoComplete: true }
  }, KB_DATA);
  assert.strictEqual(formatScaled(mixed.totals.effectiveDenom, 2), '80.00');
  assert.strictEqual(formatScaled(mixed.taxes.dutySaved, 2), '5.00'); // 40*10% + 20*5% = 5.00
  assert.strictEqual(mixed.ratio.qualified, true);
});

test('四类措施 HS 前缀自动识别全覆盖：食糖(1701)/棉花(5201)/化肥(3102) 即使未手动勾选开关也自动拦截', () => {
  for (const [hs, kw] of [['17019910', '食糖'], ['52010000', '棉花'], ['31021000', '化肥']]) {
    const res = evaluateScenario({
      unitMode: 'wan',
      importItems: [{ name: `测试${kw}`, hsCode: hs, amount: '50', dutyRate: '15', vatRate: '9', consRate: '0' }],
      domesticItems: [],
      salesPrice: '80',
      compliance: { isEncouraged: true, isFiledAndErp: true, isSubstantialProcessing: true, isFourMeasures: false, isInfoComplete: true }
    }, KB_DATA);
    assert.strictEqual(res.ratio.qualified, true);
    assert.strictEqual(res.verdict.status, 'COMPLIANCE_FAIL');
    assert(res.importItems[0].hsInfo.quotaWarning.includes(kw));
  }
});

test('D3 累计码统一口径一致性与输入异常边界钳制（负金额/消费税100%/零汇率产生明确 validationWarnings）', () => {
  const d3 = evaluateScenario(byId.D3, KB_DATA);
  assert.strictEqual(d3.totals.isChainActive, true);
  assert.strictEqual(formatScaled(d3.totals.activeDenom, 2), '125.00');
  assert.strictEqual(formatScaled(d3.gaps.minSalesNeeded, 2), '162.50');
  const d3Cur = d3.sensitivityCurve.find((p) => p.isCurrent);
  assert(d3Cur && d3Cur.ratioPct === 35 && d3Cur.qualified === true);

  // 负金额/越界税率边界防护（修复体检 P1-3）
  const bad = evaluateScenario({
    unitMode: 'wan',
    fxRate: '0',
    importItems: [{ name: '测试料件', amount: '35.6', dutyRate: '12', vatRate: '9', consRate: '100' }],
    domesticItems: [{ name: '异常负料件', amount: '-20', isTaxIncluded: false, vatRate: '13', isHainanSelfProduced: false }],
    salesPrice: '50',
    finishedConsRate: '100',
    compliance: { isEncouraged: true, isFiledAndErp: true, isSubstantialProcessing: true, isFourMeasures: false, isInfoComplete: true }
  }, KB_DATA);
  assert.strictEqual(formatScaled(bad.totals.effectiveDomestic, 2), '0.00');
  assert.strictEqual(formatScaled(bad.totals.effectiveDenom, 2), '35.60');
  assert(bad.validationWarnings.length >= 4);
  assert(bad.validationWarnings.some((w) => w.field === 'fxRate'));
  assert(bad.validationWarnings.some((w) => w.field.includes('domesticItems')));
  assert(bad.validationWarnings.some((w) => w.field.includes('consRate')));
});

test('离线文本抽取（修复体检 P0-3）、14 大类鼓励类产业关键词速查与 window.KB_DATA 浏览器挂载校验', () => {
  const demo1 = parseTextLocally('我们公司进口原料80万元（关税10%，HS编码03057200），境内采购辅料20万元，其中海南自产3万元，打算按126.8万元卖到内地，帮忙算一下能不能免关税。');
  assert.strictEqual(demo1.importAmt, '80');
  assert.strictEqual(demo1.domesticAmt, '20');
  assert.strictEqual(demo1.hainanSelf, '3');
  assert.strictEqual(demo1.salesPrice, '126.8');
  assert.strictEqual(demo1.dutyRate, '10');
  assert.strictEqual(demo1.hsCode, '03057200');

  const demo2 = parseTextLocally('我们从阿根廷进口料件35.6万元，关税12%，境内采购5万元辅料，其中海南自产2万元，打算以50万元卖到内地');
  assert.strictEqual(demo2.salesPrice, '50');

  // 14 大类鼓励类产业关键词速查
  assert.strictEqual(KB_DATA.encouragedCatalogKeywords.length, 14);
  assert(KB_DATA.encouragedIndustries.length >= 10);
  const coffeeHits = searchEncouragedCatalog('咖啡', KB_DATA);
  assert(coffeeHits.length >= 1 && coffeeHits.some((c) => c.id === 'CAT-01'));
  const aeroHits = searchEncouragedCatalog('商业航天', KB_DATA);
  assert(aeroHits.length >= 1 && aeroHits.some((c) => c.id === 'CAT-11'));

  // 校验生成的 src/data/kb_data.js 显式挂载 window.KB_DATA（修复体检 P0-1）
  const kbFileText = fs.readFileSync(path.join(__dirname, '..', 'src', 'data', 'kb_data.js'), 'utf8');
  assert(kbFileText.includes('window.KB_DATA = KB_DATA'), 'kb_data.js 必须挂载 window.KB_DATA');

  // 校验 8 票批量数据中 DEMO-2026-005 准确落入 27%-30% 高危临界区
  const batchRes = evaluateBatchRows(KB_DATA.batchSampleRows, KB_DATA);
  assert.strictEqual(batchRes[4].isNearThreshold, true);
});

console.log(`\n🎉 全部 ${passed} 项断言校验通过！`);
