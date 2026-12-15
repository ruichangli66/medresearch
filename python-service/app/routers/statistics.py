"""统计路由：推断检验、前提检查、图表数据。"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException

from ..services.data_loader import resolve_dataframe
from ..services.inferential import run_test, check_assumptions
from ..services.visualization import build_option
from ..services.patterns import discover_patterns
from ..services.sanitize import sanitize

router = APIRouter(prefix="/api/statistics", tags=["statistics"])


@router.post("/test")
async def test(payload: dict):
    try:
        return sanitize(run_test(payload))
    except (ValueError, KeyError) as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=f"统计计算失败：{e}") from e


@router.post("/assumptions")
async def assumptions(payload: dict):
    method = payload.get("method")
    variables = payload.get("variables") or {}
    if not method:
        raise HTTPException(status_code=400, detail="缺少 method")
    try:
        df, _ = resolve_dataframe(payload)
        return sanitize({"method": method, "assumptions": check_assumptions(method, df, variables)})
    except (ValueError, KeyError) as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.post("/chart")
async def chart(payload: dict):
    try:
        return sanitize(build_option(payload))
    except (ValueError, KeyError) as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=f"图表生成失败：{e}") from e


@router.post("/patterns")
async def patterns(payload: dict):
    """数据规律与特点自动发现（分布/相关/组间差异/分类关联/缺失/异常）。"""
    try:
        df, _ = resolve_dataframe(payload)
        return sanitize(discover_patterns(df))
    except (ValueError, KeyError) as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except Exception as e:  # noqa: BLE001
        raise HTTPException(status_code=500, detail=f"规律发现失败：{e}") from e
