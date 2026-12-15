"""
数据质量检查与字段画像（真实计算，不做主观臆断）。

- 字段类型推断：numeric / categorical / boolean / date / text
- 每列：缺失、唯一值、Top 取值、数值分布（均值/标准差/分位数）
- 整体质量评分（0-100）与问题清单（缺失、重复行、常量列、高基数、样本量）
"""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd


def infer_type(series: pd.Series) -> str:
    s = series.dropna()
    if len(s) == 0:
        return "text"
    # 布尔
    if set(s.unique().tolist()) <= {True, False, "True", "False", 0, 1, "0", "1", "是", "否"}:
        return "boolean"
    # 数值
    numeric = pd.to_numeric(s, errors="coerce")
    if numeric.notna().sum() / max(len(s), 1) >= 0.9:
        return "numeric"
    # 日期
    try:
        parsed = pd.to_datetime(s, errors="coerce")
        if parsed.notna().sum() / max(len(s), 1) >= 0.8:
            return "date"
    except Exception:  # noqa: BLE001
        pass
    # 低基数 -> 分类
    if s.nunique(dropna=True) <= max(10, int(len(s) * 0.05)):
        return "categorical"
    return "text"


def profile_column(name: str, series: pd.Series) -> dict[str, Any]:
    total = int(len(series))
    missing = int(series.isna().sum())
    non_null = series.dropna()
    col_type = infer_type(series)
    unique_count = int(series.nunique(dropna=True))

    profile: dict[str, Any] = {
        "name": name,
        "type": col_type,
        "total": total,
        "missing_count": missing,
        "missing_rate": round(missing / total, 4) if total else 0.0,
        "unique_count": unique_count,
    }

    # Top 取值（分类/文本/布尔）
    if col_type in ("categorical", "boolean", "text"):
        top = non_null.value_counts().head(5)
        profile["top_values"] = [
            {"value": _jsonable(k), "count": int(v), "rate": round(int(v) / max(len(non_null), 1), 4)}
            for k, v in top.items()
        ]

    # 数值分布
    if col_type == "numeric":
        nums = pd.to_numeric(non_null, errors="coerce").dropna()
        if len(nums):
            q1, median, q3 = nums.quantile([0.25, 0.5, 0.75])
            profile.update(
                {
                    "mean": round(float(nums.mean()), 4),
                    "std": round(float(nums.std(ddof=1)), 4) if len(nums) > 1 else 0.0,
                    "min": round(float(nums.min()), 4),
                    "max": round(float(nums.max()), 4),
                    "median": round(float(median), 4),
                    "q1": round(float(q1), 4),
                    "q3": round(float(q3), 4),
                    "skew": round(float(nums.skew()), 4) if len(nums) > 2 else None,
                    "kurtosis": round(float(nums.kurt()), 4) if len(nums) > 3 else None,
                }
            )
    return profile


def _jsonable(v: Any) -> Any:
    if isinstance(v, (np.integer,)):
        return int(v)
    if isinstance(v, (np.floating,)):
        return float(v)
    if isinstance(v, (np.bool_,)):
        return bool(v)
    return str(v)


def build_quality_report(df: pd.DataFrame) -> dict[str, Any]:
    columns = [profile_column(c, df[c]) for c in df.columns]
    issues: list[dict[str, Any]] = []
    score = 100

    n_rows = len(df)
    n_cols = len(df.columns)

    # 1. 样本量
    if n_rows < 30:
        issues.append(
            {
                "level": "warning",
                "type": "small_sample",
                "message": f"样本量仅 {n_rows} 行，低于 30，参数检验结果可能不稳定，建议优先考虑非参数方法或扩大样本。",
            }
        )
        score -= 8
    elif n_rows < 100:
        issues.append({"level": "info", "type": "small_sample", "message": f"样本量 {n_rows} 行，满足基础统计但多因素模型功效有限。"})
        score -= 3

    # 2. 重复行
    dup_count = int(df.duplicated().sum())
    if dup_count > 0:
        issues.append(
            {
                "level": "warning",
                "type": "duplicate_rows",
                "message": f"检测到 {dup_count} 行完全重复记录，建议核实是否为重复录入。",
                "count": dup_count,
            }
        )
        score -= min(15, 3 + dup_count)

    # 3. 缺失与常量列
    for col in columns:
        if col["missing_rate"] >= 0.5:
            issues.append(
                {
                    "level": "danger",
                    "type": "high_missing",
                    "column": col["name"],
                    "message": f"列「{col['name']}」缺失率 {col['missing_rate'] * 100:.1f}%，超过 50%，不建议直接用于统计。",
                }
            )
            score -= 10
        elif col["missing_rate"] >= 0.2:
            issues.append(
                {
                    "level": "warning",
                    "type": "missing",
                    "column": col["name"],
                    "message": f"列「{col['name']}」缺失率 {col['missing_rate'] * 100:.1f}%，需明确缺失机制（MCAR/MAR/MNAR）并选择处理方式。",
                }
            )
            score -= 4
        if col["unique_count"] <= 1 and col["total"] > 0:
            issues.append(
                {
                    "level": "info",
                    "type": "constant_column",
                    "column": col["name"],
                    "message": f"列「{col['name']}」只有一个取值，无法作为分组或预测变量。",
                }
            )
            score -= 3

    # 4. 高基数文本列（可能是 ID/自由文本，不适合直接做分类变量）
    for col in columns:
        if col["type"] == "text" and col["unique_count"] > max(20, n_rows * 0.5):
            issues.append(
                {
                    "level": "info",
                    "type": "high_cardinality",
                    "column": col["name"],
                    "message": f"列「{col['name']}」取值高度分散（{col['unique_count']} 个唯一值），可能是 ID 或自由文本，不宜直接作为分类变量。",
                }
            )

    # 5. 分组列样本量（供后续检验参考）
    categorical = [c for c in columns if c["type"] in ("categorical", "boolean")]
    group_sizes = {}
    for c in categorical:
        vc = df[c["name"]].dropna().value_counts()
        if 2 <= len(vc) <= 10:
            group_sizes[c["name"]] = {str(k): int(v) for k, v in vc.items()}
            small_groups = {k: v for k, v in vc.items() if v < 5}
            if small_groups:
                issues.append(
                    {
                        "level": "warning",
                        "type": "small_group",
                        "column": c["name"],
                        "message": f"分组列「{c['name']}」存在样本量小于 5 的组别 {small_groups}，t/ANOVA 等参数检验功效不足，可考虑 Fisher 精确检验或合并类别。",
                    }
                )
                score -= 3

    score = max(0, min(100, score))
    return {
        "score": score,
        "rowCount": n_rows,
        "columnCount": n_cols,
        "columns": columns,
        "issues": issues,
        "groupSizes": group_sizes,
        "checks": {
            "duplicateRows": dup_count,
            "missingCells": int(df.isna().sum().sum()),
            "numericColumns": [c["name"] for c in columns if c["type"] == "numeric"],
            "categoricalColumns": [c["name"] for c in columns if c["type"] in ("categorical", "boolean")],
        },
    }
