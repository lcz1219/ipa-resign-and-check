<script setup lang="ts">
import { ref } from 'vue'
import ResignPanel from './components/ResignPanel.vue'
import CheckPanel from './components/CheckPanel.vue'
import OtaPanel from './components/OtaPanel.vue'
import PipelinePanel from './components/PipelinePanel.vue'

const activeTab = ref<'pipeline' | 'resign' | 'check' | 'ota'>('pipeline')
const lastOutputIpa = ref('')

const tabs = [
  { 
    key: 'pipeline' as const, 
    label: '一键发布', 
    icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3v18M19 3v18M5 12h14M9 8l3-3 3 3M9 16l3 3 3-3"/></svg>' 
  },
  { 
    key: 'resign' as const, 
    label: '重签名', 
    icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>' 
  },
  { 
    key: 'check' as const, 
    label: '验签', 
    icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><path d="M8 11h6M11 8v6"/></svg>' 
  },
  { 
    key: 'ota' as const, 
    label: '分发', 
    icon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>' 
  },
]

function onResignComplete(outputIpa: string) {
  lastOutputIpa.value = outputIpa
}
</script>

<template>
  <div class="app">
    <header class="app-header">
      <h1>IPA Tool</h1>
      <p class="app-subtitle">iOS 极速重签 · 验签 · 分发</p>
    </header>

    <nav class="tab-nav">
      <button
        v-for="tab in tabs"
        :key="tab.key"
        :class="['tab-btn', { active: activeTab === tab.key }]"
        @click="activeTab = tab.key"
      >
        <span class="tab-icon" v-html="tab.icon"></span>
        {{ tab.label }}
      </button>
    </nav>

    <main class="tab-content">
      <PipelinePanel v-show="activeTab === 'pipeline'" />
      <ResignPanel v-show="activeTab === 'resign'" @resign-complete="onResignComplete" />
      <CheckPanel v-show="activeTab === 'check'" :default-ipa="lastOutputIpa" />
      <OtaPanel v-show="activeTab === 'ota'" :default-ipa="lastOutputIpa" />
    </main>
  </div>
</template>

<style scoped>
.app {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  background-color: #121212;
  color: #ffffff;
}

.app-header {
  background-color: #1a1a1a;
  padding: 24px 32px;
  text-align: left;
  user-select: none;
  -webkit-app-region: drag;
  border-bottom: 1px solid #2a2a2a;
}

.app-header h1 {
  font-size: 22px;
  font-weight: 700;
  letter-spacing: 0.5px;
  color: #00c9a7;
  margin: 0;
}

.app-subtitle {
  font-size: 12px;
  color: #888888;
  margin-top: 6px;
}

.tab-nav {
  display: flex;
  background: #1a1a1a;
  border-bottom: 1px solid #2a2a2a;
  padding: 0 24px;
  user-select: none;
}

.tab-btn {
  flex: none;
  padding: 16px 24px;
  border: none;
  background: none;
  font-size: 14px;
  font-weight: 500;
  color: #888888;
  cursor: pointer;
  border-bottom: 2px solid transparent;
  transition: all 0.2s;
  display: flex;
  align-items: center;
  gap: 8px;
}

.tab-btn:hover {
  color: #e0e0e0;
}

.tab-btn.active {
  color: #00c9a7;
  border-bottom-color: #00c9a7;
}

.tab-icon {
  display: flex;
  align-items: center;
}

.tab-content {
  flex: 1;
  padding: 32px;
  overflow-y: auto;
  background-color: #121212;
}
</style>
