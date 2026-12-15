"""
数据加载与本地持久化。

- 支持 CSV（自动尝试 utf-8 / gbk）、XLSX、XLS；
- 统一转为 records（list[dict]）+ 列名，NaN/Inf 转为 None（合法 JSON）；
- 解析结果落盘到 data/datasets/{datasetId}.json，后续按 datasetId 读取；
- 也支持请求体直接携带 data（rows/columns），无需先上传。
"""
from __future__ import annotations

import json
import math
import time
import uuid
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from ..config import DATA_DIR


def _to_native(value: Any) -> Any:
    """把 numpy / pandas 标量转为 JSON 可序列化的原生类型，NaN/Inf -> None。"""
    if value is None:
        return None
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, (np.floating,)):
        f = float(value)
        return f if math.isfinite(f) else None
    if isinstance(value, (np.bool_,)):
        return bool(value)
    if isinstance(value, (pd.Timestamp,)):
        return value.isoformat()
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, (np.ndarray,)):
        return [_to_native(v) for v in value.tolist()]
    return value


def dataframe_to_records(df: pd.DataFrame) -> tuple[list[str], list[dict]]:
    """DataFrame -> (columns, rows)，并清洗非法浮点。"""
    # 列名统一为字符串、去首尾空白
    df = df.copy()
    df.columns = [str(c).strip() for c in df.columns]
    # 丢弃全空列名
    df = df.loc[:, [c for c in df.columns if c != "" and not c.startswith("Unnamed:") or True]]
    records = df.to_dict(orient="records")
    rows = [{k: _to_native(v) for k, v in row.items()} for row in records]
    return list(df.columns), rows


def read_file_to_dataframe(filename: str, content: bytes) -> pd.DataFrame:
    """根据扩展名解析上传文件为 DataFrame。"""
    name = (filename or "").lower()
    if name.endswith(".csv") or name.endswith(".txt"):
        last_err = None
        for enc in ("utf-8-sig", "utf-8", "gbk", "gb18030"):
            try:
                return pd.read_csv(
                    __import__("io").BytesIO(content),
                    encoding=enc,
                    dtype=str,
                    keep_default_na=False,
                )
            except UnicodeDecodeError as e:
                last_err = e
        # 最后兜底：让 pandas 自行推断
        return pd.read_csv(__import__("io").BytesIO(content), dtype=str, keep_default_na=False)
    if name.endswith(".xlsx"):
        return pd.read_excel(__import__("io").BytesIO(content), engine="openpyxl", dtype=str)
    if name.endswith(".xls"):
        return pd.read_excel(__import__("io").BytesIO(content), engine="xlrd", dtype=str)
    # 未知扩展名：尝试按 CSV 解析
    try:
        return pd.read_csv(__import__("io").BytesIO(content), dtype=str, keep_default_na=False)
    except Exception as e:  # noqa: BLE001
        raise ValueError(f"不支持的文件格式：{filename}（仅支持 CSV/XLSX/XLS）") from e


def _dataset_path(dataset_id: str) -> Path:
    # 防路径穿越
    safe = "".join(ch for ch in str(dataset_id) if ch.isalnum() or ch in "_-")
    return DATA_DIR / f"{safe}.json"


def save_dataset(filename: str, content: bytes) -> dict:
    """解析上传文件并落盘，返回数据集元信息（不含完整 rows 也可，这里保留以便统计）。"""
    df = read_file_to_dataframe(filename, content)
    columns, rows = dataframe_to_records(df)
    if not columns:
        raise ValueError("未解析到有效列：请确认第一行为列名")
    if not rows:
        raise ValueError("未解析到有效数据行：请确认至少包含一行数据")

    dataset_id = f"ds_{int(time.time() * 1000)}_{uuid.uuid4().hex[:8]}"
    payload = {
        "datasetId": dataset_id,
        "fileName": filename,
        "columns": columns,
        "rows": rows,
        "rowCount": len(rows),
        "columnCount": len(columns),
        "uploadedAt": int(time.time() * 1000),
    }
    _dataset_path(dataset_id).write_text(
        json.dumps(payload, ensure_ascii=False, allow_nan=False), encoding="utf-8"
    )
    return payload


def load_dataset(dataset_id: str) -> dict:
    """按 datasetId 读取已落盘数据集。"""
    path = _dataset_path(dataset_id)
    if not path.exists():
        raise KeyError(f"数据集不存在或已过期：{dataset_id}（本地服务重启后数据仍保留，若被清理请重新上传）")
    return json.loads(path.read_text(encoding="utf-8"))


def dataset_to_dataframe(dataset: dict) -> pd.DataFrame:
    """把落盘数据集还原为 DataFrame；数值列尝试转换。"""
    df = pd.DataFrame(dataset.get("rows", []), columns=dataset.get("columns", []))
    for col in df.columns:
        converted = pd.to_numeric(df[col], errors="coerce")
        # 若转换后非空值占比很高，则视为数值列
        non_null = df[col].notna().sum()
        if non_null > 0 and converted.notna().sum() / max(non_null, 1) >= 0.9:
            df[col] = converted
    return df


def resolve_dataframe(payload: dict) -> tuple[pd.DataFrame, dict]:
    """
    统计请求统一取数：
    1) 优先 payload.data 直接携带 {columns, rows}；
    2) 否则按 payload.datasetId 从本地落盘读取。
    返回 (DataFrame, dataset_meta)。
    """
    data = payload.get("data")
    if isinstance(data, dict) and data.get("rows") is not None:
        columns = data.get("columns") or list(data["rows"][0].keys()) if data["rows"] else []
        df = pd.DataFrame(data["rows"], columns=columns)
        meta = {"datasetId": payload.get("datasetId", ""), "columns": columns}
        return df, meta
    dataset_id = payload.get("datasetId")
    if dataset_id:
        ds = load_dataset(dataset_id)
        return dataset_to_dataframe(ds), ds
    raise ValueError("请求缺少数据：请提供 datasetId 或 data.rows")
