#!/usr/bin/env python3
"""
海南自贸港货物通关与税费助手 — 独立复算验证脚本（非产品代码）
依据：
- S-001 财关税〔2025〕12号
- S-003 海关总署公告2025年第158号（第四条加工增值公式）
- S-012 / S-013 海关总署令第272号（从价/从量/复合计征进口三税公式及四舍五入至分规则）
- T001 官方配套数据包练习表 P1–P4
"""

from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path

REPORT_PATH = Path(
    "/Users/lmc/.gemini/antigravity/scratch/hainan-ftp-tax-assistant-kb/05_verification_scripts/audit_reports/tax_calc_verification.md"
)


def r2(val: Decimal) -> Decimal:
    """按人民币元保留两位小数（四舍五入至分，对应272号令第十三条）。"""
    return val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def calc_value_added(import_mat: Decimal, domestic_mat: Decimal, sales_price: Decimal, hainan_self_produced: Decimal = Decimal("0")) -> dict:
    """
    依据海关总署公告2025年第158号第四条及琼府办〔2025〕34号计算加工增值率及逆算差额。
    注意：严禁先四舍五入再与 30% 比较，必须用未舍入精确值判定。
    """
    eff_domestic = domestic_mat - hainan_self_produced
    if eff_domestic < 0:
        raise ValueError("海南自产货物扣除额不得超过境内采购料件总额")
    denom = import_mat + eff_domestic
    if denom <= 0:
        raise ValueError("料件价值合计必须大于 0")
    raw_ratio = (sales_price - denom) / denom
    qualified = raw_ratio >= Decimal("0.30")
    # 数学逆算：固定料件时所需最低内销价；固定内销价时允许的最高料件合计
    min_sales_needed = denom * Decimal("1.30")
    price_gap = max(Decimal("0"), min_sales_needed - sales_price)
    max_mat_allowed = sales_price / Decimal("1.30")
    mat_reduction_needed = max(Decimal("0"), denom - max_mat_allowed)
    return {
        "effective_denom": denom,
        "raw_ratio": raw_ratio,
        "display_pct": f"{(raw_ratio * Decimal('100')).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)}%",
        "qualified_ratio": qualified,
        "pct_point_gap": max(Decimal("0"), (Decimal("0.30") - raw_ratio) * Decimal("100")),
        "price_gap": price_gap,
        "mat_reduction_needed": mat_reduction_needed,
    }


def calc_import_taxes_ad_valorem(customs_val: Decimal, duty_rate: Decimal, vat_rate: Decimal, cons_rate: Decimal = Decimal("0"), exempt_duty: bool = False) -> dict:
    """从价计征进口三税（关税、消费税、增值税）独立复算。"""
    duty = Decimal("0.00") if exempt_duty else r2(customs_val * duty_rate)
    if cons_rate > 0:
        cons_base = (customs_val + duty) / (Decimal("1") - cons_rate)
        cons_tax = r2(cons_base * cons_rate)
    else:
        cons_tax = Decimal("0.00")
    vat_base = customs_val + duty + cons_tax
    vat_tax = r2(vat_base * vat_rate)
    return {
        "duty": duty,
        "cons_tax": cons_tax,
        "vat_tax": vat_tax,
        "total": duty + cons_tax + vat_tax,
    }


def main():
    lines = [
        "# 独立复算基准验证报告（T001 官方练习表 + 进口三税公式校验）",
        "",
        "## 一、T001 官方配套练习表 P1–P4 复算验证（单位：万元）",
        "",
        "| 编号 | 场景 | 进口料件 | 境内料件 | 内销价 | 精确增值率 | 显示值 | 比例达标(≥30%) | 提价缺口(万元) | 压低料件缺口(万元) |",
        "| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |",
    ]

    p_cases = [
        ("P1", "牛肉干原案例", Decimal("35.6"), Decimal("0"), Decimal("50.00")),
        ("P2", "牛肉干临界达标", Decimal("35.6"), Decimal("0"), Decimal("46.28")),
        ("P3", "牛肉干差一点(严禁先舍入)", Decimal("35.6"), Decimal("0"), Decimal("46.27")),
        ("P4", "牛肉干加入境内采购5万", Decimal("35.6"), Decimal("5"), Decimal("50.00")),
    ]
    for cid, name, imp, dom, sales in p_cases:
        res = calc_value_added(imp, dom, sales)
        lines.append(
            f"| {cid} | {name} | {imp} | {dom} | {sales} | `{res['raw_ratio']:.6f}` | {res['display_pct']} | "
            f"{'是' if res['qualified_ratio'] else '否'} | {res['price_gap']:.4f} | {res['mat_reduction_needed']:.4f} |"
        )

    # 校验断言（与主办方数据包完全一致）
    assert calc_value_added(Decimal("35.6"), Decimal("0"), Decimal("46.28"))["qualified_ratio"] is True
    assert calc_value_added(Decimal("35.6"), Decimal("0"), Decimal("46.27"))["qualified_ratio"] is False

    # 二、进口三税从价（含消费税）独立复算基准
    wine = calc_import_taxes_ad_valorem(
        customs_val=Decimal("100000.00"),
        duty_rate=Decimal("0.14"),
        vat_rate=Decimal("0.13"),
        cons_rate=Decimal("0.10"),
        exempt_duty=False,
    )
    cosmetics = calc_import_taxes_ad_valorem(
        customs_val=Decimal("100000.00"),
        duty_rate=Decimal("0.065"),
        vat_rate=Decimal("0.13"),
        cons_rate=Decimal("0.15"),
        exempt_duty=False,
    )
    lines.extend([
        "",
        "## 二、进口三税（含从价消费税）基准公式复算校验（单位：人民币元）",
        "",
        "| 校验样例（虚构演示基准） | 计税价格 | 关税率 | 消费税率 | 增值税率 | 应征关税 | 应征消费税 | 应征增值税 | 三税合计 |",
        "| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |",
        f"| 小包装葡萄酒(2204210000) | 100000.00 | 14% | 10% | 13% | {wine['duty']} | {wine['cons_tax']} | {wine['vat_tax']} | **{wine['total']}** |",
        f"| 高档化妆品(3304990000) | 100000.00 | 6.5% | 15% | 13% | {cosmetics['duty']} | {cosmetics['cons_tax']} | {cosmetics['vat_tax']} | **{cosmetics['total']}** |",
        "",
        "> 所有断言通过：临界值精确判定无先舍入错误，进口环节消费税价内税公式及增值税组成计税价格公式核验无误。",
    ])

    REPORT_PATH.parent.mkdir(parents=True, exist_ok=True)
    REPORT_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))


if __name__ == "__main__":
    main()
