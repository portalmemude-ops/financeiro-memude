import { createVuetify } from 'vuetify'
import { VBtn } from 'vuetify/components/VBtn'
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
    ssr: true,
    aliases: {
      IconBtn: VBtn,
    },
    defaults,
    icons,
    theme: {
      defaultTheme: savedTheme,
      themes,
    },
  })

  nuxtApp.vueApp.use(vuetify)
})
