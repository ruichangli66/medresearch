'use strict'

/**
 * feed-worker 科研前沿定时抓取云函数（每天 08:00 触发一次）
 *
 * 作用：正式部署到 uniCloud 后，即使开发电脑关机 / 页面未打开，
 * 也会由云端定时器遍历所有启用了关注主题的用户，调用 feed-co.workerRun
 * 抓取近 7 天的 PubMed / arXiv 最新文献并按用户隔离入库。
 *
 * 安全：feed-co.workerRun 为公开云对象方法，但必须携带 config 集合中的
 * 随机内部令牌（mr.getWorkerToken），前端无法获取，外部无法伪造调用。
 *
 * 说明：本地 HBuilderX 云函数调试模式下定时器不会真正按 cron 触发；
 * 开发阶段可在「科研前沿」页面点“立即更新”或进入页面自动检查来验证抓取。
 * 上传部署到云端后，本定时器自动生效（触发器配置见 package.json）。
 */
const mr = require('mr-common')
const db = uniCloud.database()

exports.main = async () => {
	const token = await mr.getWorkerToken(db)
	if (!token) {
		return { ok: false, reason: 'worker_token_unavailable' }
	}
	try {
		const co = uniCloud.importObject('feed-co', { customUI: true })
		const result = await co.workerRun({ _workerToken: token })
		return result
	} catch (err) {
		console.error('[feed-worker] drive feed-co failed:', err && err.message)
		return { ok: false, error: err && err.message }
	}
}
