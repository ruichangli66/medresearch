"""
图表数据服务：返回可直接 setOption 的 ECharts 配置（真实数据聚合，不使用模拟数据）。

支持：
- histogram 数值分布直方图
- boxplot 分组箱线图（五数概括 + 离群点）
- scatter 散点图 + 线性拟合线
- bar 分类频数柱状图
- heatmap_corr 数值变量相关系数热力图
- heatmap_table 列联表热力图
"""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from .data_loader import resolve_dataframe
from .inferential import _numeric_series, _two_groups, _contingency

PALETTE = ["#2fb8a6", "#6fa8c9", "#d9932b", "#d96557", "#8e7cc3", "#3fa97a", "#e08e79"]
TEXT = "#556763"
GRID = "#e4eeeb"


def _base(title: str, **extra) -> dict:
    opt = {
        "color": PALETTE,
        "title": {"text": title, "left": "center", "textStyle": {"color": "#1e2d2a", "fontSize": 15}},
        "tooltip": {"trigger": "axis"},
        "grid": {"left": 56, "right": 28, "top": 56, "bottom": 48, "containLabel": True},
        "textStyle": {"color": TEXT, "fontFamily": "Microsoft YaHei, PingFang SC, sans-serif"},
    }
    opt.update(extra)
    return opt


def _histogram(df: pd.DataFrame, v: dict) -> dict:
    col = v.get("valueColumn")
    if not col:
        raise ValueError("直方图需要 valueColumn")
    nums = _numeric_series(df, col).dropna().to_numpy(float)
    if len(nums) < 2:
        raise ValueError("有效数值不足，无法绘制直方图")
    bins = int(v.get("bins") or 15)
    counts, edges = np.histogram(nums, bins=bins)
    cats = [f"{edges[i]:.2f}~{edges[i + 1]:.2f}" for i in range(len(counts))]
    return _base(
        f"{col} 分布直方图",
        xAxis={"type": "category", "data": cats, "axisLabel": {"rotate": 35, "color": TEXT}},
        yAxis={"type": "value", "name": "频数", "splitLine": {"lineStyle": {"color": GRID}}},
        series=[{"name": "频数", "type": "bar", "data": [int(c) for c in counts],
                 "itemStyle": {"color": "#2fb8a6", "borderRadius": [4, 4, 0, 0]}, "barCategoryGap": "8%"}],
    )


def _boxplot(df: pd.DataFrame, v: dict) -> dict:
    gcol, vcol = v.get("groupColumn"), v.get("valueColumn")
    if not gcol or not vcol:
        raise ValueError("箱线图需要 groupColumn 与 valueColumn")
    s = _numeric_series(df, vcol)
    groups = []
    names = []
    outliers = []
    for key, idx in df.groupby(gcol).groups.items():
        arr = s.loc[idx].dropna().to_numpy(float)
        if len(arr) < 2:
            continue
        q1, med, q3 = np.percentile(arr, [25, 50, 75])
        iqr = q3 - q1
        lo, hi = q1 - 1.5 * iqr, q3 + 1.5 * iqr
        inner = arr[(arr >= lo) & (arr <= hi)]
        outs = arr[(arr < lo) | (arr > hi)]
        groups.append([round(float(np.min(inner)), 4), round(float(q1), 4), round(float(med), 4),
                       round(float(q3), 4), round(float(np.max(inner)), 4)])
        names.append(str(key))
        group_index = names.index(str(key))
        outliers.extend([[group_index, round(float(x), 4)] for x in outs])
    if not groups:
        raise ValueError("没有可绘制的分组数据")
    return _base(
        f"{vcol} 按 {gcol} 分组箱线图",
        tooltip={"trigger": "item"},
        xAxis={"type": "category", "data": names, "axisLabel": {"color": TEXT}},
        yAxis={"type": "value", "name": vcol, "splitLine": {"lineStyle": {"color": GRID}}},
        series=[
            {"name": "箱线图", "type": "boxplot", "data": groups,
             "itemStyle": {"color": "#e3f5f1", "borderColor": "#2fb8a6"}},
            {"name": "离群点", "type": "scatter", "data": outliers, "symbolSize": 7,
             "itemStyle": {"color": "#d96557"}},
        ],
    )


def _scatter(df: pd.DataFrame, v: dict) -> dict:
    xc, yc = v.get("xColumn"), v.get("yColumn")
    if not xc or not yc:
        raise ValueError("散点图需要 xColumn 与 yColumn")
    sub = pd.DataFrame({"x": _numeric_series(df, xc), "y": _numeric_series(df, yc)}).dropna()
    if len(sub) < 2:
        raise ValueError("有效点不足")
    points = [[round(float(r.x), 4), round(float(r.y), 4)] for r in sub.itertuples()]
    # 线性拟合线
    coef = np.polyfit(sub["x"], sub["y"], 1)
    xs = np.linspace(sub["x"].min(), sub["x"].max(), 50)
    line = [[round(float(x), 4), round(float(coef[0] * x + coef[1]), 4)] for x in xs]
    return _base(
        f"{xc} vs {yc} 散点图",
        tooltip={"trigger": "item"},
        xAxis={"type": "value", "name": xc, "splitLine": {"lineStyle": {"color": GRID}}},
        yAxis={"type": "value", "name": yc, "splitLine": {"lineStyle": {"color": GRID}}},
        series=[
            {"name": "样本", "type": "scatter", "data": points, "symbolSize": 9,
             "itemStyle": {"color": "#2fb8a6", "opacity": 0.75}},
            {"name": "线性拟合", "type": "line", "data": line, "showSymbol": False,
             "lineStyle": {"color": "#d96557", "width": 2}},
        ],
    )


def _bar(df: pd.DataFrame, v: dict) -> dict:
    col = v.get("column")
    if not col:
        raise ValueError("柱状图需要 column")
    vc = df[col].dropna().astype(str).value_counts().head(20)
    return _base(
        f"{col} 频数分布",
        xAxis={"type": "category", "data": [str(k) for k in vc.index], "axisLabel": {"rotate": 30, "color": TEXT}},
        yAxis={"type": "value", "name": "频数", "splitLine": {"lineStyle": {"color": GRID}}},
        series=[{"name": "频数", "type": "bar", "data": [int(x) for x in vc.values],
                 "itemStyle": {"color": "#6fa8c9", "borderRadius": [4, 4, 0, 0]}}],
    )


def _heatmap_corr(df: pd.DataFrame, v: dict) -> dict:
    cols = v.get("columns") or [c for c in df.columns if pd.api.types.is_numeric_dtype(df[c])]
    cols = [c for c in cols if c in df.columns]
    if len(cols) < 2:
        raise ValueError("相关热力图至少需要两个数值列")
    corr = df[cols].apply(pd.to_numeric, errors="coerce").corr()
    data = [[i, j, round(float(corr.iloc[i, j]), 3)] for i in range(len(cols)) for j in range(len(cols))]
    return _base(
        "数值变量相关系数热力图",
        tooltip={"position": "top"},
        grid={"left": 80, "right": 20, "top": 60, "bottom": 70},
        xAxis={"type": "category", "data": cols, "axisLabel": {"rotate": 30, "color": TEXT}},
        yAxis={"type": "category", "data": cols, "axisLabel": {"color": TEXT}},
        visualMap={"min": -1, "max": 1, "calculable": True, "orient": "horizontal", "left": "center", "bottom": 0,
                   "inRange": {"color": ["#6fa8c9", "#ffffff", "#2fb8a6"]}},
        series=[{"name": "相关系数", "type": "heatmap", "data": data,
                 "label": {"show": True, "color": "#1e2d2a", "fontSize": 10},
                 "itemStyle": {"borderColor": "#fff", "borderWidth": 1}}],
    )


def _heatmap_table(df: pd.DataFrame, v: dict) -> dict:
    table = _contingency(df, v)
    rows = [str(x) for x in table.index]
    cols = [str(x) for x in table.columns]
    data = [[i, j, int(table.iloc[i, j])] for i in range(len(rows)) for j in range(len(cols))]
    return _base(
        "列联表热力图",
        tooltip={"position": "top"},
        grid={"left": 80, "right": 20, "top": 60, "bottom": 70},
        xAxis={"type": "category", "data": cols, "axisLabel": {"color": TEXT}},
        yAxis={"type": "category", "data": rows, "axisLabel": {"color": TEXT}},
        visualMap={"min": 0, "max": int(table.values.max()), "calculable": True, "orient": "horizontal",
                   "left": "center", "bottom": 0, "inRange": {"color": ["#e3f5f1", "#2fb8a6"]}},
        series=[{"name": "频数", "type": "heatmap", "data": data,
                 "label": {"show": True, "color": "#1e2d2a"},
                 "itemStyle": {"borderColor": "#fff", "borderWidth": 1}}],
    )


_BUILDERS = {
    "histogram": _histogram,
    "boxplot": _boxplot,
    "scatter": _scatter,
    "bar": _bar,
    "heatmap_corr": _heatmap_corr,
    "heatmap_table": _heatmap_table,
}


def build_option(payload: dict) -> dict:
    chart_type = payload.get("chartType")
    variables = payload.get("variables") or {}
    if chart_type not in _BUILDERS:
        raise ValueError(f"不支持的图表类型：{chart_type}")
    df, _meta = resolve_dataframe(payload)
    option = _BUILDERS[chart_type](df, variables)
    return {"chartType": chart_type, "option": option}
