'use strict'

/**
 * mr-common 公共模块聚合入口。
 * 云对象中：const mr = require('mr-common')
 */
const util = require('./util')
const response = require('./response')
const config = require('./config')
const auth = require('./auth')
const task = require('./task')
const aiClient = require('./aiClient')
const stats = require('./stats')
const keywords = require('./keywords')

module.exports = {
	...util,
	...response,
	...config,
	...auth,
	...task,
	ai: aiClient,
	stats,
	keywords
}
