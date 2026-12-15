<script>
import { useUserStore } from './store/user'
import { useTaskStore } from './store/task'

export default {
	onLaunch() {
		// 恢复登录态（uni-id token 由 uniCloud 客户端 SDK 管理）
		const userStore = useUserStore()
		userStore.restore()

		// 恢复未完成任务的轮询（用户关闭页面后云端任务仍在运行）
		const taskStore = useTaskStore()
		taskStore.restorePolling()

		// 监听网络状态，弱网时给出轻提示
		uni.onNetworkStatusChange((res) => {
			if (!res.isConnected) {
				uni.showToast({ title: '网络已断开，任务将在恢复后继续', icon: 'none', duration: 2500 })
			}
		})
	},
	onShow() {
		const taskStore = useTaskStore()
		taskStore.refreshActiveTasks?.()
	},
	onHide() {
		// 页面隐藏时不停止云端任务，仅暂停前端轮询以节省资源
		const taskStore = useTaskStore()
		taskStore.pausePolling?.()
	}
}
</script>

<style lang="scss">
@import './styles/common.scss';
</style>
