export const zhDict = {
  // Brand & Shell
  "app.name": "Drone",
  "nav.home": "首页",
  "nav.projects": "项目",
  "nav.conversation": "对话",
  "nav.knowledge": "知识与记忆",
  "nav.literature": "文献",
  "nav.slides": "演示",
  "nav.squadron": "编队与日程",
  "nav.ops": "编队与日程",
  "nav.settings": "设置",
  "nav.resources": "资源库",
  "nav.commandPalette": "命令面板",
  "nav.newSession": "新建研究",
  "nav.sessions": "研究会话",

  // Home
  "home.greeting.morning": "早安，开始今天的研究",
  "home.greeting.afternoon": "午后好，继续推进手头的课题",
  "home.greeting.evening": "晚上好，梳理今天的实验与文献",
  "home.composer.placeholder": "输入科研问题、实验设计或 @ 指定研究助手…",
  "home.composer.submit": "开始研究",
  "home.composer.queue": "加入队列",
  "home.composer.dispatch": "派发助手",
  "home.composer.stop": "停止",

  // Conversation & Process
  "chat.streaming": "正在整理分析结果…",
  "chat.completed": "已完成本轮分析",
  "chat.aborted": "已中止当前回合",
  "chat.retry": "重试",
  "chat.copy": "复制",
  "chat.copied": "已复制",
  "chat.tokens": "{count} tokens",
  "chat.contextUsage": "上下文占用",
  "chat.askCard.title": "需要你的确认",
  "chat.askCard.submit": "提交回答",
  "chat.permission.title": "等待操作审批",
  "chat.permission.deny": "拒绝",
  "chat.permission.once": "仅这一次",
  "chat.permission.session": "本会话允许",
  "chat.permission.always": "本项目总是",
  "chat.handoff.title": "编队交接产物",

  // Knowledge & Literature
  "knowledge.title": "知识库与笔记",
  "knowledge.searchPlaceholder": "检索笔记、基因符号或实验结论…",
  "knowledge.diffPreview": "保存前差异预览",
  "knowledge.save": "保存修改",
  "knowledge.saved": "已保存到知识库",
  "literature.title": "文献检索与核验",
  "literature.searchPlaceholder": "搜索标题、作者、DOI 或物种…",
  "literature.verified": "引文已核验",
  "literature.pending": "待核验",
  "literature.conflict": "字段冲突",
  "literature.preview": "打开预览",

  // Ops Drawer
  "ops.bots": "助手编队",
  "ops.projects": "课题空间",
  "ops.jobs": "算力作业",
  "ops.schedules": "定时巡航",
  "ops.status.running": "运行中",
  "ops.status.queued": "排队中",
  "ops.status.completed": "已完成",
  "ops.status.blocked": "等待确认",
  "ops.status.failed": "执行失败",
  "ops.status.idle": "空闲",

  // Settings
  "settings.title": "扩展与设置",
  "settings.appearance": "语言与偏好",
  "settings.providers": "模型与连接",
  "settings.language": "界面语言",
  "settings.language.zh": "简体中文",
  "settings.language.en": "English",
  "settings.close": "关闭",

  // Primitives & Common
  "common.confirm": "确认",
  "common.cancel": "取消",
  "common.close": "关闭",
  "common.search": "搜索",
  "common.all": "全部",
  "common.empty": "暂无内容",
  "common.loading": "正在加载…",
  "common.readonly": "只读模式",
  "common.collaborate": "协作模式",

} as const;

export type I18nKey = keyof typeof zhDict;
