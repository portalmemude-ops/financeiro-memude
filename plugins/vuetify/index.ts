import { createVuetify } from 'vuetify'
import { VBtn } from 'vuetify/components/VBtn'
import { pt } from 'vuetify/locale'
import defaults from './defaults'
import { icons } from './icons'
import { themes } from './theme'

// Styles

import '@core/scss/template/libs/vuetify/index.scss'
import 'vuetify/styles'
import '../../assets/styles/memude.scss'

export default defineNuxtPlugin(nuxtApp => {
  // Tema escolhido pelo usuário (cookie gravado pelo botão claro/escuro).
  const savedTheme = useCookie('memude-theme').value === 'dark' ? 'dark' : 'light'

  const vuetify = createVuetify({
    // O servidor não sabe o tamanho da tela: desenha a versão de computador
    // (onde a operação acontece) e o navegador ajusta no celular. Evita o
    // "pulo" do menu lateral a cada página aberta.
    ssr: { clientWidth: 1280, clientHeight: 800 },
    aliases: {
      IconBtn: VBtn,
    },
    defaults,
    icons,

    // Textos internos do Vuetify (paginação, ordenar, "sem dados") em português.
    locale: {
      locale: 'pt',
      fallback: 'pt',
      messages: { pt },
    },
    theme: {
      defaultTheme: savedTheme,
      themes,
    },
  })

  nuxtApp.vueApp.use(vuetify)
})
