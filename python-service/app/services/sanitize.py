"""HTTP 出口统一清洗：把 numpy/pandas 标量、ndarray、NaN/Inf 递归转为 JSON 原生类型。

统计服务内部大量使用 numpy/scipy/pandas，返回值可能混入 np.bool_ / np.float64 等，
FastAPI 默认的 jsonable_encoder 无法序列化 numpy 标量（会抛 TypeError，表现为 500）。
所有路由在 return 前用 sanitize() 包裹，保证响应一定能被标准 JSON 序列化。
"""
from __future__ import annotations

import math
from typing import Any

import numpy as np
import pandas as pd


def sanitize(obj: Any) -> Any:
	if obj is None:
		return None
	# Python 原生 bool 必须先于 int 判定（bool 是 int 子类）
	if isinstance(obj, bool):
		return obj
	if isinstance(obj, np.bool_):
		return bool(obj)
	if isinstance(obj, np.integer):
		return int(obj)
	if isinstance(obj, np.floating):
		f = float(obj)
		return f if math.isfinite(f) else None
	if isinstance(obj, float):
		return obj if math.isfinite(obj) else None
	if isinstance(obj, np.ndarray):
		return [sanitize(v) for v in obj.tolist()]
	if isinstance(obj, pd.Timestamp):
		return obj.isoformat()
	if isinstance(obj, dict):
		return {str(k): sanitize(v) for k, v in obj.items()}
	if isinstance(obj, (list, tuple, set)):
		return [sanitize(v) for v in obj]
	# 其余 numpy 标量（如 np.str_ 通常已是 str 子类）兜底
	if type(obj).__module__.startswith("numpy"):
		try:
			return sanitize(obj.item())
		except Exception:
			return str(obj)
	return obj
