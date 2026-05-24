<script setup lang="ts">
import { ref, computed } from 'vue'

const emit = defineEmits<{
  resignComplete: [outputIpa: string]
}>()

const inputIpa = ref('')
const p12Cert = ref('')
const p12Password = ref('')
const mobileProvision = ref('')
const outputIpa = ref('')
const loading = ref(false)
const log = ref('')
const result = ref<'success' | 'error' | null>(null)

const canSubmit = computed(() => inputIpa.value && p12Cert.value && mobileProvision.value && outputIpa.value && !loading.value)

async function browseFile(setter: (v: string) => void, title: string, extensions: string[]) {
  const file = await window.electronAPI.selectFile({
    title,
    filters: [{ name: title, extensions }],
  })
  if (file) setter(file)
}

async function browseOutput() {
  const dir = await window.electronAPI.selectOutputDir()
  if (dir) {
    const name = inputIpa.value.split('/').pop()?.replace('.ipa', '') || 'App'
    outputIpa.value = `${dir}/${name}_resigned.ipa`
  }
}

async function handleResign() {
  if (!canSubmit.value) return
  loading.value = true
  log.value = ''
  result.value = null

  try {
    const res = await window.electronAPI.resign({
      inputIpa: inputIpa.value,
      p12Cert: p12Cert.value,
      p12Password: p12Password.value,
      mobileProvision: mobileProvision.value,
      outputIpa: outputIpa.value,
    })
    log.value = res.log
    result.value = res.success ? 'success' : 'error'
    if (res.success) {
      emit('resignComplete', res.outputIpa)
    }
  } catch (err: any) {
    log.value = `异常: ${err.message}`
    result.value = 'error'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="panel">
    <h2 class="panel-title">
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 8px; vertical-align: -4px;"><path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
      IPA 重签名
    </h2>

    <div class="form-group">
      <label class="form-label">未签名 IPA 文件</label>
      <div class="file-input-row">
        <input type="text" readonly :value="inputIpa" placeholder="选择 .ipa 文件..." />
        <button class="btn btn-browse" @click="browseFile(v => inputIpa = v, '选择 IPA 文件', ['ipa'])">浏览</button>
      </div>
    </div>

    <div class="form-group">
      <label class="form-label">P12 证书文件</label>
      <div class="file-input-row">
        <input type="text" readonly :value="p12Cert" placeholder="选择 .p12 证书文件..." />
        <button class="btn btn-browse" @click="browseFile(v => p12Cert = v, '选择 P12 证书', ['p12'])">浏览</button>
      </div>
    </div>

    <div class="form-group">
      <label class="form-label">P12 证书密码（没有则留空）</label>
      <div class="file-input-row">
        <input type="password" v-model="p12Password" placeholder="输入证书密码..." />
      </div>
    </div>

    <div class="form-group">
      <label class="form-label">描述文件 (mobileprovision)</label>
      <div class="file-input-row">
        <input type="text" readonly :value="mobileProvision" placeholder="选择 .mobileprovision 文件..." />
        <button class="btn btn-browse" @click="browseFile(v => mobileProvision = v, '选择描述文件', ['mobileprovision'])">浏览</button>
      </div>
    </div>

    <div class="form-group">
      <label class="form-label">输出 IPA 路径</label>
      <div class="file-input-row">
        <input type="text" readonly :value="outputIpa" placeholder="选择输出目录..." />
        <button class="btn btn-browse" @click="browseOutput">选择目录</button>
      </div>
    </div>

    <div v-if="result" :class="['status-badge', result]" style="margin-bottom: 8px">
      {{ result === 'success' ? '重签名成功' : '重签名失败' }}
    </div>

    <button class="btn btn-primary" :disabled="!canSubmit" @click="handleResign">
      {{ loading ? '正在重签名...' : '开始重签名' }}
    </button>

    <div v-if="log" class="log-output">
      <div v-for="(line, i) in log.split('\n')" :key="i" :class="{ 'success-line': line.includes('✅'), 'error-line': line.includes('❌') }">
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

.file-input-row input[type="text"],
.file-input-row input[type="password"] {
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
