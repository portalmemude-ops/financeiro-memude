<!--
  Anexos de um tipo (boletos ou comprovantes) de uma conta: lista os arquivos
  já guardados e permite acrescentar outros. Em conta já salva o envio é na
  hora; em conta nova, quem usa chama `upload(id)` depois de salvar.
-->
<script setup lang="ts">
import { useFinanceStore } from '@/stores/finance'
import { useAppStore } from '@/stores/app'
import type { Attachment, AttachmentKind } from '@/types/finance'

const props = withDefaults(defineProps<{
  entityType: 'payable' | 'receivable'
  entityId?: string
  kind: AttachmentKind
  label: string

  /** Referência guardada na própria conta, para anexos antigos ou links externos. */
  reference?: string

  /** Só mostra os arquivos, sem o campo de envio. */
  readonly?: boolean
}>(), {
  entityId: '',
  reference: '',
  readonly: false,
})

const emit = defineEmits<{
  'uploaded': [reference: string]
  'deleted': [reference: string]
}>()

const finance = useFinanceStore()
const app = useAppStore()
const notify = useNotify()
const uploader = ref<{ upload: (entityId?: string) => Promise<string | undefined>; hasPendingFile: () => boolean }>()

const files = computed(() => props.entityId ? finance.attachmentsOf(props.entityType, props.entityId, props.kind) : [])

// Link externo ou caminho antigo, sem registro próprio na lista de anexos.
const extraReference = computed(() => {
  const value = props.reference
  if (!value || finance.attachments.some(file => attachmentUrl(file.id) === value))
    return ''

  return attachmentHref(value, app.currentCompanyId)
})

const deleteTarget = ref<Attachment | null>(null)
const confirmDelete = ref(false)
const deleting = ref('')

function askDelete(file: Attachment) {
  deleteTarget.value = file
  confirmDelete.value = true
}

async function doDelete() {
  const file = deleteTarget.value
  if (!file)
    return
  deleting.value = file.id
  try {
    await $fetch(`/api/storage/attachments/${file.id}`, { method: 'DELETE' })
    finance.removeAttachment(file.id)
    emit('deleted', attachmentUrl(file.id))
    notify.success('Anexo excluído.')
  }
  catch (error) {
    notify.error(error, 'Não foi possível excluir o anexo.')
  }
  finally {
    deleting.value = ''
    deleteTarget.value = null
  }
}

defineExpose({
  upload: (entityId?: string) => uploader.value?.upload(entityId) ?? Promise.resolve(undefined),
  hasPendingFile: () => Boolean(uploader.value?.hasPendingFile()),
})
</script>

<template>
  <div>
    <FileUpload
      v-if="!readonly"
      ref="uploader"
      :entity-type="entityType"
      :entity-id="entityId"
      :kind="kind"
      :auto-upload="Boolean(entityId)"
      :label="label"
      :hint="entityId ? 'PDF, PNG ou JPEG, até 10 MB. Enviado na hora; pode anexar mais de um.' : 'PDF, PNG ou JPEG, até 10 MB. Enviado ao salvar a conta.'"
      persistent-hint
      @uploaded="emit('uploaded', $event)"
    />
    <div
      v-else-if="files.length || extraReference"
      class="text-caption text-medium-emphasis"
    >
      {{ label }}
    </div>
    <div
      v-for="file in files"
      :key="file.id"
      class="d-flex align-center gap-2 mt-1"
    >
      <VIcon
        icon="lucide-file-text"
        size="16"
      />
      <a
        :href="attachmentUrl(file.id)"
        target="_blank"
        rel="noopener noreferrer"
        class="text-body-2 text-primary text-break"
      >{{ file.originalName }}</a>
      <span class="text-caption text-disabled text-no-wrap">{{ formatDate(file.createdAt) }}</span>
      <IconBtn
        v-if="!readonly && app.canAdmin"
        size="x-small"
        color="error"
        :aria-label="`Excluir anexo ${file.originalName}`"
        :loading="deleting === file.id"
        @click="askDelete(file)"
      >
        <VIcon
          icon="lucide-trash-2"
          size="16"
        />
      </IconBtn>
    </div>
    <a
      v-if="extraReference"
      :href="extraReference"
      target="_blank"
      rel="noopener noreferrer"
      class="d-block mt-1 text-body-2 text-primary"
    >Abrir link anexado</a>

    <ConfirmDialog
      v-model="confirmDelete"
      title="Excluir anexo"
      :message="`O arquivo '${deleteTarget?.originalName}' será apagado em definitivo. Boletos e comprovantes são documentos de respaldo fiscal. Deseja continuar?`"
      confirm-text="Excluir"
      confirm-color="error"
      @confirm="doDelete"
    />
  </div>
</template>
