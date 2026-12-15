"""
数据规律与特点自动发现（真实计算，禁止伪造数字）。

输入 DataFrame（由 data_loader.resolve_dataframe 统一取数，支持 datasetId 或内联 data），输出：
- profile：数据特点画像（规模 / 变量构成 / 缺失 / 重复 / 分组平衡 / 各列分布）
- patterns：客观规律列表
    distribution      分布形态（偏态 / 非正态 / 异常值 / 常量列）
    correlation       数值变量强相关对（Pearson）
    group_difference  分类 × 数值的组间差异（Mann-Whitney / Kruskal-Wallis）
    association       分类 × 分类关联（卡方 + Cramér's V）
    missing           高缺失列
- summary：规则生成的客观文字摘要（非 AI）

所有阈值在 detail 中明示；自动扫描属探索性分析，统一提示“未做多重比较校正”。
"""
from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd
from scipy import stats as sst

from .quality import build_quality_report

MAX_NUMERIC_COLS = 40
MAX_CATEGORICAL_COLS = 12
MAX_PATTERNS = 60
CORR_THRESHOLD = 0.5
CORR_STRONG = 0.7
P_ALPHA = 0.05
V_THRESHOLD = 0.3


def _r(x: Any, nd: int = 4) -> float | None:
    """安全转原生 float，NaN/Inf -> None。"""
    try:
        if x is None:
            return None
        f = float(x)
        if math.isnan(f) or math.isinf(f):
            return None
        return round(f, nd)
    except Exception:  # noqa: BLE001
        return None


def _int(x: Any) -> int | None:
    try:
        if x is None or (isinstance(x, float) and math.isnan(x)):
            return None
        return int(x)
    except Exception:  # noqa: BLE001
        return None


# ---------------- 分布形态 ----------------

def _distribution_patterns(df: pd.DataFrame, columns: list[dict]) -> list[dict]:
    out: list[dict] = []
    for c in columns:
        if c.get("type") != "numeric":
            continue
        name = c["name"]
        s = pd.to_numeric(df[name], errors="coerce").dropna()
        n = len(s)
        if n == 0:
            continue

        if c.get("unique_count", 0) <= 1:
            out.append({
                "id": f"dist_const_{name}", "type": "distribution", "level": "warning",
                "title": f"列「{name}」为常量列",
                "detail": "该列只有一个取值，无法反映个体差异，也不能作为分组或预测变量。",
                "metrics": {"uniqueCount": c.get("unique_count")},
            })
            continue

        notes: list[str] = []
        level = "info"
        skew = c.get("skew")
        if skew is not None and abs(skew) >= 1:
            level = "warning"
            notes.append(f"偏度 {skew}（{'右偏/正偏' if skew > 0 else '左偏/负偏'}，|偏度|≥1，明显偏态）")
        elif skew is not None and abs(skew) >= 0.5:
            notes.append(f"偏度 {skew}（中度偏态）")

        if 3 <= n <= 5000:
            try:
                _, p = sst.shapiro(s)
                if p < P_ALPHA:
                    notes.append(f"Shapiro-Wilk 正态性检验 p={_r(p, 4)}<0.05，偏离正态分布")
                    if level != "warning":
                        level = "warning"
            except Exception:  # noqa: BLE001
                pass

        q1, q3 = s.quantile(0.25), s.quantile(0.75)
        iqr = q3 - q1
        if iqr > 0:
            lo, hi = q1 - 1.5 * iqr, q3 + 1.5 * iqr
            outliers = s[(s < lo) | (s > hi)]
            if len(outliers) > 0:
                rate = len(outliers) / n
                notes.append(
                    f"IQR 法检出 {len(outliers)} 个异常值（占 {rate * 100:.1f}%，"
                    f"范围 {_r(outliers.min())}~{_r(outliers.max())}）"
                )
                if rate >= 0.05:
                    level = "warning"

        if notes:
            out.append({
                "id": f"dist_{name}", "type": "distribution", "level": level,
                "title": f"列「{name}」的分布特点",
                "detail": "；".join(notes) + "。",
                "metrics": {
                    "n": n, "mean": c.get("mean"), "median": c.get("median"), "std": c.get("std"),
                    "skew": skew, "kurtosis": c.get("kurtosis"), "min": c.get("min"), "max": c.get("max"),
                },
            })
    return out


# ---------------- 强相关对 ----------------

def _correlation_patterns(df: pd.DataFrame, numeric_cols: list[str]) -> list[dict]:
    if len(numeric_cols) < 2:
        return []
    cols = numeric_cols[:MAX_NUMERIC_COLS]
    num = df[cols].apply(pd.to_numeric, errors="coerce")
    corr = num.corr(method="pearson")
    out: list[dict] = []
    for i in range(len(cols)):
        for j in range(i + 1, len(cols)):
            a, b = cols[i], cols[j]
            r = corr.iloc[i, j]
            if pd.isna(r) or abs(r) < CORR_THRESHOLD:
                continue
            sub = num[[a, b]].dropna()
            n = len(sub)
            p = None
            if n >= 3:
                try:
                    p = float(sst.pearsonr(sub[a], sub[b])[1])
                except Exception:  # noqa: BLE001
                    p = None
            strength = "强" if abs(r) >= CORR_STRONG else "中等"
            direction = "正" if r > 0 else "负"
            out.append({
                "id": f"corr_{a}_{b}", "type": "correlation", "level": "info",
                "title": f"「{a}」与「{b}」存在{strength}{direction}相关（r={_r(r, 3)}）",
                "detail": (
                    f"Pearson 相关系数 r={_r(r, 3)}，p={_r(p, 4) if p is not None else 'NA'}，"
                    f"共同有效样本 n={n}。"
                    + ("相关性较强，建模时需关注共线性，解释时避免因果化。" if abs(r) >= CORR_STRONG
                       else "存在中等程度线性关联。")
                ),
                "metrics": {"r": _r(r, 4), "p": _r(p, 4), "n": n},
            })
    out.sort(key=lambda x: -abs(x["metrics"]["r"] or 0))
    return out[:15]


# ---------------- 组间显著差异 ----------------

def _group_difference_patterns(df: pd.DataFrame, cat_cols: list[str], num_cols: list[str]) -> list[dict]:
    if not cat_cols or not num_cols:
        return []
    cats = cat_cols[:MAX_CATEGORICAL_COLS]
    nums = num_cols[:MAX_NUMERIC_COLS]
    out: list[dict] = []

    for gc in cats:
        for vc in nums:
            series = pd.to_numeric(df[vc], errors="coerce")
            labels: list[str] = []
            groups: list[np.ndarray] = []
            for key in df[gc].dropna().unique():
                arr = series[df[gc] == key].dropna().to_numpy(dtype=float)
                if len(arr) >= 3:
                    labels.append(str(key))
                    groups.append(arr)
            if not (2 <= len(groups) <= 8):
                continue
            try:
                if len(groups) == 2:
                    stat, p = sst.mannwhitneyu(groups[0], groups[1], alternative="two-sided")
                    stat_name = "Mann-Whitney U"
                else:
                    stat, p = sst.kruskal(*groups)
                    stat_name = "Kruskal-Wallis H"
            except Exception:  # noqa: BLE001
                continue
            if p is None or p >= P_ALPHA:
                continue
            medians = [_r(np.median(g), 3) for g in groups]
            if len(groups) == 2:
                detail = (
                    f"两组中位数：{labels[0]}={medians[0]}、{labels[1]}={medians[1]}；"
                    f"{stat_name}={_r(stat, 3)}，p={_r(p, 4)}。"
                )
            else:
                detail = f"各组中位数 {dict(zip(labels, medians))}；{stat_name}={_r(stat, 3)}，p={_r(p, 4)}。"
            out.append({
                "id": f"grp_{gc}_{vc}", "type": "group_difference", "level": "info",
                "title": f"「{vc}」在「{gc}」各组间存在显著差异（p={_r(p, 4)}）",
                "detail": detail + " 属自动扫描的探索性结果，未做多重比较校正，建议结合专业判断与事后检验确认。",
                "metrics": {
                    "groupColumn": gc, "valueColumn": vc, "p": _r(p, 4),
                    "statistic": _r(stat, 4), "statisticName": stat_name,
                    "groups": labels, "medians": medians, "n": [len(g) for g in groups],
                },
            })
    out.sort(key=lambda x: x["metrics"]["p"] if x["metrics"]["p"] is not None else 1)
    return out[:20]


# ---------------- 分类变量关联 ----------------

def _association_patterns(df: pd.DataFrame, cat_cols: list[str]) -> list[dict]:
    if len(cat_cols) < 2:
        return []
    cats = cat_cols[:MAX_CATEGORICAL_COLS]
    out: list[dict] = []
    for i in range(len(cats)):
        for j in range(i + 1, len(cats)):
            a, b = cats[i], cats[j]
            try:
                table = pd.crosstab(df[a], df[b])
                if table.shape[0] < 2 or table.shape[1] < 2:
                    continue
                chi2, p, dof, expected = sst.chi2_contingency(table)
                n = int(table.values.sum())
                min_dim = min(table.shape) - 1
                v = math.sqrt(chi2 / (n * min_dim)) if min_dim > 0 and n > 0 else 0.0
                low_expected = int((expected < 5).sum())
                if p < P_ALPHA and v >= V_THRESHOLD:
                    out.append({
                        "id": f"assoc_{a}_{b}", "type": "association", "level": "info",
                        "title": f"「{a}」与「{b}」存在关联（Cramér's V={_r(v, 3)}，p={_r(p, 4)}）",
                        "detail": (
                            f"卡方={_r(chi2, 3)}，自由度={dof}，Cramér's V={_r(v, 3)}（效应量），"
                            f"p={_r(p, 4)}，n={n}。"
                            + (f" 有 {low_expected} 个格子期望频数<5，建议用 Fisher 精确检验或合并类别。" if low_expected else "")
                        ),
                        "metrics": {
                            "columnA": a, "columnB": b, "chi2": _r(chi2, 4), "p": _r(p, 4),
                            "cramersV": _r(v, 4), "dof": int(dof), "n": n, "lowExpectedCells": low_expected,
                        },
                    })
            except Exception:  # noqa: BLE001
                continue
    out.sort(key=lambda x: -(x["metrics"]["cramersV"] or 0))
    return out[:10]


# ---------------- 缺失模式 ----------------

def _missing_patterns(columns: list[dict]) -> list[dict]:
    out: list[dict] = []
    for c in columns:
        rate = c.get("missing_rate", 0) or 0
        if rate >= 0.2:
            level = "danger" if rate >= 0.5 else "warning"
            out.append({
                "id": f"miss_{c['name']}", "type": "missing", "level": level,
                "title": f"列「{c['name']}」缺失率 {rate * 100:.1f}%",
                "detail": (
                    f"缺失 {c.get('missing_count')} / {c.get('total')} 个单元格。"
                    + ("缺失过半，不建议直接用于统计。" if rate >= 0.5 else "需明确缺失机制（MCAR/MAR/MNAR）并选择插补或剔除策略。")
                ),
                "metrics": {
                    "missingRate": _r(rate, 4), "missingCount": c.get("missing_count"), "total": c.get("total"),
                },
            })
    return out


# ---------------- 汇总 ----------------

def _build_summary(profile: dict, counts: dict) -> str:
    parts = [
        f"数据集共 {profile['rowCount']} 行、{profile['columnCount']} 列，"
        f"其中数值列 {profile['numericCount']} 个、分类/布尔列 {profile['categoricalCount']} 个。"
    ]
    if profile.get("missingRate"):
        parts.append(f"整体缺失率 {profile['missingRate'] * 100:.1f}%，完全重复行 {profile['duplicateRows']} 行。")
    if counts.get("correlation"):
        parts.append(f"发现 {counts['correlation']} 对较强相关变量。")
    if counts.get("group_difference"):
        parts.append(f"发现 {counts['group_difference']} 组分类变量与数值指标的显著组间差异。")
    if counts.get("association"):
        parts.append(f"发现 {counts['association']} 对分类变量间关联。")
    if counts.get("distribution"):
        parts.append(f"有 {counts['distribution']} 个数值列存在偏态/非正态或异常值等分布特点。")
    if counts.get("missing"):
        parts.append(f"有 {counts['missing']} 个列缺失率超过 20%。")
    if not any(counts.values()):
        parts.append("未发现达到阈值的显著规律，可尝试调整阈值、补充样本或检查数据编码。")
    parts.append("以上为规则自动扫描的客观结果，属探索性分析，未做多重比较校正，需结合医学专业判断与进一步验证。")
    return "".join(parts)


def discover_patterns(df: pd.DataFrame) -> dict[str, Any]:
    """对 DataFrame 执行数据画像 + 规律扫描，返回可 JSON 序列化的结果。"""
    quality = build_quality_report(df)
    columns = quality["columns"]
    n_rows = int(len(df))
    n_cols = int(len(df.columns))

    type_counts = {"numeric": 0, "categorical": 0, "boolean": 0, "date": 0, "text": 0}
    numeric_cols: list[str] = []
    categorical_cols: list[str] = []
    for c in columns:
        t = c.get("type", "text")
        type_counts[t] = type_counts.get(t, 0) + 1
        if t == "numeric":
            numeric_cols.append(c["name"])
        elif t in ("categorical", "boolean"):
            categorical_cols.append(c["name"])

    # 分组平衡
    group_balance: list[dict] = []
    for col in categorical_cols:
        vc = df[col].dropna().value_counts()
        if len(vc) < 2:
            continue
        top_rate = float(vc.iloc[0]) / max(int(vc.sum()), 1)
        group_balance.append({
            "column": col,
            "categories": int(len(vc)),
            "topValue": str(vc.index[0]),
            "topRate": _r(top_rate, 3),
            "minGroup": int(vc.min()),
            "maxGroup": int(vc.max()),
            "balanced": bool(top_rate < 0.7 and int(vc.min()) >= 5),
        })

    missing_cells = int(df.isna().sum().sum())
    total_cells = max(n_rows * n_cols, 1)
    profile = {
        "rowCount": n_rows,
        "columnCount": n_cols,
        "numericCount": len(numeric_cols),
        "categoricalCount": len(categorical_cols),
        "booleanCount": type_counts.get("boolean", 0),
        "dateCount": type_counts.get("date", 0),
        "textCount": type_counts.get("text", 0),
        "numericColumns": numeric_cols,
        "categoricalColumns": categorical_cols,
        "missingCells": missing_cells,
        "missingRate": _r(missing_cells / total_cells, 4),
        "duplicateRows": int(df.duplicated().sum()),
        "qualityScore": quality.get("score"),
        "groupBalance": group_balance,
        "columns": columns,
    }

    patterns: list[dict] = []
    patterns += _distribution_patterns(df, columns)
    patterns += _correlation_patterns(df, numeric_cols)
    patterns += _group_difference_patterns(df, categorical_cols, numeric_cols)
    patterns += _association_patterns(df, categorical_cols)
    patterns += _missing_patterns(columns)

    level_rank = {"danger": 0, "warning": 1, "info": 2}
    patterns.sort(key=lambda p: level_rank.get(p.get("level"), 3))
    patterns = patterns[:MAX_PATTERNS]

    counts = {
        "distribution": sum(1 for p in patterns if p["type"] == "distribution"),
        "correlation": sum(1 for p in patterns if p["type"] == "correlation"),
        "group_difference": sum(1 for p in patterns if p["type"] == "group_difference"),
        "association": sum(1 for p in patterns if p["type"] == "association"),
        "missing": sum(1 for p in patterns if p["type"] == "missing"),
    }

    return {
        "profile": profile,
        "patterns": patterns,
        "counts": counts,
        "summary": _build_summary(profile, counts),
        "disclaimer": "自动扫描为探索性分析，未做多重比较校正；所有数字均由本地真实计算得到，AI 仅在其上做解读。",
    }
