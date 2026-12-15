import { callCo, friendlyError } from '@/utils/cloud'

/**
 * 科研前沿 · 最新文献资讯 API（feed-co）
 * 所有数据按当前登录用户隔离；AI 解读使用该用户自己的 DeepSeek Key。
 */

// 抓取是长任务（云端逐源请求 PubMed / arXiv，可能 30–60 秒），
// 单独使用 120s 客户端超时的云对象实例，避免全局 60s 超时提前中断；
// 不改动 utils/cloud.js 的全局配置，其余查询方法仍走统一封装。
let feedLongCo = null
function getFeedLongCo() {
	if (!feedLongCo) {
		feedLongCo = uniCloud.importObject('feed-co', { customUI: true, timeout: 200000 })
	}
	return feedLongCo
}

export const feedApi = {
	// 关注主题订阅
	getSubscriptions: () => callCo('feed-co', 'getSubscriptions', {}, { silent: true }),
	addSubscription: (keyword, source = 'all') =>
		callCo('feed-co', 'addSubscription', { keyword, source }, { loading: true, loadingText: '添加中…' }),
	removeSubscription: (id) =>
		callCo('feed-co', 'removeSubscription', { id }, { loading: true, loadingText: '删除中…' }),
	toggleSubscription: (id, enabled) =>
		callCo('feed-co', 'toggleSubscription', { id, enabled }, { silent: true }),
	syncFromLiterature: () =>
		callCo('feed-co', 'syncFromLiterature', {}, { loading: true, loadingText: '正在从文献关键词同步…' }),

	// 抓取与列表
	fetchNow: async (params = {}) => {
		// 云端按主题分块（每块 3 个主题）逐块调用，避免单次调用超过网关约 60s 超时；
		// 前端循环推进并显示“已抓取 x/y 个主题”，每块失败自动重试，最后汇总各块结果。
		const topicLimit = 3
		const co = getFeedLongCo()
		const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
		const unwrap = (res) => {
			if (res && typeof res === 'object' && 'code' in res) {
				if (res.code === 0 || res.code === 200) return res.data !== undefined ? res.data : res
				throw new Error(res.message || '服务异常')
			}
			return res
		}
		let offset = 0
		let totalTopics = 0
		const acc = { fetched: 0, inserted: 0, updated: 0, zeroHit: [], errors: [], done: false, totalTopics: 0 }
		uni.showLoading({ title: '正在抓取最新文献，请稍候…', mask: true })
		try {
			for (let guard = 0; guard < 40; guard++) {
				let d = null
				let lastErr = null
				// 每块最多尝试 3 次：实例锁未释放 / 网络抖动 / 超时都退避重试（分块写入幂等，重试安全）
				for (let attempt = 0; attempt < 3; attempt++) {
					try {
						d = unwrap(await co.fetchNow({ ...params, topicOffset: offset, topicLimit }))
						lastErr = null
						break
					} catch (e) {
						lastErr = e
						const msg = String((e && e.message) || '')
						if (/FEED_FETCHING|正在抓取/.test(msg)) {
							await sleep(4000)
							continue
						}
						if (/request:fail|timeout|network|网络|超时/i.test(msg)) {
							await sleep(2500 * (attempt + 1))
							continue
						}
						throw e
					}
				}
				if (!d) throw lastErr || new Error('抓取服务无响应')

				totalTopics = d.totalTopics || totalTopics
				acc.totalTopics = totalTopics
				acc.fetched += d.fetched || 0
				acc.inserted += d.inserted || 0
				acc.updated += d.updated || 0
				if (Array.isArray(d.zeroHit)) acc.zeroHit.push(...d.zeroHit)
				if (Array.isArray(d.errors)) acc.errors.push(...d.errors)

				const doneCount = Math.min(offset + (d.processedTopics || topicLimit), totalTopics || offset + topicLimit)
				uni.showLoading({
					title: totalTopics ? `正在抓取最新文献（${doneCount}/${totalTopics} 个主题）…` : '正在抓取最新文献…',
					mask: true
				})

				if (d.done) {
					acc.done = true
					break
				}
				offset = d.nextOffset
				if (!offset) break
			}
			return acc
		} catch (e) {
			uni.showToast({ title: friendlyError(e), icon: 'none', duration: 2600 })
			throw e
		} finally {
			uni.hideLoading()
		}
	},
	listItems: (params = {}) => callCo('feed-co', 'listItems', params, { silent: true }),
	getOverview: () => callCo('feed-co', 'getOverview', {}, { silent: true }),

	// 单条操作
	markRead: (id, read = true) => callCo('feed-co', 'markRead', { id, read }, { silent: true }),
	toggleFavorite: (id, favorite) => callCo('feed-co', 'toggleFavorite', { id, favorite }, { silent: true }),
	importToLibrary: (id) =>
		callCo('feed-co', 'importToLibrary', { id }, { loading: true, loadingText: '正在加入文献库…' }),
	aiInterpret: (id, force = false) =>
		callCo('feed-co', 'aiInterpret', { id, force }, { loading: true, loadingText: 'AI 正在解读…' })
}

export default feedApi
