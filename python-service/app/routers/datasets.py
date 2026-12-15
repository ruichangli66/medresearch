"""数据集路由：上传解析、质量报告、描述性统计。"""
from __future__ import annotations

from fastapi import APIRouter, File, UploadFile, HTTPException

from ..config import MAX_UPLOAD_BYTES
from ..services.data_loader import save_dataset, load_dataset, dataset_to_dataframe
from ..services.quality import build_quality_report
from ..services.descriptive import describe
from ..services.sanitize import sanitize

router = APIRouter(prefix="/api/datasets", tags=["datasets"])


@router.post("/upload")
async def upload_dataset(file: UploadFile = File(...)):
    content = await file.read()
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="文件超过 50MB 上限，请拆分或精简后上传")
    if not content:
        raise HTTPException(status_code=400, detail="文件为空")
    try:
        payload = save_dataset(file.filename or "dataset", content)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e

    df = dataset_to_dataframe(payload)
    quality = build_quality_report(df)
    preview = payload["rows"][:20]
    return sanitize({
        "datasetId": payload["datasetId"],
        "fileName": payload["fileName"],
        "rowCount": payload["rowCount"],
        "columnCount": payload["columnCount"],
        "columns": quality["columns"],
        "quality": quality,
        "preview": preview,
    })


@router.get("/{dataset_id}/quality")
async def get_quality(dataset_id: str):
    try:
        ds = load_dataset(dataset_id)
        df = dataset_to_dataframe(ds)
        return sanitize({"datasetId": dataset_id, "quality": build_quality_report(df)})
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e


@router.post("/{dataset_id}/descriptive")
async def get_descriptive(dataset_id: str, body: dict | None = None):
    body = body or {}
    columns = body.get("columns")
    try:
        ds = load_dataset(dataset_id)
        df = dataset_to_dataframe(ds)
        return sanitize({"datasetId": dataset_id, "descriptive": describe(df, columns)})
    except KeyError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
