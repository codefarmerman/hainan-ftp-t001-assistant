#!/usr/bin/env python3
"""
资料库完整性审计、SHA-256 哈希回填与 Excel 导出脚本
用途：
1. 计算资料库全部已归档文件的 SHA-256 校验和，生成 01_policy_library/_validation/sha256_manifest.txt
2. 自动将 SHA-256 精确回填至 04_deliverables/02_官方资料与附件台账.csv
3. 校验所有 CSV 文件的 UTF-8 编码以及税则快照表 8位/10位商品编码的前导零完整性
4. 若本地安装了 openpyxl，自动将核心台账与缺口清单导出为标准 .xlsx（商品编码强制文本格式）
"""

import csv
import hashlib
import os
from pathlib import Path

BASE_DIR = Path("/Users/lmc/.gemini/antigravity/scratch/hainan-ftp-tax-assistant-kb")
MANIFEST_PATH = BASE_DIR / "01_policy_library/_validation/sha256_manifest.txt"
LEDGER_CSV = BASE_DIR / "04_deliverables/02_官方资料与附件台账.csv"
GAP_CSV = BASE_DIR / "04_deliverables/08_缺口冲突与复核清单.csv"
TARIFF_CSV = BASE_DIR / "02_tariff_and_lists/2026_window/tariff_2026_10digit_sample.csv"
AUDIT_REPORT = BASE_DIR / "05_verification_scripts/audit_reports/kb_audit_report.md"


def calc_sha256(file_path: Path) -> str:
    """计算指定文件的 SHA-256 摘要值。"""
    h = hashlib.sha256()
    with file_path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def generate_sha256_manifest() -> dict:
    """遍历资料库生成 SHA-256 清单并返回相对路径到哈希值的映射。"""
    hash_map = {}
    lines = []
    for root, dirs, files in os.walk(BASE_DIR):
        dirs.sort()
        files.sort()
        for fname in files:
            fpath = Path(root) / fname
            rel = fpath.relative_to(BASE_DIR).as_posix()
            # 跳过动态生成的清单、审计报告及由本脚本导出的 deliverables xlsx，保留官方原件 xlsx 的哈希计算
            if rel in {
                "01_policy_library/_validation/sha256_manifest.txt",
                "05_verification_scripts/audit_reports/kb_audit_report.md",
            } or (rel.startswith("04_deliverables/") and rel.endswith(".xlsx")):
                continue
            digest = calc_sha256(fpath)
            hash_map[rel] = digest
            lines.append(f"{digest}  {rel}")

    MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
    MANIFEST_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return hash_map


def update_ledger_hashes(hash_map: dict) -> tuple[int, list]:
    """将归档文件的真实 SHA-256 回填至官方资料台账。"""
    rows = []
    missing_files = []
    with LEDGER_CSV.open("r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        fieldnames = reader.fieldnames
        for row in reader:
            rel = row.get("本地文件名", "").strip()
            if rel and rel in hash_map:
                row["SHA-256"] = hash_map[rel]
            elif rel:
                missing_files.append((row.get("来源编号", ""), rel))
            rows.append(row)

    with LEDGER_CSV.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames, quoting=csv.QUOTE_ALL)
        writer.writeheader()
        writer.writerows(rows)

    return len(rows), missing_files


def audit_tariff_codes() -> list:
    """校验税则快照 CSV 中 10 位及 8 位商品编码长度与前导零完整性。"""
    issues = []
    with TARIFF_CSV.open("r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        for idx, row in enumerate(reader, start=2):
            hs10 = row["hs_code_10"].strip()
            hs8 = row["hs_code_8"].strip()
            if len(hs10) != 10 or not hs10.isdigit():
                issues.append(f"第{idx}行 10位编码格式异常: {hs10}")
            if len(hs8) != 8 or not hs8.isdigit():
                issues.append(f"第{idx}行 8位编码格式异常: {hs8}")
            if not hs10.startswith(hs8):
                issues.append(f"第{idx}行 前8位不匹配: {hs10} vs {hs8}")
    return issues


def export_xlsx_if_available() -> list:
    """如果存在 openpyxl，将 CSV 导出为强制文本格式的 .xlsx。"""
    exported = []
    try:
        import openpyxl  # type: ignore
    except ImportError:
        return ["未安装 openpyxl，暂仅保留 UTF-8 CSV 格式（可随时 pip install openpyxl 生成 xlsx）"]

    targets = [
        (LEDGER_CSV, BASE_DIR / "04_deliverables/02_官方资料与附件台账.xlsx", "官方资料与附件台账"),
        (GAP_CSV, BASE_DIR / "04_deliverables/08_缺口冲突与复核清单.xlsx", "缺口冲突与复核清单"),
        (TARIFF_CSV, BASE_DIR / "04_deliverables/04_商品编码与税率快照_初版.xlsx", "2026商品编码与税率快照"),
    ]
    for csv_path, xlsx_path, sheet_name in targets:
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = sheet_name
        with csv_path.open("r", encoding="utf-8", newline="") as f:
            reader = csv.reader(f)
            for r_idx, row in enumerate(reader, start=1):
                for c_idx, val in enumerate(row, start=1):
                    cell = ws.cell(row=r_idx, column=c_idx, value=str(val))
                    # 强制文本格式，防止 8/10 位商品编码丢失前导零
                    cell.number_format = "@"
        wb.save(xlsx_path)
        exported.append(f"已导出: {xlsx_path.relative_to(BASE_DIR).as_posix()}")
    return exported


def main():
    hash_map = generate_sha256_manifest()
    ledger_count, missing_files = update_ledger_hashes(hash_map)
    # 回填后重算一次 manifest 确保台账本身的 SHA-256 为最新
    hash_map = generate_sha256_manifest()
    tariff_issues = audit_tariff_codes()
    xlsx_msgs = export_xlsx_if_available()

    report_lines = [
        "# 资料库自动化完整性审计报告",
        "",
        f"- **审计文件总数（不含动态manifest与xlsx）**：`{len(hash_map)}` 份",
        f"- **台账登记条目总数**：`{ledger_count}` 条",
        f"- **台账本地路径缺失数**：`{len(missing_files)}` 条",
        f"- **税则快照编码格式异常数**：`{len(tariff_issues)}` 项",
        "",
        "## Excel 导出状态",
    ]
    for m in xlsx_msgs:
        report_lines.append(f"- {m}")

    if missing_files:
        report_lines.append("\n## 台账路径缺失明细")
        for sid, rel in missing_files:
            report_lines.append(f"- `{sid}`: `{rel}`")

    if tariff_issues:
        report_lines.append("\n## 税则编码异常明细")
        for issue in tariff_issues:
            report_lines.append(f"- {issue}")

    AUDIT_REPORT.parent.mkdir(parents=True, exist_ok=True)
    AUDIT_REPORT.write_text("\n".join(report_lines) + "\n", encoding="utf-8")
    print("\n".join(report_lines))


if __name__ == "__main__":
    main()
