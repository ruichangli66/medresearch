# -*- coding: utf-8 -*-
"""patterns 规律发现服务自测：合成数据应稳定检出各类客观规律，且结果可 JSON 序列化。"""
import json
import sys

import numpy as np
import pandas as pd

from app.services.patterns import discover_patterns


def build_df(n=160, seed=42):
    rng = np.random.default_rng(seed)
    age = rng.normal(50, 12, n).clip(20, 85)
    # 与 age 强相关
    score = 0.9 * age + rng.normal(0, 6, n)
    # 二分组，outcome 组间差异明显
    group = rng.choice(["A", "B"], size=n, p=[0.5, 0.5])
    outcome = np.where(group == "A", rng.normal(70, 8, n), rng.normal(55, 8, n))
    # gender 与 group 关联
    gender = np.where(
        group == "A",
        rng.choice(["男", "女"], size=n, p=[0.75, 0.25]),
        rng.choice(["男", "女"], size=n, p=[0.25, 0.75]),
    )
    # 25% 缺失列
    missing_col = rng.normal(100, 15, n)
    missing_col[rng.random(n) < 0.25] = np.nan
    # 右偏 + 异常值
    skew_col = rng.exponential(10, n)
    skew_col[:3] = [120, 150, 180]
    # 三分类（用于多组检验）
    level = rng.choice(["低", "中", "高"], size=n, p=[0.3, 0.4, 0.3])
    measure = np.where(level == "低", rng.normal(40, 6, n),
                np.where(level == "中", rng.normal(55, 6, n), rng.normal(70, 6, n)))
    return pd.DataFrame({
        "年龄": age, "评分": score, "分组": group, "结局指标": outcome,
        "性别": gender, "缺失指标": missing_col, "偏态指标": skew_col,
        "等级": level, "测量值": measure,
    })


def main():
    df = build_df()
    result = discover_patterns(df)

    # 1) 必须可 JSON 序列化（sanitize 前也应尽量原生）
    json.dumps(result, ensure_ascii=False, allow_nan=False)

    print("=" * 72)
    print("数据特点 profile：")
    p = result["profile"]
    print(f"  行={p['rowCount']} 列={p['columnCount']} 数值列={p['numericCount']} "
          f"分类列={p['categoricalCount']} 缺失率={p['missingRate']} 重复行={p['duplicateRows']} 质量分={p['qualityScore']}")
    print("  分组平衡：", [(g['column'], g['categories'], g['topRate'], g['balanced']) for g in p['groupBalance']])
    print("-" * 72)
    print("客观规律 counts：", result["counts"])
    print("-" * 72)
    print("规则摘要：", result["summary"])
    print("-" * 72)
    for i, pat in enumerate(result["patterns"], 1):
        print(f"{i:02d}. [{pat['level']:7s}] {pat['type']:18s} {pat['title']}")

    c = result["counts"]
    checks = [
        ("强相关对", c["correlation"] >= 1),
        ("组间差异", c["group_difference"] >= 1),
        ("分类关联", c["association"] >= 1),
        ("缺失模式", c["missing"] >= 1),
        ("分布特点", c["distribution"] >= 1),
    ]
    print("=" * 72)
    failed = 0
    for name, ok in checks:
        print(("PASS" if ok else "FAIL"), name)
        if not ok:
            failed += 1
    if failed:
        print(f"\n{failed} 项未通过")
        sys.exit(1)
    print("\nALL PATTERNS TESTS PASSED")


if __name__ == "__main__":
    main()
