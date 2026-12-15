"""描述性统计：数值变量集中趋势/离散程度/分布，分类变量频数表。"""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from .quality import infer_type


def describe(df: pd.DataFrame, columns: list[str] | None = None) -> dict[str, Any]:
    if columns:
        missing = [c for c in columns if c not in df.columns]
        if missing:
            raise ValueError(f"以下列不存在：{missing}")
        target = columns
    else:
        target = list(df.columns)

    numeric_stats: dict[str, Any] = {}
    categorical_stats: dict[str, Any] = {}

    for col in target:
        series = df[col]
        col_type = infer_type(series)
        if col_type == "numeric":
            nums = pd.to_numeric(series, errors="coerce").dropna()
            if len(nums) == 0:
                numeric_stats[col] = {"n": 0, "note": "该列没有可计算的数值"}
                continue
            q1, median, q3 = nums.quantile([0.25, 0.5, 0.75])
            numeric_stats[col] = {
                "n": int(len(nums)),
                "missing": int(series.isna().sum()),
                "mean": round(float(nums.mean()), 4),
                "std": round(float(nums.std(ddof=1)), 4) if len(nums) > 1 else 0.0,
                "sem": round(float(nums.sem(ddof=1)), 4) if len(nums) > 1 else 0.0,
                "median": round(float(median), 4),
                "q1": round(float(q1), 4),
                "q3": round(float(q3), 4),
                "iqr": round(float(q3 - q1), 4),
                "min": round(float(nums.min()), 4),
                "max": round(float(nums.max()), 4),
                "range": round(float(nums.max() - nums.min()), 4),
                "skew": round(float(nums.skew()), 4) if len(nums) > 2 else None,
                "kurtosis": round(float(nums.kurt()), 4) if len(nums) > 3 else None,
                "ci95_mean": _mean_ci(nums),
            }
        else:
            vc = series.dropna().value_counts()
            total = int(vc.sum())
            categorical_stats[col] = {
                "n": total,
                "missing": int(series.isna().sum()),
                "unique": int(series.nunique(dropna=True)),
                "frequency": [
                    {"value": str(k), "count": int(v), "rate": round(int(v) / total, 4) if total else 0}
                    for k, v in vc.head(50).items()
                ],
            }

    return {"numeric": numeric_stats, "categorical": categorical_stats}


def _mean_ci(nums: pd.Series, confidence: float = 0.95) -> list[float] | None:
    """均值的 95% 置信区间（t 分布）。"""
    n = len(nums)
    if n < 2:
        return None
    mean = float(nums.mean())
    se = float(nums.std(ddof=1) / np.sqrt(n))
    from scipy import stats as sst

    tcrit = sst.t.ppf((1 + confidence) / 2, df=n - 1)
    return [round(mean - tcrit * se, 4), round(mean + tcrit * se, 4)]
