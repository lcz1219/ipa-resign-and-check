<script setup lang="ts">
import { ref } from 'vue'

const props = defineProps<{ defaultIpa: string }>()

const ipaPath = ref(props.defaultIpa || '')
const loading = ref(false)
const report = ref('')
const result = ref<'success' | 'error' | null>(null)

async function browseFile() {
  const file = await window.electronAPI.selectFile({
    title: '选择要验签的 IPA 文件',
    filters: [{ name: 'IPA 文件', extensions: ['ipa'] }],
  })
  if (file) ipaPath.value = file
}

async function handleCheck() {
  if (!ipaPath.value) return
  loading.value = true
  report.value = ''
  result.value = null

  try {
    const res = await window.electronAPI.check(ipaPath.value)
    report.value = res.report
    result.value = res.success ? 'success' : 'error'
  } catch (err: any) {
    report.value = `异常: ${err.message}`
    result.value = 'error'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="panel">
    <h2 class="panel-title">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 8px; vertical-align: -4px;"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><path d="M8 11h6M11 8v6"/></svg>
      IPA 签名验证
    </h2>

    <div class="form-group">
      <label class="form-label">已签名 IPA 文件</label>
      <div class="file-input-row">
        <input type="text" readonly :value="ipaPath" placeholder="选择要验证的 .ipa 文件..." />
        <button class="btn btn-browse" @click="browseFile">浏览</button>
      </div>
    </div>

    <div v-if="result" :class="['status-badge', result]" style="margin-bottom: 8px">
      {{ result === 'success' ? '签名验证通过' : '签名验证失败' }}
    </div>

    <button class="btn btn-primary" :disabled="!ipaPath || loading" @click="handleCheck">
      {{ loading ? '正在验签...' : '开始验签' }}
    </button>

    <div v-if="report" class="log-output">
      <div v-for="(line, i) in report.split('\n')" :key="i" :class="{ 'success-line': line.includes('✅'), 'error-line': line.includes('❌') }">
        {{ line }}
      </div>
    </div>
  </div>
</template>

<style scoped>
.panel {
  max-width: 700px;
  margin: 0 auto;
  color: #e0e0e0;
}

.panel-title {
  font-size: 18px;
  font-weight: 600;
  color: #00c9a7;
  margin-bottom: 24px;
}

.form-group {
  margin-bottom: 20px;
}

.form-label {
  display: block;
  font-size: 12px;
  font-weight: 600;
  color: #888;
  margin-bottom: 8px;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.file-input-row {
  display: flex;
  gap: 12px;
  align-items: center;
}

.file-input-row input[type="text"] {
  flex: 1;
  padding: 12px 16px;
  border: 1px solid #333;
  border-radius: 8px;
  font-size: 14px;
  background: #1e1e1e;
  color: #fff;
  outline: none;
  transition: border-color 0.2s;
}

.file-input-row input:focus {
  border-color: #00c9a7;
}

.btn {
  padding: 12px 24px;
  border: none;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s;
  white-space: nowrap;
}

.btn-browse {
  background: #2a2a2a;
  color: #b3b3b3;
  border: 1px solid #333;
}

.btn-browse:hover {
  background: #333;
  color: #fff;
}

.btn-primary {
  background: #00c9a7;
  color: #121212;
  width: 100%;
  font-size: 16px;
  margin-top: 12px;
}

.btn-primary:hover {
  background: #00b894;
  box-shadow: 0 4px 15px rgba(0, 201, 167, 0.2);
}

.btn-primary:disabled {
  background: #333;
  color: #666;
  cursor: not-allowed;
  box-shadow: none;
}

.status-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 20px;
  font-size: 13px;
  font-weight: 600;
  margin-top: 8px;
}

.status-badge.success {
  background: rgba(0, 201, 167, 0.1);
  color: #00c9a7;
  border: 1px solid rgba(0, 201, 167, 0.3);
}

.status-badge.error {
  background: rgba(255, 94, 87, 0.1);
  color: #ff5e57;
  border: 1px solid rgba(255, 94, 87, 0.3);
}

.log-output {
  margin-top: 24px;
  background: #0a0a0a;
  color: #b3b3b3;
  border-radius: 8px;
  padding: 16px;
  font-family: 'SF Mono', 'Menlo', 'Monaco', monospace;
  font-size: 12px;
  line-height: 1.6;
  max-height: 350px;
  overflow-y: auto;
  white-space: pre-wrap;
  word-break: break-all;
  border: 1px solid #222;
}

.log-output .success-line {
  color: #00c9a7;
}

.log-output .error-line {
  color: #ff5e57;
}
</style>
