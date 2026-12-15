"""
推断性统计主入口与第一阶段方法（真实计算，禁止伪造数字）。

统一请求：
    POST /api/statistics/test
    {
      "datasetId": "ds_xxx" 或 "data": {"columns":[...], "rows":[...]},
      "method": "independent_t",
      "variables": { ... },
      "options": { "alpha": 0.05 }
    }

统一返回：
    { method, methodLabel, statistic, statisticName, pValue, df, ci95,
      effectSize, n, assumptions, interpretation, details }

第二阶段（回归/生存/ROC）见 advanced.py。
"""
from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd
from scipy import stats as sst

from .data_loader import resolve_dataframe

METHOD_LABELS = {
    "independent_t": "独立样本 t 检验",
    "paired_t": "配对样本 t 检验",
    "anova": "单因素方差分析",
    "chi_square": "卡方检验",
    "fisher": "Fisher 精确检验",
    "mannwhitney": "Mann-Whitney U 检验",
    "wilcoxon": "Wilcoxon 符号秩检验",
    "pearson": "Pearson 相关分析",
    "spearman": "Spearman 相关分析",
    "linear_regression": "线性回归",
    "logistic_regression": "Logistic 回归",
    "cox_regression": "Cox 比例风险回归",
    "kaplan_meier": "Kaplan-Meier 生存分析",
    "roc_auc": "ROC 曲线与 AUC",
}

PHASE2 = {"linear_regression", "logistic_regression", "cox_regression", "kaplan_meier", "roc_auc"}


# ---------------- 数据提取辅助 ----------------

def _numeric_series(df: pd.DataFrame, col: str) -> pd.Series:
    if col not in df.columns:
        raise ValueError(f"数据中不存在列：{col}")
    return pd.to_numeric(df[col], errors="coerce")


def _two_groups(df: pd.DataFrame, v: dict) -> tuple[np.ndarray, np.ndarray]:
    gcol, vcol = v.get("groupColumn"), v.get("valueColumn")
    if not gcol or not vcol:
        raise ValueError("两组比较需要 groupColumn 与 valueColumn")
    g1, g2 = v.get("group1"), v.get("group2")
    if g1 is None or g2 is None:
        # 未指定组别时取前两个非空类别
        cats = [c for c in df[gcol].dropna().unique().tolist()][:2]
        if len(cats) < 2:
            raise ValueError(f"分组列「{gcol}」至少需要两个组别")
        g1, g2 = cats[0], cats[1]
    s = _numeric_series(df, vcol)
    a = s[df[gcol].astype(str) == str(g1)].dropna().to_numpy(dtype=float)
    b = s[df[gcol].astype(str) == str(g2)].dropna().to_numpy(dtype=float)
    if len(a) < 2 or len(b) < 2:
        raise ValueError(f"组别 {g1}/{g2} 的有效数值样本不足（各需至少 2 个）")
    return a, b


def _paired(df: pd.DataFrame, v: dict) -> tuple[np.ndarray, np.ndarray]:
    xc, yc = v.get("xColumn"), v.get("yColumn")
    if not xc or not yc:
        raise ValueError("配对检验需要 xColumn 与 yColumn")
    sub = pd.DataFrame({"x": _numeric_series(df, xc), "y": _numeric_series(df, yc)}).dropna()
    if len(sub) < 3:
        raise ValueError("配对有效样本不足（至少 3 对）")
    return sub["x"].to_numpy(float), sub["y"].to_numpy(float)


def _multi_groups(df: pd.DataFrame, v: dict) -> list[np.ndarray]:
    gcol, vcol = v.get("groupColumn"), v.get("valueColumn")
    if not gcol or not vcol:
        raise ValueError("方差分析需要 groupColumn 与 valueColumn")
    s = _numeric_series(df, vcol)
    groups = []
    for key, idx in df.groupby(gcol).groups.items():
        arr = s.loc[idx].dropna().to_numpy(float)
        if len(arr) >= 2:
            groups.append(arr)
    if len(groups) < 2:
        raise ValueError("至少需要两个各含 2 个以上有效数值的组别")
    return groups


def _contingency(df: pd.DataFrame, v: dict) -> pd.DataFrame:
    rc, cc = v.get("rowColumn"), v.get("colColumn")
    if not rc or not cc:
        raise ValueError("卡方/Fisher 需要 rowColumn 与 colColumn")
    table = pd.crosstab(df[rc], df[cc])
    if table.shape[0] < 2 or table.shape[1] < 2:
        raise ValueError("列联表至少需要 2 行 2 列")
    return table


def _corr(df: pd.DataFrame, v: dict) -> tuple[np.ndarray, np.ndarray]:
    xc, yc = v.get("xColumn"), v.get("yColumn")
    if not xc or not yc:
        raise ValueError("相关分析需要 xColumn 与 yColumn")
    sub = pd.DataFrame({"x": _numeric_series(df, xc), "y": _numeric_series(df, yc)}).dropna()
    if len(sub) < 3:
        raise ValueError("相关分析有效样本不足（至少 3 对）")
    return sub["x"].to_numpy(float), sub["y"].to_numpy(float)


# ---------------- 前提检查 ----------------

def _shapiro(arr: np.ndarray) -> dict:
    n = len(arr)
    if n < 3 or n > 5000:
        return {"name": "正态性(Shapiro)", "passed": None, "detail": f"样本量 {n} 超出 Shapiro 适用范围(3-5000)，改用分布形态判断", "level": "info"}
    try:
        w, p = sst.shapiro(arr)
        return {
            "name": "正态性(Shapiro-Wilk)",
            "passed": bool(p >= 0.05),
            "pValue": round(float(p), 4),
            "detail": f"W={w:.4f}, P={p:.4f}，" + ("不拒绝正态假设" if p >= 0.05 else "偏离正态分布，建议非参数方法"),
            "level": "pass" if p >= 0.05 else "warn",
        }
    except Exception as e:  # noqa: BLE001
        return {"name": "正态性(Shapiro)", "passed": None, "detail": f"无法计算：{e}", "level": "info"}


def _levene(a: np.ndarray, b: np.ndarray) -> dict:
    try:
        w, p = sst.levene(a, b, center="median")
        return {
            "name": "方差齐性(Levene)",
            "passed": bool(p >= 0.05),
            "pValue": round(float(p), 4),
            "detail": f"W={w:.4f}, P={p:.4f}，" + ("方差齐，可用标准 t 检验" if p >= 0.05 else "方差不齐，应使用 Welch 校正 t 检验"),
            "level": "pass" if p >= 0.05 else "warn",
        }
    except Exception as e:  # noqa: BLE001
        return {"name": "方差齐性(Levene)", "passed": None, "detail": f"无法计算：{e}", "level": "info"}


def check_assumptions(method: str, df: pd.DataFrame, variables: dict) -> dict:
    checks: list[dict] = []
    try:
        if method in ("independent_t", "mannwhitney"):
            a, b = _two_groups(df, variables)
            checks += [_shapiro(a), _shapiro(b), _levene(a, b)]
            checks.append({"name": "样本量", "passed": bool(len(a) >= 10 and len(b) >= 10),
                           "detail": f"两组 n={len(a)}/{len(b)}，" + ("满足常规样本量" if min(len(a), len(b)) >= 10 else "样本偏小，结果需谨慎"),
                           "level": "pass" if min(len(a), len(b)) >= 10 else "warn"})
        elif method in ("paired_t", "wilcoxon"):
            x, y = _paired(df, variables)
            d = x - y
            checks.append(_shapiro(d))
            checks.append({"name": "配对样本量", "passed": bool(len(d) >= 10),
                           "detail": f"配对数 n={len(d)}", "level": "pass" if len(d) >= 10 else "warn"})
        elif method == "anova":
            groups = _multi_groups(df, variables)
            for i, g in enumerate(groups):
                checks.append(_shapiro(g))
            if len(groups) >= 2:
                try:
                    w, p = sst.levene(*groups, center="median")
                    checks.append({"name": "方差齐性(Levene)", "passed": bool(p >= 0.05), "pValue": round(float(p), 4),
                                   "detail": f"W={w:.4f}, P={p:.4f}", "level": "pass" if p >= 0.05 else "warn"})
                except Exception:  # noqa: BLE001
                    pass
        elif method in ("chi_square", "fisher"):
            table = _contingency(df, variables)
            chi2, p, dof, expected = sst.chi2_contingency(table)
            low = int((expected < 5).sum())
            total = expected.size
            checks.append({"name": "期望频数", "passed": bool(low == 0),
                           "detail": f"{low}/{total} 个格子期望频数<5，" + ("满足卡方前提" if low == 0 else "卡方近似可能不准，建议 Fisher 精确检验或合并类别"),
                           "level": "pass" if low == 0 else "warn"})
        elif method in ("pearson", "spearman"):
            x, y = _corr(df, variables)
            checks.append(_shapiro(x))
            checks.append(_shapiro(y))
            checks.append({"name": "样本量", "passed": bool(len(x) >= 30),
                           "detail": f"n={len(x)}，" + ("相关系数估计较稳定" if len(x) >= 30 else "样本偏小，相关系数不稳定"),
                           "level": "pass" if len(x) >= 30 else "warn"})
        else:
            checks.append({"name": "前提检查", "passed": None, "detail": "该方法的前提检查在对应结果中给出", "level": "info"})
    except Exception as e:  # noqa: BLE001
        checks.append({"name": "前提检查", "passed": None, "detail": f"检查失败：{e}", "level": "warn"})
    return {"checks": checks, "summary": _summarize_checks(checks)}


def _summarize_checks(checks: list[dict]) -> str:
    warns = [c for c in checks if c.get("level") == "warn"]
    if not warns:
        return "主要前提检查通过（仍需结合专业判断）。"
    return "存在 " + str(len(warns)) + " 项需要注意的前提问题，详见各项检查。"


# ---------------- 统一结果包装 ----------------

def _pack(method: str, statistic, stat_name, p_value, *, df=None, ci95=None,
          effect=None, n=None, assumptions=None, interpretation="", details=None) -> dict:
    return {
        "method": method,
        "methodLabel": METHOD_LABELS[method],
        "statistic": _r(statistic),
        "statisticName": stat_name,
        "pValue": _r(p_value),
        "df": df,
        "ci95": ci95,
        "effectSize": effect,
        "n": n,
        "assumptions": assumptions,
        "interpretation": interpretation,
        "details": details or {},
    }


def _r(x, nd=6):
    if x is None:
        return None
    try:
        x = float(x)
        if math.isnan(x) or math.isinf(x):
            return None
        return round(x, nd)
    except (TypeError, ValueError):
        return None


def _p_text(p: float) -> str:
    if p is None:
        return "P 值无法计算"
    return "P < 0.001" if p < 0.001 else f"P = {p:.4f}"


# ---------------- 各方法 ----------------

def _independent_t(df, v, opts):
    a, b = _two_groups(df, v)
    lev = sst.levene(a, b, center="median")
    equal_var = lev.pvalue >= 0.05
    res = sst.ttest_ind(a, b, equal_var=equal_var)
    n1, n2 = len(a), len(b)
    m1, m2 = a.mean(), b.mean()
    s1, s2 = a.std(ddof=1), b.std(ddof=1)
    # Welch df 与均值差 CI
    se = math.sqrt(s1 ** 2 / n1 + s2 ** 2 / n2)
    if equal_var:
        dfw = n1 + n2 - 2
        sp = math.sqrt(((n1 - 1) * s1 ** 2 + (n2 - 1) * s2 ** 2) / dfw)
        d = (m1 - m2) / sp
        d_name = "Cohen's d（合并标准差）"
    else:
        dfw = (s1 ** 2 / n1 + s2 ** 2 / n2) ** 2 / (
            (s1 ** 2 / n1) ** 2 / (n1 - 1) + (s2 ** 2 / n2) ** 2 / (n2 - 1)
        )
        sp = math.sqrt(((n1 - 1) * s1 ** 2 + (n2 - 1) * s2 ** 2) / (n1 + n2 - 2))
        d = (m1 - m2) / sp
        d_name = "Cohen's d（Welch 校正）"
    tcrit = sst.t.ppf(0.975, dfw)
    diff = m1 - m2
    ci = [_r(diff - tcrit * se), _r(diff + tcrit * se)]
    interp = (
        f"两组均值分别为 {m1:.3f} 与 {m2:.3f}，均值差 {diff:.3f}（95%CI {ci[0]}~{ci[1]}）。"
        f"采用{'标准' if equal_var else 'Welch 校正'}独立样本 t 检验，t={res.statistic:.3f}，df={dfw:.1f}，{_p_text(res.pvalue)}。"
        + ("差异具有统计学意义。" if res.pvalue < 0.05 else "差异无统计学意义，不能认为两组总体均值不同。")
        + " 统计学显著不等于临床意义，需结合效应量与专业背景判断。"
    )
    return _pack("independent_t", res.statistic, "t", res.pvalue, df=_r(dfw, 2), ci95=ci,
                 effect={"name": d_name, "value": _r(d)}, n={"group1": n1, "group2": n2},
                 assumptions=check_assumptions("independent_t", df, v), interpretation=interp,
                 details={"mean1": _r(m1), "mean2": _r(m2), "sd1": _r(s1), "sd2": _r(s2),
                          "leveneP": _r(lev.pvalue), "equalVariance": equal_var, "meanDiff": _r(diff)})


def _paired_t(df, v, opts):
    x, y = _paired(df, v)
    d = x - y
    res = sst.ttest_rel(x, y)
    n = len(d)
    md, sd = d.mean(), d.std(ddof=1)
    se = sd / math.sqrt(n)
    tcrit = sst.t.ppf(0.975, n - 1)
    ci = [_r(md - tcrit * se), _r(md + tcrit * se)]
    dz = md / sd if sd > 0 else None
    interp = (
        f"配对差值均值 {md:.3f}（95%CI {ci[0]}~{ci[1]}），配对 t={res.statistic:.3f}，df={n - 1}，{_p_text(res.pvalue)}。"
        + ("配对差异具有统计学意义。" if res.pvalue < 0.05 else "配对差异无统计学意义。")
    )
    return _pack("paired_t", res.statistic, "t", res.pvalue, df=n - 1, ci95=ci,
                 effect={"name": "Cohen's d_z（配对）", "value": _r(dz)}, n={"pairs": n},
                 assumptions=check_assumptions("paired_t", df, v), interpretation=interp,
                 details={"meanDiff": _r(md), "sdDiff": _r(sd)})


def _anova(df, v, opts):
    groups = _multi_groups(df, v)
    f, p = sst.f_oneway(*groups)
    allv = np.concatenate(groups)
    grand = allv.mean()
    ss_between = sum(len(g) * (g.mean() - grand) ** 2 for g in groups)
    ss_total = ((allv - grand) ** 2).sum()
    eta2 = ss_between / ss_total if ss_total > 0 else None
    # Tukey HSD
    tukey_rows = []
    try:
        from statsmodels.stats.multicomp import pairwise_tukeyhsd
        labels = []
        for i, g in enumerate(groups):
            labels += [f"G{i + 1}"] * len(g)
        tk = pairwise_tukeyhsd(allv, labels, alpha=0.05)
        for row in tk._results_table.data[1:]:
            tukey_rows.append({"group1": row[0], "group2": row[1], "meanDiff": _r(row[2]),
                               "pAdj": _r(row[3]), "ciLow": _r(row[4]), "ciHigh": _r(row[5]),
                               "reject": bool(row[6])})
    except Exception:  # noqa: BLE001
        pass
    interp = (
        f"单因素方差分析 F={f:.3f}，{_p_text(p)}，η²={eta2:.3f}（效应量）。"
        + ("至少有两组均值存在统计学差异，需结合事后两两比较定位具体组别。" if p < 0.05 else "各组均值差异无统计学意义。")
    )
    return _pack("anova", f, "F", p, df={"between": len(groups) - 1, "within": len(allv) - len(groups)},
                 effect={"name": "Eta squared η²", "value": _r(eta2)},
                 n={"groups": [len(g) for g in groups]},
                 assumptions=check_assumptions("anova", df, v), interpretation=interp,
                 details={"groupMeans": [_r(g.mean()) for g in groups], "tukey": tukey_rows})


def _chi_square(df, v, opts):
    table = _contingency(df, v)
    chi2, p, dof, expected = sst.chi2_contingency(table)
    n = int(table.values.sum())
    r, c = table.shape
    v_cramer = math.sqrt(chi2 / (n * (min(r, c) - 1))) if min(r, c) > 1 else None
    interp = (
        f"卡方检验 χ²={chi2:.3f}，df={dof}，{_p_text(p)}，Cramér's V={v_cramer:.3f}。"
        + ("两个分类变量存在统计学关联。" if p < 0.05 else "未发现两个分类变量存在统计学关联。")
    )
    return _pack("chi_square", chi2, "χ²", p, df=int(dof),
                 effect={"name": "Cramér's V", "value": _r(v_cramer)}, n={"total": n},
                 assumptions=check_assumptions("chi_square", df, v), interpretation=interp,
                 details={"table": table.astype(int).values.tolist(),
                          "expected": np.round(expected, 2).tolist(),
                          "lowExpectedCells": int((expected < 5).sum())})


def _fisher(df, v, opts):
    table = _contingency(df, v)
    if table.shape != (2, 2):
        raise ValueError("Fisher 精确检验当前仅支持 2×2 列联表，请改用卡方检验或合并类别")
    odds, p = sst.fisher_exact(table.values, alternative="two-sided")
    interp = (
        f"Fisher 精确检验 OR={odds:.3f}，双侧 {_p_text(p)}。"
        + ("两组率/分布差异具有统计学意义。" if p < 0.05 else "差异无统计学意义。")
    )
    return _pack("fisher", odds, "OR", p, effect={"name": "Odds Ratio", "value": _r(odds)},
                 n={"total": int(table.values.sum())},
                 assumptions=check_assumptions("fisher", df, v), interpretation=interp,
                 details={"table": table.astype(int).values.tolist()})


def _mannwhitney(df, v, opts):
    a, b = _two_groups(df, v)
    u, p = sst.mannwhitneyu(a, b, alternative="two-sided", method="auto")
    n1, n2 = len(a), len(b)
    r_rb = 1 - (2 * u) / (n1 * n2)  # rank-biserial（以 U1 计）
    interp = (
        f"Mann-Whitney U={u:.1f}，{_p_text(p)}，秩二列相关 r={r_rb:.3f}。"
        + ("两组分布存在统计学差异（非参数）。" if p < 0.05 else "两组分布差异无统计学意义。")
    )
    return _pack("mannwhitney", u, "U", p, effect={"name": "Rank-biserial r", "value": _r(r_rb)},
                 n={"group1": n1, "group2": n2},
                 assumptions=check_assumptions("mannwhitney", df, v), interpretation=interp,
                 details={"median1": _r(np.median(a)), "median2": _r(np.median(b))})


def _wilcoxon(df, v, opts):
    x, y = _paired(df, v)
    try:
        w, p = sst.wilcoxon(x, y, zero_method="wilcox", alternative="two-sided")
    except ValueError as e:
        raise ValueError("配对差值全为 0，无法进行 Wilcoxon 检验") from e
    n = len(x)
    # 效应量 r = z / sqrt(n)，用正态近似 z
    try:
        z = sst.norm.ppf(p / 2) * (1 if w >= n * (n + 1) / 4 else -1)
        r_eff = abs(z) / math.sqrt(n)
    except Exception:  # noqa: BLE001
        r_eff = None
    interp = (
        f"Wilcoxon 符号秩检验 W={w:.1f}，{_p_text(p)}。"
        + ("配对差异具有统计学意义（非参数）。" if p < 0.05 else "配对差异无统计学意义。")
    )
    return _pack("wilcoxon", w, "W", p, effect={"name": "效应量 r", "value": _r(r_eff)},
                 n={"pairs": n}, assumptions=check_assumptions("wilcoxon", df, v), interpretation=interp,
                 details={"medianDiff": _r(np.median(x - y))})


def _pearson(df, v, opts):
    x, y = _corr(df, v)
    r, p = sst.pearsonr(x, y)
    n = len(x)
    ci = None
    if n > 3 and abs(r) < 1:
        z = math.atanh(r)
        se = 1 / math.sqrt(n - 3)
        zc = sst.norm.ppf(0.975)
        ci = [_r(math.tanh(z - zc * se)), _r(math.tanh(z + zc * se))]
    strength = "极强" if abs(r) >= 0.8 else "强" if abs(r) >= 0.6 else "中等" if abs(r) >= 0.4 else "弱" if abs(r) >= 0.2 else "极弱"
    interp = (
        f"Pearson 相关系数 r={r:.3f}（95%CI {ci[0]}~{ci[1] if ci else 'NA'}），{_p_text(p)}，相关强度{strength}。"
        + ("两变量存在线性相关。" if p < 0.05 else "未发现显著线性相关。")
        + " 相关不等于因果。"
    )
    return _pack("pearson", r, "r", p, ci95=ci, effect={"name": "Pearson r", "value": _r(r)},
                 n={"pairs": n}, assumptions=check_assumptions("pearson", df, v), interpretation=interp,
                 details={})


def _spearman(df, v, opts):
    x, y = _corr(df, v)
    rho, p = sst.spearmanr(x, y)
    n = len(x)
    ci = None
    if n > 10 and abs(rho) < 1:
        z = math.atanh(rho)
        se = 1 / math.sqrt(n - 3)
        zc = sst.norm.ppf(0.975)
        ci = [_r(math.tanh(z - zc * se)), _r(math.tanh(z + zc * se))]
    interp = (
        f"Spearman 秩相关系数 ρ={rho:.3f}，{_p_text(p)}。"
        + ("两变量存在单调相关。" if p < 0.05 else "未发现显著单调相关。")
    )
    return _pack("spearman", rho, "ρ", p, ci95=ci, effect={"name": "Spearman ρ", "value": _r(rho)},
                 n={"pairs": n}, assumptions=check_assumptions("spearman", df, v), interpretation=interp,
                 details={})


_HANDLERS = {
    "independent_t": _independent_t,
    "paired_t": _paired_t,
    "anova": _anova,
    "chi_square": _chi_square,
    "fisher": _fisher,
    "mannwhitney": _mannwhitney,
    "wilcoxon": _wilcoxon,
    "pearson": _pearson,
    "spearman": _spearman,
}


def run_test(payload: dict) -> dict:
    method = payload.get("method")
    variables = payload.get("variables") or {}
    options = payload.get("options") or {}
    if not method:
        raise ValueError("缺少 method")
    df, _meta = resolve_dataframe(payload)

    if method in _HANDLERS:
        return _HANDLERS[method](df, variables, options)
    if method in PHASE2:
        from . import advanced  # 延迟导入，避免循环依赖
        return advanced.run_advanced(method, df, variables, options)
    raise ValueError(f"暂不支持的统计方法：{method}")
