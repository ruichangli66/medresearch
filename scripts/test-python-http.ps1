# MedResearch AI Python 统计服务 HTTP 端到端冒烟测试
# 前置：已启动 python-service（python run.py，监听 127.0.0.1:8765）
# 用法：在项目根目录执行  pwsh -File scripts/test-python-http.ps1
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$base = "http://127.0.0.1:8765"

function Post-Json($url, $obj) {
	$json = $obj | ConvertTo-Json -Depth 8
	$bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
	return Invoke-RestMethod -Uri $url -Method Post -ContentType "application/json; charset=utf-8" -Body $bytes
}

Write-Output "== 1. 健康检查 =="
$h = Invoke-RestMethod -Uri "$base/health" -Method Get
Write-Output ("HEALTH status={0} service={1} version={2}" -f $h.status, $h.service, $h.version)

Write-Output "== 2. 内联数据 independent_t =="
$inline = @{
	method    = "independent_t"
	variables = @{ groupColumn = "g"; valueColumn = "v"; group1 = "A"; group2 = "B" }
	data      = @{
		columns = @("g", "v")
		rows    = @(
			@{ g = "A"; v = 10 }, @{ g = "A"; v = 11 }, @{ g = "A"; v = 9 },
			@{ g = "A"; v = 10 }, @{ g = "A"; v = 12 }, @{ g = "B"; v = 13 },
			@{ g = "B"; v = 14 }, @{ g = "B"; v = 12 }, @{ g = "B"; v = 15 }, @{ g = "B"; v = 13 }
		)
	}
}
$r = Post-Json "$base/api/statistics/test" $inline
Write-Output ("INLINE method={0} stat={1} p={2} name={3}" -f $r.method, $r.statistic, $r.pValue, $r.statisticName)
if ($null -eq $r.pValue) { throw "内联检验未返回 pValue" }

Write-Output "== 3. 上传 CSV 数据集 =="
$csv = Join-Path $env:TEMP "mr_test_dataset.csv"
@"
group,value,score
A,10,0.80
A,11,0.70
A,9,0.90
A,10,0.60
A,12,0.85
B,13,0.40
B,14,0.30
B,12,0.50
B,15,0.20
B,13,0.35
"@ | Set-Content -Path $csv -Encoding utf8
$form = @{ file = Get-Item -LiteralPath $csv }
$up = Invoke-RestMethod -Uri "$base/api/datasets/upload" -Method Post -Form $form
Write-Output ("UPLOAD datasetId={0} rows={1} cols={2}" -f $up.datasetId, $up.rowCount, $up.columnCount)
if (-not $up.datasetId) { throw "上传未返回 datasetId" }

Write-Output "== 4. 描述统计（datasetId） =="
$d = Post-Json "$base/api/datasets/$($up.datasetId)/descriptive" @{ columns = @("value", "score") }
$numCols = ($d.descriptive.numeric.PSObject.Properties.Name) -join ","
Write-Output ("DESC numeric columns: {0}" -f $numCols)
if ($numCols -notmatch "value") { throw "描述统计缺少 value 列" }

Write-Output "== 5. 用 datasetId 跑 independent_t =="
$r2 = Post-Json "$base/api/statistics/test" @{
	method    = "independent_t"
	datasetId = $up.datasetId
	variables = @{ groupColumn = "group"; valueColumn = "value"; group1 = "A"; group2 = "B" }
}
Write-Output ("DATASET_TEST method={0} stat={1} p={2} n={3}" -f $r2.method, $r2.statistic, $r2.pValue, ($r2.n | ConvertTo-Json -Compress))
if ($null -eq $r2.pValue) { throw "datasetId 检验未返回 pValue" }

Write-Output "== 6. 图表 option（boxplot） =="
$c = Post-Json "$base/api/statistics/chart" @{
	chartType = "boxplot"
	datasetId = $up.datasetId
	variables = @{ groupColumn = "group"; valueColumn = "value" }
}
if (-not $c.option.series) { throw "图表未返回 series" }
Write-Output ("CHART series count={0}" -f $c.option.series.Count)

Write-Output ""
Write-Output "ALL_HTTP_SMOKE_TESTS_PASSED"
