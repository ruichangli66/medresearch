"""
第二阶段高级统计（真实计算）：
- 线性回归（statsmodels OLS）
- Logistic 回归（statsmodels Logit，输出 OR 与 95%CI）
- Cox 比例风险回归（lifelines）
- Kaplan-Meier 生存分析 + 多组 log-rank（lifelines）
- ROC 曲线与 AUC（sklearn + bootstrap 95%CI + Youden 阈值）
"""
from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd

from .inferential import _pack, _r, _numeric_series


def _exp_safe(x: float) -> float:
    """math.exp 溢出保护：超出 float 范围时返回 inf，随后由 _r 转为 None，保证结果可 JSON 序列化。"""
    try:
        return math.exp(float(x))
    except (OverflowError, ValueError, TypeError):
        return float("inf")


def _predictor_matrix(df: pd.DataFrame, predictors: list[str]) -> pd.DataFrame:
    if not predictors:
        raise ValueError("回归分析需要 predictorColumns（至少一个自变量）")
    missing = [c for c in predictors if c not in df.columns]
    if missing:
        raise ValueError(f"自变量列不存在：{missing}")
    X = df[predictors].apply(pd.to_numeric, errors="coerce")
    return X


def _binary_outcome(series: pd.Series, positive_class: Any = None) -> tuple[pd.Series, str]:
    """把二分类结局转为 0/1，返回 (y, 阳性类别标签)。"""
    if positive_class is not None:
        y = (series.astype(str) == str(positive_class)).astype(int)
        return y, str(positive_class)
    num = pd.to_numeric(series, errors="coerce")
    uniq = set(num.dropna().unique().tolist())
    if uniq <= {0, 1}:
        return num.astype(int), "1"
    cats = sorted(series.dropna().astype(str).unique().tolist())
    if len(cats) != 2:
        raise ValueError(f"结局列必须是二分类，当前有 {len(cats)} 个类别：{cats[:6]}")
    positive = cats[1]  # 排序后第二个作为阳性（如 存活/死亡 -> 死亡；0/1 已在上面处理）
    return (series.astype(str) == positive).astype(int), positive


def _event_indicator(series: pd.Series, event_value: Any = None) -> pd.Series:
    if event_value is not None:
        return (series.astype(str) == str(event_value)).astype(int)
    num = pd.to_numeric(series, errors="coerce")
    if set(num.dropna().unique().tolist()) <= {0, 1}:
        return num.astype(int)
    cats = sorted(series.dropna().astype(str).unique().tolist())
    if len(cats) == 2:
        # 约定：排序后第二个为事件（如 删失/死亡 -> 死亡）
        return (series.astype(str) == cats[1]).astype(int)
    raise ValueError("事件列需为 0/1，或通过 eventValue 指定事件取值")


# ---------------- 线性回归 ----------------

def linear_regression(df: pd.DataFrame, v: dict, opts: dict) -> dict:
    import statsmodels.api as sm

    outcome = v.get("outcomeColumn")
    predictors = v.get("predictorColumns") or []
    if not outcome:
        raise ValueError("线性回归需要 outcomeColumn")
    y = _numeric_series(df, outcome)
    X = _predictor_matrix(df, predictors)
    data = pd.concat([y.rename("__y"), X], axis=1).dropna()
    if len(data) <= len(predictors) + 2:
        raise ValueError("有效样本量不足，无法估计回归模型（样本数需大于自变量数+2）")
    yv = data["__y"]
    Xd = sm.add_constant(data[predictors])
    model = sm.OLS(yv, Xd).fit()

    coef_table = []
    for name in model.params.index:
        coef_table.append({
            "term": name,
            "coef": _r(model.params[name]),
            "se": _r(model.bse[name]),
            "t": _r(model.tvalues[name]),
            "p": _r(model.pvalues[name]),
            "ciLow": _r(model.conf_int().loc[name, 0]),
            "ciHigh": _r(model.conf_int().loc[name, 1]),
        })
    interp = (
        f"线性回归 R²={model.rsquared:.3f}（调整 R²={model.rsquared_adj:.3f}），"
        f"模型整体 F={model.fvalue:.3f}，{('P<0.001' if model.f_pvalue < 0.001 else f'P={model.f_pvalue:.4f}')}，"
        f"n={int(model.nobs)}。"
        + "系数表中 P<0.05 的自变量具有统计学意义；请同时检查残差正态性、异方差与多重共线性（VIF）。"
    )
    return _pack("linear_regression", model.fvalue, "F", model.f_pvalue,
                 df={"model": int(model.df_model), "residual": int(model.df_resid)},
                 effect={"name": "R²", "value": _r(model.rsquared)},
                 n={"n": int(model.nobs)}, interpretation=interp,
                 details={"coefficients": coef_table, "r2": _r(model.rsquared),
                          "adjR2": _r(model.rsquared_adj), "aic": _r(model.aic),
                          "bic": _r(model.bic), "rmse": _r(math.sqrt(model.mse_resid))})


# ---------------- Logistic 回归 ----------------

def logistic_regression(df: pd.DataFrame, v: dict, opts: dict) -> dict:
    import statsmodels.api as sm

    outcome = v.get("outcomeColumn")
    predictors = v.get("predictorColumns") or []
    if not outcome:
        raise ValueError("Logistic 回归需要 outcomeColumn")
    y, positive = _binary_outcome(df[outcome], v.get("positiveClass"))
    X = _predictor_matrix(df, predictors)
    data = pd.concat([y.rename("__y"), X], axis=1).dropna()
    if data["__y"].nunique() < 2:
        raise ValueError("结局在有效样本中只有一个类别，无法拟合 Logistic 回归")
    if len(data) <= len(predictors) + 2:
        raise ValueError("有效样本量不足（事件数/变量数建议 ≥10，即 EPV 原则）")
    yv = data["__y"].astype(int)
    Xd = sm.add_constant(data[predictors])
    model = sm.Logit(yv, Xd).fit(disp=0)

    ci = model.conf_int()
    coef_table = []
    for name in model.params.index:
        coef_table.append({
            "term": name,
            "coef": _r(model.params[name]),
            "or": _r(_exp_safe(model.params[name])),
            "orCiLow": _r(_exp_safe(ci.loc[name, 0])),
            "orCiHigh": _r(_exp_safe(ci.loc[name, 1])),
            "se": _r(model.bse[name]),
            "z": _r(model.tvalues[name]),
            "p": _r(model.pvalues[name]),
        })
    pred = model.predict(Xd)
    pred_class = (pred >= 0.5).astype(int)
    accuracy = float((pred_class == yv).mean())
    tp = int(((pred_class == 1) & (yv == 1)).sum())
    tn = int(((pred_class == 0) & (yv == 0)).sum())
    fp = int(((pred_class == 1) & (yv == 0)).sum())
    fn = int(((pred_class == 0) & (yv == 1)).sum())

    # 完全分离 / 系数异常大时，OR 置信区间会趋于无穷（已记为 null），给出诚实的稳健性提示
    unbounded = any(c["orCiHigh"] is None or c["orCiLow"] is None for c in coef_table)
    huge_coef = any(abs(float(model.params[name])) > 20 for name in model.params.index)
    caution = ""
    if unbounded or huge_coef:
        caution = (
            " 注意：部分 OR 或其 95%CI 趋于无穷（对应字段记为 null），通常提示存在完全分离"
            "（某自变量可近乎完美地区分结局）或样本量/事件数不足，系数估计不稳定；"
            "建议增大样本、检查数据录入，或采用 Firth 惩罚 Logistic 回归后再下结论。"
        )

    interp = (
        f"Logistic 回归（阳性结局：{positive}）McFadden 伪 R²={model.prsquared:.3f}，"
        f"AIC={model.aic:.1f}，n={int(model.nobs)}，样本内准确率 {accuracy * 100:.1f}%。"
        "OR>1 表示该变量每增加一个单位，阳性结局 odds 升高；OR<1 为保护因素；OR 的 95%CI 不包含 1 时 P<0.05。"
        "需关注 EPV（每变量事件数）、多重共线性与外部验证，样本内准确率不代表泛化能力。"
        + caution
    )
    return _pack("logistic_regression", model.llr, "LR χ²", model.llr_pvalue,
                 effect={"name": "McFadden R²", "value": _r(model.prsquared)},
                 n={"n": int(model.nobs), "events": int(yv.sum()), "positiveClass": positive},
                 interpretation=interp,
                 details={"coefficients": coef_table, "aic": _r(model.aic),
                          "accuracy": _r(accuracy), "confusionMatrix": {"tp": tp, "tn": tn, "fp": fp, "fn": fn}})


# ---------------- Cox 回归 ----------------

def cox_regression(df: pd.DataFrame, v: dict, opts: dict) -> dict:
    from lifelines import CoxPHFitter

    duration_col = v.get("durationColumn")
    event_col = v.get("eventColumn")
    predictors = v.get("predictorColumns") or []
    if not duration_col or not event_col:
        raise ValueError("Cox 回归需要 durationColumn 与 eventColumn")
    duration = _numeric_series(df, duration_col)
    event = _event_indicator(df[event_col], v.get("eventValue"))
    X = _predictor_matrix(df, predictors)
    data = pd.concat([duration.rename("__t"), event.rename("__e"), X], axis=1).dropna()
    data = data[data["__t"] > 0]
    if data["__e"].sum() < len(predictors) + 2:
        raise ValueError("事件数过少，无法稳定估计 Cox 模型（建议事件数 ≥ 变量数×10）")

    cph = CoxPHFitter()
    cph.fit(data, duration_col="__t", event_col="__e")
    summary = cph.summary
    coef_table = []
    for name in summary.index:
        row = summary.loc[name]
        coef_table.append({
            "term": name,
            "coef": _r(row.get("coef")),
            "hr": _r(row.get("exp(coef)")),
            "hrCiLow": _r(row.get("exp(coef) lower 95%")),
            "hrCiHigh": _r(row.get("exp(coef) upper 95%")),
            "se": _r(row.get("se(coef)")),
            "p": _r(row.get("p")),
        })
    interp = (
        f"Cox 比例风险回归 C-index={cph.concordance_index_:.3f}，n={len(data)}，事件数={int(data['__e'].sum())}。"
        "HR>1 表示该变量增加时风险升高，HR<1 为保护因素；95%CI 不包含 1 时 P<0.05。"
        "使用前需检验比例风险（PH）假设（Schoenfeld 残差）。"
    )
    return _pack("cox_regression", cph.log_likelihood_, "logLik", None,
                 effect={"name": "C-index", "value": _r(cph.concordance_index_)},
                 n={"n": len(data), "events": int(data["__e"].sum())},
                 interpretation=interp, details={"coefficients": coef_table})


# ---------------- Kaplan-Meier ----------------

def kaplan_meier(df: pd.DataFrame, v: dict, opts: dict) -> dict:
    from lifelines import KaplanMeierFitter
    from lifelines.statistics import multivariate_logrank_test

    duration_col = v.get("durationColumn")
    event_col = v.get("eventColumn")
    group_col = v.get("groupColumn")
    if not duration_col or not event_col:
        raise ValueError("KM 分析需要 durationColumn 与 eventColumn")
    duration = _numeric_series(df, duration_col)
    event = _event_indicator(df[event_col], v.get("eventValue"))
    base = pd.DataFrame({"t": duration, "e": event})
    if group_col:
        base["g"] = df[group_col].astype(str)
    base = base.dropna(subset=["t", "e"])
    base = base[base["t"] > 0]

    curves = []
    kmf = KaplanMeierFitter()
    if group_col:
        groups = sorted(base["g"].unique().tolist())
        for g in groups:
            sub = base[base["g"] == g]
            kmf.fit(sub["t"], sub["e"], label=str(g))
            curves.append(_km_curve(kmf, str(g), len(sub), int(sub["e"].sum())))
        lr = multivariate_logrank_test(base["t"], base["g"], base["e"])
        logrank = {"testStatistic": _r(lr.test_statistic), "pValue": _r(lr.p_value),
                   "df": int(len(groups) - 1)}
        interp = (
            f"Kaplan-Meier 多组比较 log-rank χ²={lr.test_statistic:.3f}，df={len(groups) - 1}，"
            f"{('P<0.001' if lr.p_value < 0.001 else f'P={lr.p_value:.4f}')}。"
            + ("各组生存曲线差异具有统计学意义。" if lr.p_value < 0.05 else "各组生存曲线差异无统计学意义。")
        )
    else:
        kmf.fit(base["t"], base["e"], label="整体")
        curves.append(_km_curve(kmf, "整体", len(base), int(base["e"].sum())))
        logrank = None
        interp = "Kaplan-Meier 生存曲线已生成，可查看中位生存时间与各时间点生存率。"

    return _pack("kaplan_meier", logrank["testStatistic"] if logrank else None,
                 "log-rank χ²" if logrank else "KM", logrank["pValue"] if logrank else None,
                 df=logrank["df"] if logrank else None,
                 n={"n": len(base), "events": int(base["e"].sum())},
                 interpretation=interp, details={"curves": curves, "logrank": logrank})


def _km_curve(kmf, label: str, n: int, events: int) -> dict:
    sf = kmf.survival_function_
    times = [_r(t) for t in sf.index.tolist()]
    surv = [_r(x) for x in sf.iloc[:, 0].tolist()]
    median = kmf.median_survival_time_
    median = None if (isinstance(median, float) and math.isinf(median)) else _r(median)
    return {"group": label, "n": n, "events": events, "medianSurvivalTime": median,
            "times": times, "survival": surv}


# ---------------- ROC / AUC ----------------

def roc_auc(df: pd.DataFrame, v: dict, opts: dict) -> dict:
    from sklearn.metrics import roc_auc_score, roc_curve

    outcome = v.get("outcomeColumn")
    score_col = v.get("scoreColumn")
    if not outcome or not score_col:
        raise ValueError("ROC 分析需要 outcomeColumn 与 scoreColumn（预测概率/评分）")
    y, positive = _binary_outcome(df[outcome], v.get("positiveClass"))
    score = _numeric_series(df, score_col)
    data = pd.concat([y.rename("__y"), score.rename("__s")], axis=1).dropna()
    if data["__y"].nunique() < 2:
        raise ValueError("结局只有一个类别，无法绘制 ROC")
    yv = data["__y"].astype(int).to_numpy()
    sv = data["__s"].to_numpy(float)

    auc = float(roc_auc_score(yv, sv))
    fpr, tpr, thresholds = roc_curve(yv, sv)
    # bootstrap 95% CI
    rng = np.random.default_rng(42)
    boot = []
    n = len(yv)
    for _ in range(1000):
        idx = rng.integers(0, n, n)
        if len(np.unique(yv[idx])) < 2:
            continue
        boot.append(float(roc_auc_score(yv[idx], sv[idx])))
    ci = [_r(np.percentile(boot, 2.5)), _r(np.percentile(boot, 97.5))] if boot else None

    # Youden 最佳阈值
    j = tpr - fpr
    best = int(np.argmax(j))
    best_threshold = _r(thresholds[best]) if best < len(thresholds) else None
    sensitivity = _r(tpr[best])
    specificity = _r(1 - fpr[best])

    interp = (
        f"ROC 曲线 AUC={auc:.3f}（bootstrap 95%CI {ci[0]}~{ci[1]}）。"
        f"按 Youden 指数最佳阈值 {best_threshold}，灵敏度 {sensitivity}、特异度 {specificity}。"
        "AUC 0.5 接近随机，0.7-0.8 中等，0.8-0.9 良好，>0.9 优秀（仅为经验参考）；"
        "AUC 反映区分度，不代表校准度，临床应用还需校准曲线与外部验证。"
    )
    return _pack("roc_auc", auc, "AUC", None, ci95=ci,
                 effect={"name": "AUC", "value": _r(auc)},
                 n={"n": n, "positive": int(yv.sum()), "positiveClass": positive},
                 interpretation=interp,
                 details={"fpr": [_r(x) for x in fpr.tolist()],
                          "tpr": [_r(x) for x in tpr.tolist()],
                          "thresholds": [_r(x) for x in thresholds.tolist()],
                          "bestThreshold": best_threshold,
                          "sensitivity": sensitivity, "specificity": specificity})


def run_advanced(method: str, df: pd.DataFrame, v: dict, opts: dict) -> dict:
    table = {
        "linear_regression": linear_regression,
        "logistic_regression": logistic_regression,
        "cox_regression": cox_regression,
        "kaplan_meier": kaplan_meier,
        "roc_auc": roc_auc,
    }
    return table[method](df, v, opts)
