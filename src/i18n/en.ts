import type { I18nKey } from "./zh";

export const enDict: Record<I18nKey, string> = {
  // Brand & Shell
  "app.name": "Drone",
  "app.tagline": "Quiet Monochrome Research Workbench",
  "nav.home": "Home",
  "nav.projects": "Projects",
  "nav.conversation": "Conversation",
  "nav.knowledge": "Knowledge & Memory",
  "nav.literature": "Literature",
  "nav.squadron": "Squadron & Schedule",
  "nav.ops": "Squadron & Schedule",
  "nav.settings": "Extensions & Settings",
  "nav.commandPalette": "Command Palette",
  "nav.newSession": "New Research",
  "nav.sessions": "Sessions",

  // Home
  "home.greeting.morning": "Good morning, ready for today's research",
  "home.greeting.afternoon": "Good afternoon, continue your analysis",
  "home.greeting.evening": "Good evening, review today's findings",
  "home.composer.placeholder": "Ask a research question, design an assay, or @ a squadron bot…",
  "home.composer.submit": "Start Research",
  "home.composer.queue": "Queue",
  "home.composer.dispatch": "Dispatch Bot",
  "home.composer.stop": "Stop",

  // Conversation & Process
  "chat.streaming": "Synthesizing analysis…",
  "chat.completed": "Analysis round completed",
  "chat.aborted": "Current turn aborted",
  "chat.retry": "Retry",
  "chat.copy": "Copy",
  "chat.copied": "Copied",
  "chat.tokens": "{count} tokens",
  "chat.contextUsage": "Context Usage",
  "chat.askCard.title": "Clarification Needed",
  "chat.askCard.submit": "Submit Answer",
  "chat.permission.title": "Approval Required",
  "chat.permission.deny": "Deny",
  "chat.permission.once": "Once",
  "chat.permission.session": "This Session",
  "chat.permission.always": "Always in Project",
  "chat.handoff.title": "Squadron Handoff",

  // Knowledge & Literature
  "knowledge.title": "Knowledge & Notes",
  "knowledge.searchPlaceholder": "Search notes, gene symbols, or conclusions…",
  "knowledge.diffPreview": "Pre-save Diff Preview",
  "knowledge.save": "Save Changes",
  "knowledge.saved": "Saved to Knowledge Vault",
  "literature.title": "Literature & Verification",
  "literature.searchPlaceholder": "Search title, author, DOI, or species…",
  "literature.verified": "Verified",
  "literature.pending": "Pending",
  "literature.conflict": "Conflict",
  "literature.preview": "Open Preview",

  // Ops Drawer
  "ops.bots": "Insect Squadron",
  "ops.projects": "Project Spaces",
  "ops.jobs": "Compute Jobs",
  "ops.schedules": "Schedules",
  "ops.status.running": "Running",
  "ops.status.queued": "Queued",
  "ops.status.completed": "Completed",
  "ops.status.blocked": "Needs Approval",
  "ops.status.failed": "Failed",
  "ops.status.idle": "Idle",

  // Settings
  "settings.title": "Extensions & Settings",
  "settings.appearance": "Language & Preferences",
  "settings.providers": "Models & Connections",
  "settings.language": "Language",
  "settings.language.zh": "简体中文",
  "settings.language.en": "English",
  "settings.close": "Close",

  // Primitives & Common
  "common.confirm": "Confirm",
  "common.cancel": "Cancel",
  "common.close": "Close",
  "common.search": "Search",
  "common.all": "All",
  "common.empty": "Nothing here yet",
  "common.loading": "Loading…",
  "common.readonly": "Read-only",
  "common.collaborate": "Collaborate",

};
