/**
 * 运行环境识别。
 *
 * 用于区分「本机 / 局域网开发」与「公网静态托管 H5」：
 * - 本地 HBuilderX 开发（localhost / 127.0.0.1 / 局域网 IP）：账号走本机 Python 账号服务（/pyapi），
 *   行为与历史版本完全一致；
 * - 公网托管 H5（uniCloud 前端网页托管等，域名是公网地址）：静态站点上没有本机 Python 服务，
 *   也没有 /pyapi 反向代理，账号体系必须走云端 user-co（数据按账号隔离、每人用自己的 DeepSeek Key）。
 *
 * 非 H5 端（App / 小程序）没有 window，一律返回 false，保持原有逻辑。
 */
export function isPublicH5() {
	try {
		if (typeof window === 'undefined' || !window.location) return false
		const host = String(window.location.hostname || '').toLowerCase()
		if (!host) return false
		// 本机回环地址
		if (host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '[::1]') return false
		// 局域网 / 内网地址（自建调试、同网段演示）也视为本地环境
		if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) return false
		return true
	} catch (e) {
		return false
	}
}

export default { isPublicH5 }
