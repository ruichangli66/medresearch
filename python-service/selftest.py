"""
统计引擎自测（开发验证用，非业务功能）。

用构造的已知数据跑通全部 14 个方法，验证：
1. 模块可导入、无语法/依赖问题；
2. 关键统计量方向正确（如完全正相关 r≈1、明显组间差异 p<0.05）。
运行：python selftest.py
"""
import sys
import numpy as np
import pandas as pd

from app.services.inferential import run_test, check_assumptions
from app.services.visualization import build_option
from app.services.quality import build_quality_report
from app.services.descriptive import describe

rng = np.random.default_rng(20261213)
ok = 0
fail = 0


def check(name, cond, extra=""):
    global ok, fail
    if cond:
        ok += 1
        print(f"[PASS] {name} {extra}")
    else:
        fail += 1
        print(f"[FAIL] {name} {extra}")


def make_df():
    n = 60
    group = np.array(["A"] * 30 + ["B"] * 30)
    value = np.concatenate([rng.normal(10, 2, 30), rng.normal(13, 2, 30)])
    x = rng.normal(50, 10, n)
    y = 2.0 * x + rng.normal(0, 3, n)
    cat1 = rng.choice(["男", "女"], n)
    cat2 = rng.choice(["阳性", "阴性"], n)
    duration = rng.exponential(12, n)
    event = rng.integers(0, 2, n)
    score = rng.uniform(0, 1, n)
    outcome = (score > 0.5).astype(int)
    return pd.DataFrame({
        "group": group, "value": value, "x": x, "y": y,
        "cat1": cat1, "cat2": cat2, "duration": duration, "event": event,
        "score": score, "outcome": outcome,
    })


df = make_df()
payload_data = {"columns": list(df.columns), "rows": df.where(pd.notna(df), None).to_dict("records")}

# 1. 独立 t
r = run_test({"method": "independent_t", "data": payload_data,
              "variables": {"groupColumn": "group", "valueColumn": "value", "group1": "A", "group2": "B"}})
check("independent_t 显著", r["pValue"] < 0.05, f"p={r['pValue']}")

# 2. 配对 t
r = run_test({"method": "paired_t", "data": payload_data,
              "variables": {"xColumn": "x", "yColumn": "y"}})
check("paired_t 可计算", r["statistic"] is not None, f"t={r['statistic']}")

# 3. ANOVA
r = run_test({"method": "anova", "data": payload_data,
              "variables": {"groupColumn": "group", "valueColumn": "value"}})
check("anova 显著", r["pValue"] < 0.05, f"p={r['pValue']}")

# 4. 卡方（构造强关联）
ct = pd.DataFrame({"r": ["a"] * 40 + ["b"] * 10, "c": ["x"] * 20 + ["y"] * 20 + ["x"] * 5 + ["y"] * 5})
ct_data = {"columns": list(ct.columns), "rows": ct.to_dict("records")}
r = run_test({"method": "chi_square", "data": ct_data,
              "variables": {"rowColumn": "r", "colColumn": "c"}})
check("chi_square 可计算", r["statistic"] is not None, f"chi2={r['statistic']}")

# 5. Fisher
r = run_test({"method": "fisher", "data": ct_data,
              "variables": {"rowColumn": "r", "colColumn": "c"}})
check("fisher 可计算", r["pValue"] is not None, f"p={r['pValue']}")

# 6. Mann-Whitney
r = run_test({"method": "mannwhitney", "data": payload_data,
              "variables": {"groupColumn": "group", "valueColumn": "value", "group1": "A", "group2": "B"}})
check("mannwhitney 显著", r["pValue"] < 0.05, f"p={r['pValue']}")

# 7. Wilcoxon
r = run_test({"method": "wilcoxon", "data": payload_data,
              "variables": {"xColumn": "x", "yColumn": "y"}})
check("wilcoxon 可计算", r["statistic"] is not None, f"W={r['statistic']}")

# 8. Pearson（y=2x+噪声，应强正相关）
r = run_test({"method": "pearson", "data": payload_data,
              "variables": {"xColumn": "x", "yColumn": "y"}})
check("pearson 强正相关", r["statistic"] > 0.8, f"r={r['statistic']}")

# 9. Spearman
r = run_test({"method": "spearman", "data": payload_data,
              "variables": {"xColumn": "x", "yColumn": "y"}})
check("spearman 强正相关", r["statistic"] > 0.8, f"rho={r['statistic']}")

# 10. 线性回归
r = run_test({"method": "linear_regression", "data": payload_data,
              "variables": {"outcomeColumn": "y", "predictorColumns": ["x"]}})
check("linear_regression R²>0.8", r["effectSize"]["value"] > 0.8, f"R2={r['effectSize']['value']}")

# 11. Logistic
r = run_test({"method": "logistic_regression", "data": payload_data,
              "variables": {"outcomeColumn": "outcome", "predictorColumns": ["score"]}})
check("logistic_regression 可计算", r["statistic"] is not None, f"LR={r['statistic']}")

# 12. Cox
r = run_test({"method": "cox_regression", "data": payload_data,
              "variables": {"durationColumn": "duration", "eventColumn": "event", "predictorColumns": ["x"]}})
check("cox_regression 可计算", r["effectSize"] is not None, f"C={r['effectSize']['value']}")

# 13. KM
r = run_test({"method": "kaplan_meier", "data": payload_data,
              "variables": {"durationColumn": "duration", "eventColumn": "event", "groupColumn": "group"}})
check("kaplan_meier 可计算", len(r["details"]["curves"]) == 2, f"curves={len(r['details']['curves'])}")

# 14. ROC
r = run_test({"method": "roc_auc", "data": payload_data,
              "variables": {"outcomeColumn": "outcome", "scoreColumn": "score"}})
check("roc_auc 可计算", 0.5 <= r["statistic"] <= 1.0, f"AUC={r['statistic']}")

# 前提检查
a = check_assumptions("independent_t", df, {"groupColumn": "group", "valueColumn": "value"})
check("assumptions 返回", len(a["checks"]) >= 3)

# 质量报告
q = build_quality_report(df)
check("quality score 0-100", 0 <= q["score"] <= 100, f"score={q['score']}")

# 描述统计
d = describe(df, ["value", "x"])
check("describe 数值列", "value" in d["numeric"] and "mean" in d["numeric"]["value"])

# 图表
for ct in ["histogram", "boxplot", "scatter", "bar", "heatmap_corr"]:
    v = {"valueColumn": "value", "groupColumn": "group", "xColumn": "x", "yColumn": "y", "column": "group"}
    opt = build_option({"chartType": ct, "data": payload_data, "variables": v})
    check(f"chart {ct}", "series" in opt["option"])

print(f"\n==== {ok} passed, {fail} failed ====")
sys.exit(1 if fail else 0)
