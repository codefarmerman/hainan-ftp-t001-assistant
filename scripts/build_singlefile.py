#!/usr/bin/env python3
"""
一键将模块化源码（HTML + CSS + 离线知识库 + BigInt 计算引擎 + AI 增强层 + UI 模块 + 主控制器）
按严格依赖顺序内联打包为单个 100% 离线零依赖、可直接双击打开的 dist/index.html。
"""

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST_HTML = ROOT / "dist/index.html"

JS_MODULES = [
    "src/data/kb_data.js",
    "src/engine.js",
    "src/ai_assistant.js",
    "src/ui/charts.js",
    "src/ui/views.js",
    "src/ui/director.js",
    "src/app.js",
]


def safe_script(code: str) -> str:
    """防止内联脚本中意外出现闭合标签"""
    return code.replace("</script>", "<\\/script>")


def main():
    tpl = (ROOT / "src/template.html").read_text(encoding="utf-8")
    css = (ROOT / "src/styles.css").read_text(encoding="utf-8")

    scripts = []
    for rel_path in JS_MODULES:
        file_path = ROOT / rel_path
        if not file_path.exists():
            print(f"❌ 缺少前端脚本模块: {rel_path}", file=sys.stderr)
            sys.exit(1)
        code = file_path.read_text(encoding="utf-8")
        scripts.append(f"<script data-module=\"{rel_path}\">\n{safe_script(code)}\n</script>")

    inlined_css = f"<style>\n{css}\n</style>"
    inlined_js = "\n".join(scripts)

    final_html = tpl.replace("<!-- INLINE_CSS_PLACEHOLDER -->", inlined_css)
    final_html = final_html.replace("<!-- INLINE_JS_PLACEHOLDER -->", inlined_js)

    # 完整性与 100% 离线断言校验
    if "<!-- INLINE_CSS_PLACEHOLDER -->" in final_html or "<!-- INLINE_JS_PLACEHOLDER -->" in final_html:
        print("❌ 打包失败：检测到残留的占位符！", file=sys.stderr)
        sys.exit(1)

    external_refs = re.findall(r'<(?:script|link)\b[^>]*(?:src|href)=["\']https?://[^"\']+["\']', final_html, flags=re.I)
    if external_refs:
        print(f"❌ 打包失败：检测到外部 CDN/字体引用 {external_refs}", file=sys.stderr)
        sys.exit(1)

    DIST_HTML.parent.mkdir(parents=True, exist_ok=True)
    DIST_HTML.write_text(final_html, encoding="utf-8")
    print(f"✅ 已生成纯离线单文件 HTML: {DIST_HTML} ({len(final_html) / 1024:.1f} KB, 内联 {len(JS_MODULES)} 个 JS 模块, 零外部依赖)")


if __name__ == "__main__":
    main()
