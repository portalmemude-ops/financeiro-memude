// ============================================================================
// Aviso único da aplicação (canto inferior). Toda tela que salva algo usa
// `notify.success(...)` / `notify.error(erro)` em vez de manter o próprio
// VSnackbar, e o componente AppNotify (no app.vue) mostra a mensagem.
// ============================================================================

export type NotifyTone = 'success' | 'error' | 'info'

interface NotifyState {
  open: boolean
  text: string
  tone: NotifyTone
}

/** Mensagem amigável a partir de qualquer erro (Error, string, resposta do $fetch). */
export function errorMessage(error: unknown, fallback = 'Não foi possível concluir a operação.'): string {
  if (!error)
    return fallback
  if (typeof error === 'string')
    return error
  const data = (error as { data?: { message?: string; statusMessage?: string } }).data
  const message = data?.message || data?.statusMessage || (error as Error).message

  return message?.trim() || fallback
}

export function useNotify() {
  const state = useState<NotifyState>('app-notify', () => ({ open: false, text: '', tone: 'success' }))

  function show(text: string, tone: NotifyTone = 'success') {
    state.value = { open: true, text, tone }
  }

  return {
    state,
    show,
    success: (text: string) => show(text, 'success'),
    info: (text: string) => show(text, 'info'),
    error: (error: unknown, fallback?: string) => show(errorMessage(error, fallback), 'error'),
  }
}
