'use strict'

/**
 * 异步任务状态机与统一任务表（analysis_tasks）。
 * 状态：pending -> processing -> completed / failed / cancelled
 * 支持幂等创建、心跳、重试、归属校验、分页查询。
 */
const crypto = require('crypto')
const { genId, now, paginate } = require('./util')
const { BizError } = require('./response')

const STATUS = {
	PENDING: 'pending',
	PROCESSING: 'processing',
	COMPLETED: 'completed',
	FAILED: 'failed',
	CANCELLED: 'cancelled'
}

const ACTIVE_STATUSES = [STATUS.PENDING, STATUS.PROCESSING]

async function createTask(db, params) {
	const {
		userId,
		taskType,
		bizId = '',
		title = '',
		payload = {},
		idempotencyKey = ''
	} = params

	// 幂等：同一用户相同幂等键且仍在进行中的任务直接复用，避免重复分析
	if (idempotencyKey) {
		const exist = await db
			.collection('analysis_tasks')
			.where({
				user_id: userId,
				idempotency_key: idempotencyKey,
				status: db.command.in(ACTIVE_STATUSES)
			})
			.limit(1)
			.get()
		if (exist.data && exist.data[0]) return exist.data[0]
	}

	const taskId = genId('task')
	const doc = {
		task_id: taskId,
		user_id: userId,
		task_type: taskType,
		biz_id: bizId,
		title,
		status: STATUS.PENDING,
		progress: 0,
		current_step: '排队中',
		error_message: '',
		payload,
		result_id: '',
		idempotency_key: idempotencyKey,
		retry_count: 0,
		heartbeat_at: now(),
		created_at: now(),
		updated_at: now(),
		finished_at: 0
	}
	await db.collection('analysis_tasks').add(doc)
	return doc
}

async function updateTask(db, taskId, patch) {
	const data = { ...patch, updated_at: now() }
	if (
		[STATUS.COMPLETED, STATUS.FAILED, STATUS.CANCELLED].includes(patch.status)
	) {
		data.finished_at = now()
	}
	await db.collection('analysis_tasks').where({ task_id: taskId }).update(data)
	return data
}

async function heartbeat(db, taskId, progress, currentStep) {
	return updateTask(db, taskId, {
		progress: Math.max(0, Math.min(99, Math.round(progress || 0))),
		current_step: currentStep || '处理中',
		heartbeat_at: now(),
		status: STATUS.PROCESSING
	})
}

async function getTask(db, taskId, userId) {
	const res = await db.collection('analysis_tasks').where({ task_id: taskId }).limit(1).get()
	const task = res.data && res.data[0]
	if (!task) throw new BizError('任务不存在或已被删除', 'TASK_NOT_FOUND')
	if (userId && task.user_id !== userId) throw new BizError('无权访问该任务', 'NO_PERMISSION')
	return task
}

async function listTasks(db, userId, filter = {}) {
	const { statuses, taskType, page = 1, pageSize = 20 } = filter
	const where = { user_id: userId }
	if (statuses && statuses.length) where.status = db.command.in(statuses)
	if (taskType) where.task_type = taskType
	const { skip, limit } = paginate(page, pageSize)
	const [listRes, countRes] = await Promise.all([
		db
			.collection('analysis_tasks')
			.where(where)
			.orderBy('created_at', 'desc')
			.skip(skip)
			.limit(limit)
			.get(),
		db.collection('analysis_tasks').where(where).count()
	])
	return { list: listRes.data, total: countRes.total, page, pageSize }
}

/**
 * 云函数间内部调用令牌（task-worker 定时函数 -> 各云对象 workerRun）。
 * 首次调用时自动生成 32 字节随机令牌写入 config 集合；前端无任何读取入口，
 * 因此即使 workerRun 是公开方法，外部用户也无法伪造内部调用。
 */
async function getWorkerToken(db) {
	const envToken = process.env.MR_WORKER_TOKEN
	if (envToken) return envToken
	try {
		const res = await db.collection('config').where({ key: 'worker_token' }).limit(1).get()
		if (res.data && res.data[0] && res.data[0].value) return res.data[0].value
		const token = crypto.randomBytes(32).toString('hex')
		try {
			await db.collection('config').add({ key: 'worker_token', value: token, created_at: now() })
		} catch (e) {
			// 并发首次生成时可能唯一约束冲突，回读即可
			const r2 = await db.collection('config').where({ key: 'worker_token' }).limit(1).get()
			if (r2.data && r2.data[0]) return r2.data[0].value
		}
		return token
	} catch (e) {
		// config 集合不存在等极端情况下，退化为环境变量；仍无则拒绝内部调用
		return ''
	}
}

async function assertWorkerToken(db, token) {
	const expected = await getWorkerToken(db)
	if (!expected || !token || token !== expected) {
		throw new BizError('内部任务调用未授权', 'WORKER_FORBIDDEN')
	}
	return true
}

module.exports = {
	STATUS,
	ACTIVE_STATUSES,
	createTask,
	updateTask,
	heartbeat,
	getTask,
	listTasks,
	getWorkerToken,
	assertWorkerToken
}
