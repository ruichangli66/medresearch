'use strict'

/**
 * dataset-co 科研数据集云对象
 *
 * 闭环：上传 Excel/CSV -> 解析（xlsx）-> 字段类型识别 -> 缺失/重复/异常/逻辑冲突检查
 *      -> 质量报告 -> 预览 -> 可追溯清洗（去重/删缺失/填充，保留版本与日志）
 *
 * 原始文件与解析数据分开保存：原始文件在云存储 medresearch/datasets/，
 * 解析后的结构化 JSON 在 medresearch/datasets/parsed|processed/，清洗不覆盖原始文件。
 */
const mr = require('mr-common')
const db = uniCloud.database()
const dbCmd = db.command

const MAX_FILE_SIZE = 100 * 1024 * 1024 // 100MB
const PREVIEW_ROWS = 20

let XLSX = null
function getXlsx() {
	if (!XLSX) XLSX = require('xlsx')
	return XLSX
}

const self = {
	/**
	 * 浏览器 H5 端专用：base64 经云对象上传数据文件，云函数服务端 SDK 落盘云存储，
	 * 绕开浏览器直传云存储的 CORS 限制。成功返回 fileID，前端再调 createDataset。
	 */
	async uploadFileBase64(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const { fileName, fileBase64, cloudPath } = params
			if (!fileBase64) throw new mr.BizError('文件内容为空', 'MISSING_FILE')
			const name = String(fileName || 'data.csv')
			const ext = name.toLowerCase().split('.').pop()
			if (!['xlsx', 'xls', 'csv'].includes(ext)) {
				throw new mr.BizError('仅支持 XLSX / XLS / CSV 格式', 'UNSUPPORTED_FILE')
			}
			const buffer = Buffer.from(String(fileBase64).replace(/^data:.*;base64,/, ''), 'base64')
			if (!buffer.length) throw new mr.BizError('文件解析失败或为空', 'EMPTY_FILE')
			if (buffer.length > MAX_FILE_SIZE) throw new mr.BizError('数据文件不能超过 100MB', 'FILE_TOO_LARGE')
			const safeName = name.replace(/[^\w.\-\u4e00-\u9fa5]/g, '_')
			const targetPath = cloudPath || `medresearch/datasets/${auth.uid}_${Date.now()}_${safeName}`
			const up = await uniCloud.uploadFile({ cloudPath: targetPath, fileContent: buffer })
			return { fileID: up.fileID, size: buffer.length, cloudPath: targetPath }
		})
	},

	async createDataset(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const { fileID, fileName, fileSize } = params
			if (!fileID) throw new mr.BizError('缺少文件 fileID', 'MISSING_FILE')
			const ext = String(fileName || '').toLowerCase().split('.').pop()
			if (!['xlsx', 'xls', 'csv'].includes(ext)) {
				throw new mr.BizError('仅支持 XLSX / XLS / CSV 格式', 'UNSUPPORTED_FILE')
			}
			if (fileSize && fileSize > MAX_FILE_SIZE) {
				throw new mr.BizError('数据文件不能超过 100MB', 'FILE_TOO_LARGE')
			}
			const now = mr.now()
			const addRes = await db.collection('datasets').add({
				user_id: auth.uid,
				name: String(params.name || fileName || '未命名数据集').replace(/\.(xlsx|xls|csv)$/i, ''),
				file_id: fileID,
				file_name: fileName || '',
				file_size: fileSize || 0,
				file_type: ext,
				row_count: 0,
				column_count: 0,
				columns: [],
				// 注意：嵌套对象字段初始必须是 {} 而非 null。
				// 否则后续 update 整体写入 quality_report 时，支付宝云驱动可能展开为点号路径
				// quality_report.xxx，MongoDB 会报 "Cannot create field ... in element {quality_report: null}"。
				quality_report: {},
				preview: [],
				data_file_id: '',
				version: 1,
				clean_logs: [],
				status: 'pending',
				error_message: '',
				created_at: now,
				updated_at: now
			})
			const datasetId = addRes.id
			const task = await mr.createTask(db, {
				userId: auth.uid,
				taskType: 'data_import',
				bizId: datasetId,
				title: `导入数据：${fileName || ''}`,
				payload: { fileID, fileName, datasetId },
				idempotencyKey: `import_${auth.uid}_${fileID}`
			})
			self._runByWorker({ taskId: task.task_id }).catch(() => {})
			return { datasetId, taskId: task.task_id, status: 'pending' }
		})
	},

	async list(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const { page, pageSize, skip, limit } = mr.paginate(params.page, params.pageSize)
			const where = { user_id: auth.uid }
			if (params.keyword) {
				const reg = new db.RegExp({ regexp: mr.escapeRegExp(params.keyword), options: 'i' })
				where.name = reg
			}
			const [listRes, countRes] = await Promise.all([
				db.collection('datasets').where(where).orderBy('created_at', 'desc').skip(skip).limit(limit).get(),
				db.collection('datasets').where(where).count()
			])
			// 列表不返回大字段 preview/quality_report，减少传输
			const list = listRes.data.map((d) => ({
				_id: d._id,
				name: d.name,
				file_name: d.file_name,
				file_type: d.file_type,
				file_size: d.file_size,
				row_count: d.row_count,
				column_count: d.column_count,
				status: d.status,
				version: d.version,
				quality_score: d.quality_report ? d.quality_report.score : null,
				created_at: d.created_at,
				updated_at: d.updated_at
			}))
			return { list, total: countRes.total, page, pageSize }
		})
	},

	async getDetail(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const ds = await self._getOwned(params.id, auth.uid)
			return ds
		})
	},

	async getPreview(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const ds = await self._getOwned(params.id, auth.uid)
			const page = Math.max(1, parseInt(params.page, 10) || 1)
			const pageSize = Math.min(100, parseInt(params.pageSize, 10) || 20)
			// 优先从完整数据文件读取分页
			if (ds.data_file_id) {
				try {
					const data = await self._downloadJson(ds.data_file_id)
					const rows = data.rows || []
					const start = (page - 1) * pageSize
					return {
						headers: data.headers || ds.columns.map((c) => c.name),
						rows: rows.slice(start, start + pageSize),
						total: rows.length,
						page,
						pageSize
					}
				} catch (e) {
					console.warn('[dataset-co] preview from file failed, fallback to stored preview', e.message)
				}
			}
			return {
				headers: ds.columns.map((c) => c.name),
				rows: (ds.preview || []).slice(0, pageSize),
				total: ds.row_count,
				page,
				pageSize
			}
		})
	},

	async getQualityReport(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const ds = await self._getOwned(params.id, auth.uid)
			return { qualityReport: ds.quality_report, columns: ds.columns, cleanLogs: ds.clean_logs || [] }
		})
	},

	async rename(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const ds = await self._getOwned(params.id, auth.uid)
			const name = String(params.name || '').trim().slice(0, 80)
			if (!name) throw new mr.BizError('名称不能为空', 'INVALID_NAME')
			await db.collection('datasets').doc(ds._id).update({ name, updated_at: mr.now() })
			return { id: ds._id, name }
		})
	},

	/** 修改列元信息（显示名/类型）；重命名会迁移完整数据文件 */
	async updateColumn(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const ds = await self._getOwned(params.id, auth.uid)
			const { columnName, patch } = params
			const columns = (ds.columns || []).map((c) => ({ ...c }))
			const col = columns.find((c) => c.name === columnName)
			if (!col) throw new mr.BizError('字段不存在', 'COLUMN_NOT_FOUND')

			if (patch.type && ['numeric', 'categorical', 'date', 'boolean', 'text'].includes(patch.type)) {
				col.type = patch.type
				col.type_manual = true
			}
			if (typeof patch.label === 'string') col.label = patch.label.slice(0, 40)

			// 重命名：迁移数据文件中的 key
			let dataFileId = ds.data_file_id
			if (patch.newName && patch.newName !== columnName) {
				const newName = String(patch.newName).trim().slice(0, 60)
				if (!newName) throw new mr.BizError('新列名不能为空', 'INVALID_NAME')
				if (columns.some((c) => c.name === newName)) throw new mr.BizError('已存在同名列', 'DUPLICATE_COLUMN')
				if (dataFileId) {
					const data = await self._downloadJson(dataFileId)
					data.headers = (data.headers || []).map((h) => (h === columnName ? newName : h))
					data.rows = (data.rows || []).map((r) => {
						if (Object.prototype.hasOwnProperty.call(r, columnName)) {
							r[newName] = r[columnName]
							delete r[columnName]
						}
						return r
					})
					const newFileId = await self._uploadJson(
						`medresearch/datasets/processed/${ds._id}_v${ds.version + 1}.json`,
						data
					)
					dataFileId = newFileId
					col.name = newName
					col.label = col.label || newName
				}
			}

			const cleanLogs = ds.clean_logs || []
			cleanLogs.push({
				action: 'update_column',
				column: columnName,
				patch,
				operator: auth.uid,
				created_at: mr.now()
			})
			await db.collection('datasets').doc(ds._id).update({
				columns,
				data_file_id: dataFileId,
				version: dataFileId !== ds.data_file_id ? ds.version + 1 : ds.version,
				clean_logs: cleanLogs,
				updated_at: mr.now()
			})
			return { success: true, columns }
		})
	},

	/** 可追溯清洗：去重 / 删除缺失行 / 缺失填充；不修改原始文件 */
	async applyCleanAction(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const ds = await self._getOwned(params.id, auth.uid)
			const action = params.action
			const payload = params.payload || {}
			if (!ds.data_file_id) throw new mr.BizError('数据尚未解析完成，无法清洗', 'DATA_NOT_READY')

			const data = await self._downloadJson(ds.data_file_id)
			let rows = data.rows || []
			const before = rows.length
			let detail = {}

			if (action === 'drop_duplicates') {
				const seen = new Set()
				rows = rows.filter((r) => {
					const key = JSON.stringify(data.headers.map((h) => r[h]))
					if (seen.has(key)) return false
					seen.add(key)
					return true
				})
				detail = { removed: before - rows.length }
			} else if (action === 'drop_missing_rows') {
				const cols = payload.columns && payload.columns.length ? payload.columns : data.headers
				rows = rows.filter((r) => cols.every((c) => r[c] !== null && r[c] !== undefined && r[c] !== ''))
				detail = { removed: before - rows.length, columns: cols }
			} else if (action === 'fill_missing') {
				const colName = payload.column
				const col = (ds.columns || []).find((c) => c.name === colName)
				if (!col) throw new mr.BizError('填充列不存在', 'COLUMN_NOT_FOUND')
				const vals = rows.map((r) => r[colName]).filter((v) => v !== null && v !== undefined && v !== '' && !Number.isNaN(Number(v)))
				let fillValue
				if (payload.strategy === 'mean' && col.type === 'numeric') {
					fillValue = vals.reduce((a, b) => a + Number(b), 0) / Math.max(1, vals.length)
				} else if (payload.strategy === 'median' && col.type === 'numeric') {
					const sorted = vals.map(Number).sort((a, b) => a - b)
					const mid = Math.floor(sorted.length / 2)
					fillValue = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
				} else if (payload.strategy === 'mode') {
					const freq = {}
					vals.forEach((v) => {
						const k = String(v)
						freq[k] = (freq[k] || 0) + 1
					})
					fillValue = Object.keys(freq).sort((a, b) => freq[b] - freq[a])[0]
				} else {
					fillValue = payload.constant !== undefined ? payload.constant : ''
				}
				let filled = 0
				rows = rows.map((r) => {
					if (r[colName] === null || r[colName] === undefined || r[colName] === '') {
						r[colName] = fillValue
						filled++
					}
					return r
				})
				detail = { column: colName, strategy: payload.strategy || 'constant', fillValue, filled }
			} else {
				throw new mr.BizError('不支持的清洗动作', 'UNSUPPORTED_ACTION')
			}

			// 重新计算质量报告与列统计
			const columns = self._buildColumns(data.headers, rows)
			const quality = self._buildQuality(data.headers, rows, columns)
			const newVersion = ds.version + 1
			const newFileId = await self._uploadJson(
				`medresearch/datasets/processed/${ds._id}_v${newVersion}.json`,
				{ headers: data.headers, rows }
			)
			const cleanLogs = ds.clean_logs || []
			cleanLogs.push({
				action,
				payload,
				detail,
				beforeRows: before,
				afterRows: rows.length,
				version: newVersion,
				operator: auth.uid,
				created_at: mr.now()
			})
			await db.collection('datasets').doc(ds._id).update({
				row_count: rows.length,
				columns,
				quality_report: db.command.set(quality),
				preview: rows.slice(0, PREVIEW_ROWS),
				data_file_id: newFileId,
				version: newVersion,
				clean_logs: cleanLogs,
				updated_at: mr.now()
			})
			return { success: true, version: newVersion, rowCount: rows.length, quality, detail }
		})
	},

	async remove(params = {}) {
		const clientInfo = this.getClientInfo()
		return mr.wrap(async () => {
			const auth = await mr.requireAuth(clientInfo, db)
			const ds = await self._getOwned(params.id, auth.uid)
			const fileIds = [ds.file_id, ds.data_file_id].filter(Boolean)
			if (fileIds.length) {
				try {
					await uniCloud.deleteFile({ fileList: fileIds })
				} catch (e) {}
			}
			await db.collection('datasets').doc(ds._id).remove()
			return { success: true }
		})
	},

	/* ================= 内部 ================= */

	/** 定时 task-worker 云函数的公开入口（需服务端内部令牌） */
	async workerRun(params = {}) {
		await mr.assertWorkerToken(db, params._workerToken)
		return self._runByWorker(params)
	},

	async _runByWorker(params = {}) {
		const task = await mr.getTask(db, params.taskId, null)
		return self._executeTask(task)
	},

	async _executeTask(task) {
		const datasetId = task.biz_id
		try {
			const fresh = await mr.getTask(db, task.task_id, null)
			if (fresh.status === mr.STATUS.CANCELLED) return { cancelled: true }
			await mr.heartbeat(db, task.task_id, 10, '正在下载数据文件')
			const fileID = task.payload.fileID
			const dl = await uniCloud.downloadFile({ fileID })
			const buffer = dl.fileContent || dl.content
			if (!buffer || !buffer.length) throw new Error('数据文件下载失败')

			await mr.heartbeat(db, task.task_id, 35, '正在解析表格结构')
			const { headers, rows } = self._parseWorkbook(buffer, task.payload.fileName)
			if (!headers.length || !rows.length) {
				throw new Error('未解析到有效数据：请确认第一行为列名，且至少有一行数据')
			}

			await mr.heartbeat(db, task.task_id, 60, '正在识别字段类型与数据质量')
			const columns = self._buildColumns(headers, rows)
			const quality = self._buildQuality(headers, rows, columns)

			await mr.heartbeat(db, task.task_id, 85, '正在保存解析结果')
			const dataFileId = await self._uploadJson(
				`medresearch/datasets/parsed/${datasetId}.json`,
				{ headers, rows }
			)

			await db.collection('datasets').doc(datasetId).update({
				row_count: rows.length,
				column_count: headers.length,
				columns,
				quality_report: db.command.set(quality),
				preview: rows.slice(0, PREVIEW_ROWS),
				data_file_id: dataFileId,
				status: 'completed',
				error_message: '',
				updated_at: mr.now()
			})
			await mr.updateTask(db, task.task_id, {
				status: mr.STATUS.COMPLETED,
				progress: 100,
				current_step: '导入完成',
				result_id: datasetId
			})
			return { success: true, datasetId, rowCount: rows.length }
		} catch (err) {
			console.error('[dataset-co] execute failed:', err)
			const message = err?.message || '数据导入失败'
			await mr.updateTask(db, task.task_id, {
				status: mr.STATUS.FAILED,
				current_step: '导入失败',
				error_message: message
			})
			try {
				await db
					.collection('datasets')
					.doc(datasetId)
					.update({ status: 'failed', error_message: message, updated_at: mr.now() })
			} catch (e) {}
			throw err
		}
	},

	_parseWorkbook(buffer, fileName) {
		const XLSX = getXlsx()
		const wb = XLSX.read(buffer, { type: 'buffer', cellDates: true })
		const firstSheetName = wb.SheetNames[0]
		const sheet = wb.Sheets[firstSheetName]
		const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null, raw: true })
		if (!matrix.length) return { headers: [], rows: [] }
		// 表头去空、去重
		const rawHeaders = matrix[0].map((h, i) => {
			const name = h === null || h === undefined || String(h).trim() === '' ? `未命名列_${i + 1}` : String(h).trim()
			return name
		})
		const headers = []
		const used = {}
		rawHeaders.forEach((h) => {
			let name = h
			if (used[name]) {
				used[name]++
				name = `${h}_${used[name]}`
			} else {
				used[name] = 1
			}
			headers.push(name)
		})
		const rows = []
		for (let r = 1; r < matrix.length; r++) {
			const arr = matrix[r]
			if (!arr || arr.every((v) => v === null || v === undefined || v === '')) continue
			const row = {}
			headers.forEach((h, i) => {
				let v = arr[i]
				if (v instanceof Date) v = self._formatDate(v)
				row[h] = v === undefined ? null : v
			})
			rows.push(row)
		}
		return { headers, rows }
	},

	_formatDate(d) {
		const pad = (n) => String(n).padStart(2, '0')
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
	},

	_inferType(values) {
		const nonNull = values.filter((v) => v !== null && v !== undefined && v !== '')
		if (!nonNull.length) return 'text'
		const sample = nonNull.slice(0, 200)
		let numeric = 0,
			date = 0,
			boolean = 0
		for (const v of sample) {
			const s = String(v).trim()
			if (typeof v === 'boolean' || /^(是|否|true|false|yes|no)$/i.test(s)) boolean++
			if (s !== '' && !Number.isNaN(Number(s))) numeric++
			if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}/.test(s) || /^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}/.test(s)) date++
		}
		const n = sample.length
		if (boolean / n >= 0.9) return 'boolean'
		if (date / n >= 0.8) return 'date'
		if (numeric / n >= 0.85) return 'numeric'
		const uniq = new Set(nonNull.map(String)).size
		if (uniq <= 10 && uniq / nonNull.length <= 0.5) return 'categorical'
		return 'text'
	},

	_buildColumns(headers, rows) {
		return headers.map((name) => {
			const values = rows.map((r) => r[name])
			const type = self._inferType(values)
			const nonNull = values.filter((v) => v !== null && v !== undefined && v !== '')
			const col = {
				name,
				label: name,
				type,
				type_manual: false,
				missing: values.length - nonNull.length,
				missing_rate: rows.length ? Number(((values.length - nonNull.length) / rows.length).toFixed(4)) : 0,
				unique_count: new Set(nonNull.map(String)).size
			}
			if (type === 'numeric') {
				const nums = nonNull.map(Number).filter((v) => !Number.isNaN(v))
				if (nums.length) {
					const sorted = [...nums].sort((a, b) => a - b)
					col.min = mr.stats.round(sorted[0], 4)
					col.max = mr.stats.round(sorted[sorted.length - 1], 4)
					col.mean = mr.stats.round(nums.reduce((a, b) => a + b, 0) / nums.length, 4)
				}
			} else if (type === 'categorical' || type === 'boolean') {
				const freq = {}
				nonNull.forEach((v) => {
					const k = String(v)
					freq[k] = (freq[k] || 0) + 1
				})
				col.top_values = Object.entries(freq)
					.sort((a, b) => b[1] - a[1])
					.slice(0, 5)
					.map(([value, count]) => ({ value, count }))
			}
			return col
		})
	},

	_quantile(sorted, q) {
		const n = sorted.length
		const pos = (n - 1) * q
		const base = Math.floor(pos)
		const rest = pos - base
		return sorted[base] + (sorted[base + 1] !== undefined ? (sorted[base + 1] - sorted[base]) * rest : 0)
	},

	_buildQuality(headers, rows, columns) {
		const rowCount = rows.length
		const missing = {},
			missingRate = {},
			unique = {},
			outliers = {},
			formatErrors = {}
		let duplicateRows = 0
		const seen = new Set()
		for (const r of rows) {
			const key = JSON.stringify(headers.map((h) => r[h]))
			if (seen.has(key)) duplicateRows++
			else seen.add(key)
		}
		for (const col of columns) {
			const vals = rows.map((r) => r[col.name])
			const miss = vals.filter((v) => v === null || v === undefined || v === '').length
			missing[col.name] = miss
			missingRate[col.name] = rowCount ? Number((miss / rowCount).toFixed(4)) : 0
			unique[col.name] = new Set(vals.filter((v) => v !== null && v !== undefined && v !== '').map(String)).size
			if (col.type === 'numeric') {
				const nums = vals.map(Number).filter((v) => !Number.isNaN(v))
				const sorted = [...nums].sort((a, b) => a - b)
				const q1 = self._quantile(sorted, 0.25)
				const q3 = self._quantile(sorted, 0.75)
				const iqr = q3 - q1
				const lo = q1 - 1.5 * iqr
				const hi = q3 + 1.5 * iqr
				outliers[col.name] = nums.filter((v) => v < lo || v > hi).length
				formatErrors[col.name] = vals.filter(
					(v) => v !== null && v !== undefined && v !== '' && Number.isNaN(Number(v))
				).length
			} else {
				outliers[col.name] = 0
				formatErrors[col.name] = 0
			}
		}
		const logicalConflicts = []
		for (const col of columns) {
			if (col.type === 'numeric') {
				const nums = rows.map((r) => Number(r[col.name])).filter((v) => !Number.isNaN(v))
				if (/年龄|age/i.test(col.name)) {
					const bad = nums.filter((v) => v < 0 || v > 150).length
					if (bad) logicalConflicts.push({ column: col.name, issue: '年龄超出 0-150 合理范围', count: bad })
				}
				if (/百分|率|比例|percent|ratio|%/i.test(col.name)) {
					const bad = nums.filter((v) => v < 0 || v > 100).length
					if (bad) logicalConflicts.push({ column: col.name, issue: '百分比/比例超出 0-100', count: bad })
				}
			}
		}
		const avgMissing = Object.values(missingRate).reduce((a, b) => a + b, 0) / Math.max(1, columns.length)
		const dupRate = rowCount ? duplicateRows / rowCount : 0
		const outlierRate = Object.values(outliers).reduce((a, b) => a + b, 0) / Math.max(1, rowCount * columns.length)
		let score = 100 - avgMissing * 40 - dupRate * 30 - outlierRate * 20 - logicalConflicts.length * 5
		score = Math.max(0, Math.min(100, Math.round(score)))
		return {
			rowCount,
			columnCount: columns.length,
			missing,
			missingRate,
			unique,
			outliers,
			formatErrors,
			duplicateRows,
			logicalConflicts,
			score,
			generatedAt: mr.now()
		}
	},

	async _uploadJson(cloudPath, obj) {
		const res = await uniCloud.uploadFile({
			cloudPath,
			fileContent: Buffer.from(JSON.stringify(obj), 'utf8')
		})
		return res.fileID
	},

	async _downloadJson(fileID) {
		const dl = await uniCloud.downloadFile({ fileID })
		const buffer = dl.fileContent || dl.content
		return JSON.parse(buffer.toString('utf8'))
	},

	async _getOwned(id, uid) {
		if (!id) throw new mr.BizError('缺少数据集 ID', 'MISSING_ID')
		const res = await db.collection('datasets').doc(id).get()
		const ds = res.data && res.data[0]
		mr.assertOwner(ds, uid)
		return ds
	}
}

module.exports = self
