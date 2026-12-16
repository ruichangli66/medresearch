<template>
	<view class="mr-md" :class="'mr-md--' + theme">
		<block v-for="(b, bi) in blocks" :key="bi">
			<!-- 标题 -->
			<view v-if="b.type === 'h'" class="mr-md-h" :class="'mr-md-h' + b.level">
				<text v-for="(seg, si) in b.segs" :key="si" :class="seg.cls">{{ seg.text }}</text>
			</view>

			<!-- 无序列表 -->
			<view v-else-if="b.type === 'ul'" class="mr-md-li">
				<text class="mr-md-dot">•</text>
				<view class="mr-md-li-body">
					<text v-for="(seg, si) in b.segs" :key="si" :class="seg.cls">{{ seg.text }}</text>
				</view>
			</view>

			<!-- 有序列表 -->
			<view v-else-if="b.type === 'ol'" class="mr-md-li">
				<text class="mr-md-num">{{ b.order }}.</text>
				<view class="mr-md-li-body">
					<text v-for="(seg, si) in b.segs" :key="si" :class="seg.cls">{{ seg.text }}</text>
				</view>
			</view>

			<!-- 引用 -->
			<view v-else-if="b.type === 'quote'" class="mr-md-quote">
				<text v-for="(seg, si) in b.segs" :key="si" :class="seg.cls">{{ seg.text }}</text>
			</view>

			<!-- 分隔线 -->
			<view v-else-if="b.type === 'hr'" class="mr-md-hr" />

			<!-- 段落 -->
			<view v-else class="mr-md-p">
				<text v-for="(seg, si) in b.segs" :key="si" :class="seg.cls">{{ seg.text }}</text>
			</view>
		</block>
	</view>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
	content: { type: String, default: '' },
	// light：浅底卡片内（默认）；dark：深色/彩色气泡内（如用户气泡）
	theme: { type: String, default: 'light' }
})

// 解析行内语法：**加粗**、*斜体*、`行内代码`，返回带 class 的片段数组
function parseInline(line) {
	const segs = []
	const re = /(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g
	let last = 0
	let m
	while ((m = re.exec(line)) !== null) {
		if (m.index > last) segs.push({ text: line.slice(last, m.index), cls: '' })
		const tok = m[0]
		if (tok.startsWith('**')) {
			segs.push({ text: tok.slice(2, -2), cls: 'mr-md-strong' })
		} else if (tok.startsWith('`')) {
			segs.push({ text: tok.slice(1, -1), cls: 'mr-md-code' })
		} else {
			segs.push({ text: tok.slice(1, -1), cls: 'mr-md-em' })
		}
		last = m.index + tok.length
	}
	if (last < line.length) segs.push({ text: line.slice(last), cls: '' })
	if (!segs.length) segs.push({ text: '', cls: '' })
	return segs
}

const blocks = computed(() => {
	const raw = (props.content || '').replace(/\r\n?/g, '\n').replace(/\t/g, '  ')
	const lines = raw.split('\n')
	const out = []
	let para = []
	let listType = '' // 'ul' | 'ol'
	let order = 0

	const flushPara = () => {
		if (para.length) {
			const text = para.join('\n').trim()
			if (text) out.push({ type: 'p', segs: parseInline(text) })
			para = []
		}
	}
	const closeList = () => {
		listType = ''
		order = 0
	}

	for (const rawLine of lines) {
		const line = rawLine.trim()

		// 空行：结束段落与列表
		if (!line) {
			flushPara()
			closeList()
			continue
		}

		// 分隔线
		if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
			flushPara()
			closeList()
			out.push({ type: 'hr' })
			continue
		}

		// 标题
		const h = line.match(/^(#{1,6})\s+(.*)$/)
		if (h) {
			flushPara()
			closeList()
			out.push({ type: 'h', level: h[1].length, segs: parseInline(h[2].trim()) })
			continue
		}

		// 引用
		if (/^>\s?/.test(line)) {
			flushPara()
			closeList()
			out.push({ type: 'quote', segs: parseInline(line.replace(/^>\s?/, '').trim()) })
			continue
		}

		// 无序列表
		const ul = line.match(/^[-*+]\s+(.*)$/)
		if (ul) {
			flushPara()
			if (listType !== 'ul') { listType = 'ul'; order = 0 }
			out.push({ type: 'ul', segs: parseInline(ul[1].trim()) })
			continue
		}

		// 有序列表
		const ol = line.match(/^(\d+)[.)]\s+(.*)$/)
		if (ol) {
			flushPara()
			if (listType !== 'ol') { listType = 'ol'; order = 0 }
			order = parseInt(ol[1], 10) || order + 1
			out.push({ type: 'ol', order, segs: parseInline(ol[2].trim()) })
			continue
		}

		// 普通段落行（连续行合并为同一段，保留换行）
		closeList()
		para.push(line)
	}
	flushPara()
	closeList()
	return out
})
</script>

<style lang="scss" scoped>
.mr-md {
	font-size: 24rpx;
	line-height: 1.8;
	color: #33443f;
	word-break: break-word;
	overflow-wrap: anywhere;
	white-space: pre-wrap;
}
.mr-md-p {
	margin: 0 0 12rpx;
}
.mr-md-p:last-child {
	margin-bottom: 0;
}
.mr-md-h {
	font-weight: 700;
	color: #1e2d2a;
	margin: 18rpx 0 10rpx;
	line-height: 1.5;
}
.mr-md-h:first-child {
	margin-top: 0;
}
.mr-md-h1 { font-size: 30rpx; }
.mr-md-h2 { font-size: 28rpx; }
.mr-md-h3 { font-size: 26rpx; }
.mr-md-h4,
.mr-md-h5,
.mr-md-h6 { font-size: 24rpx; }
.mr-md-li {
	display: flex;
	flex-direction: row;
	align-items: flex-start;
	margin: 4rpx 0;
}
.mr-md-dot {
	flex: 0 0 auto;
	width: 30rpx;
	color: #1d9c8c;
	font-weight: 700;
	line-height: 1.8;
}
.mr-md-num {
	flex: 0 0 auto;
	min-width: 34rpx;
	color: #1d9c8c;
	font-weight: 700;
	line-height: 1.8;
}
.mr-md-li-body {
	flex: 1;
	min-width: 0;
}
.mr-md-quote {
	border-left: 6rpx solid #bfe3dc;
	background: #f1faf8;
	border-radius: 0 10rpx 10rpx 0;
	padding: 10rpx 16rpx;
	margin: 8rpx 0;
	color: #556763;
}
.mr-md-hr {
	height: 1rpx;
	background: #e4eeeb;
	margin: 16rpx 0;
}
.mr-md-strong {
	font-weight: 700;
	color: #1e2d2a;
}
.mr-md-em {
	font-style: italic;
}
.mr-md-code {
	font-family: 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, monospace;
	font-size: 21rpx;
	background: #eef4f2;
	color: #0f766e;
	border-radius: 6rpx;
	padding: 2rpx 8rpx;
}

/* 深色/彩色气泡（如用户消息） */
.mr-md--dark {
	color: #fff;
}
.mr-md--dark .mr-md-h,
.mr-md--dark .mr-md-strong {
	color: #fff;
}
.mr-md--dark .mr-md-dot,
.mr-md--dark .mr-md-num {
	color: #d6f5ef;
}
.mr-md--dark .mr-md-quote {
	background: rgba(255, 255, 255, 0.14);
	border-left-color: rgba(255, 255, 255, 0.5);
	color: #f2fffc;
}
.mr-md--dark .mr-md-code {
	background: rgba(255, 255, 255, 0.18);
	color: #fff;
}
</style>
