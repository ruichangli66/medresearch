'use strict'

/**
 * task-worker 定时补偿云函数（每分钟触发一次）
 *
 * 作用：
 *  正常情况下，各云对象创建任务后会在同一次调用内 fire-and-forget 执行；
 *  若云函数实例被回收、页面关闭或执行中断，任务会停留在 pending/processing。
 *  本函数扫描"长时间无心跳"的任务，用乐观锁领取后，按任务类型调用对应云对象的
 *  workerRun（携带服务端内部令牌）重新驱动，实现"关闭页面后任务仍可继续/补偿"。
 *
 * 安全：workerRun 为公开方法，但必须携带 config 集合中的随机内部令牌，前端无法获取。
 * 注意：本函数只做异常补偿，不替代前端轮询；正常任务由创建方即时执行。
 */
const mr = require('mr-common')
const db = uniCloud.database()
const dbCmd = db.command

// 任务类型 -> 云对象
const ROUTE = {
	literature_parse: 'parser-co',
	pdf_extract: 'parser-co',
	data_import: 'dataset-co',
	data_quality: 'dataset-co',
	statistics: 'analysis-co',
	joint_analysis: 'analysis-co',
	report_generate: 'ai-co'
}

// pending 超过 30s 未被领取；processing 心跳超过 120s 视为僵死（大文件解析可能较慢，阈值放宽）
const PENDING_CUTOFF_MS = 30 * 1000
const STALE_CUTOFF_MS = 120 * 1000
const BATCH_SIZE = 3

exports.main = async () => {
	const startedAt = Date.now()
	const token = await mr.getWorkerToken(db)
	if (!token) {
		return { ok: false, reason: 'worker_token_unavailable' }
	}

	const nowTs = Date.now()
	const pendingCutoff = nowTs - PENDING_CUTOFF_MS
	const staleCutoff = nowTs - STALE_CUTOFF_MS

	// 候选：超时未领取的 pending，或心跳过期的 processing
	const candidateRes = await db
		.collection('analysis_tasks')
		.where(
			dbCmd.or([
				{ status: mr.STATUS.PENDING, created_at: dbCmd.lt(pendingCutoff) },
				{ status: mr.STATUS.PROCESSING, heartbeat_at: dbCmd.lt(staleCutoff) }
			])
		)
		.orderBy('created_at', 'asc')
		.limit(BATCH_SIZE)
		.get()

	const candidates = candidateRes.data || []
	const claimed = []

	// 1. 乐观锁领取，避免定时器重叠 / 多实例重复执行
	for (const task of candidates) {
		const claimWhere = {
			_id: task._id,
			status: dbCmd.in([mr.STATUS.PENDING, mr.STATUS.PROCESSING])
		}
		if (task.status === mr.STATUS.PROCESSING) {
			claimWhere.heartbeat_at = dbCmd.lt(staleCutoff)
		} else {
			claimWhere.created_at = dbCmd.lt(pendingCutoff)
		}
		const claim = await db
			.collection('analysis_tasks')
			.where(claimWhere)
			.update({
				status: mr.STATUS.PROCESSING,
				heartbeat_at: nowTs,
				worker_id: 'task-worker',
				updated_at: nowTs
			})
		if (claim.updated === 1) claimed.push(task)
	}

	// 2. 并行驱动（每个云对象内部自行更新任务状态与错误信息）
	const results = await Promise.all(
		claimed.map(async (task) => {
			const coName = ROUTE[task.task_type]
			if (!coName) {
				await mr.updateTask(db, task.task_id, {
					status: mr.STATUS.FAILED,
					current_step: '任务类型不受支持',
					error_message: 'task-worker 不支持的任务类型：' + task.task_type
				})
				return { taskId: task.task_id, ok: false, error: 'unsupported_type' }
			}
			try {
				const co = uniCloud.importObject(coName, { customUI: true })
				const r = await co.workerRun({ taskId: task.task_id, _workerToken: token })
				return { taskId: task.task_id, type: task.task_type, ok: true, result: r }
			} catch (err) {
				console.error('[task-worker] drive failed:', task.task_id, err && err.message)
				return { taskId: task.task_id, type: task.task_type, ok: false, error: err && err.message }
			}
		})
	)

	return {
		ok: true,
		scanned: candidates.length,
		claimed: claimed.length,
		results,
		costMs: Date.now() - startedAt
	}
}
