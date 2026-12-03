<script setup lang="ts">
import { isNavGroup, visibleNavigation } from './navigation'
import type { NavGroup, NavLink } from './navigation'
import { useAppStore } from '@/stores/app'

// Menu lateral no padrão do Connect: itens de 40 px, ativo em lilás com uma
// barra rosa encostada na borda, grupos recolhíveis que lembram o que estava
// aberto e abrem sozinhos quando a página atual está dentro deles.

const emit = defineEmits<{ navigate: [] }>()

const app = useAppStore()
const route = useRoute()

const entries = computed(() => visibleNavigation({
  isBroker: app.isBroker,
  isReadOnly: app.isReadOnly,
  canManageFinance: app.canManageFinance,
  isSuperAdmin: app.isSuperAdmin,
  isRealEstate: app.isRealEstate,
}))

const STORAGE_KEY = 'memude.financeiro.menu.abertos'
const opened = ref<string[]>([])

onMounted(() => {
  try {
    opened.value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
  }
  catch {
    opened.value = []
  }
})

const isActive = (link: NavLink) => route.path === link.to
const containsActive = (group: NavGroup) => group.children.some(isActive)
const isOpen = (group: NavGroup) => opened.value.includes(group.title) || containsActive(group)

function toggle(group: NavGroup) {
  opened.value = isOpen(group)
    ? opened.value.filter(title => title !== group.title)
    : [...opened.value, group.title]
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(opened.value))
  }
  catch { /* navegação privada: só não lembra */ }
}
</script>

<template>
  <nav
    class="app-nav"
    aria-label="Menu principal"
  >
    <template
      v-for="entry in entries"
      :key="entry.title"
    >
      <NuxtLink
        v-if="!isNavGroup(entry)"
        :to="entry.to"
        class="app-nav__item"
        :class="{ 'app-nav__item--active': isActive(entry) }"
        :aria-current="isActive(entry) ? 'page' : undefined"
        @click="emit('navigate')"
      >
        <VIcon
          :icon="entry.icon"
          size="18"
        />
        <span>{{ entry.title }}</span>
      </NuxtLink>

      <div
        v-else
        class="app-nav__group"
      >
        <button
          type="button"
          class="app-nav__item"
          :class="{ 'app-nav__item--within': containsActive(entry) && !isOpen(entry) }"
          :aria-expanded="isOpen(entry)"
          @click="toggle(entry)"
        >
          <VIcon
            :icon="entry.icon"
            size="18"
          />
          <span class="flex-grow-1 text-start">{{ entry.title }}</span>
          <VIcon
            icon="lucide-chevron-right"
            size="16"
            class="app-nav__chevron"
            :class="{ 'app-nav__chevron--open': isOpen(entry) }"
          />
        </button>
        <div
          v-show="isOpen(entry)"
          class="app-nav__children"
        >
          <NuxtLink
            v-for="child in entry.children"
            :key="child.to"
            :to="child.to"
            class="app-nav__item app-nav__item--child"
            :class="{ 'app-nav__item--active': isActive(child) }"
            :aria-current="isActive(child) ? 'page' : undefined"
            @click="emit('navigate')"
          >
            <VIcon
              :icon="child.icon"
              size="16"
            />
            <span>{{ child.title }}</span>
          </NuxtLink>
        </div>
      </div>
    </template>
  </nav>
</template>

<style lang="scss" scoped>
.app-nav {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-block: 16px;
  padding-inline: 12px;
}

.app-nav__item {
  position: relative;
  display: flex;
  align-items: center;
  border: 0;
  border-radius: 20px;
  background: transparent;
  block-size: 40px;
  color: rgb(var(--v-theme-muted-foreground));
  cursor: pointer;
  font: inherit;
  font-size: 0.875rem;
  font-weight: 600;
  gap: 12px;
  inline-size: 100%;
  padding-inline: 10px;
  text-decoration: none;
  transition: background-color 0.15s, color 0.15s;

  &:hover {
    background: rgb(var(--v-theme-muted));
    color: rgb(var(--v-theme-primary));
  }

  &:focus-visible {
    outline: 2px solid rgb(var(--v-theme-primary));
    outline-offset: 2px;
  }
}

.app-nav__item--active {
  background: rgb(var(--v-theme-accent));
  color: rgb(var(--v-theme-primary));
  font-weight: 700;

  // Barra rosa de 4 px na borda do menu, como no Connect.
  &::before {
    position: absolute;
    border-radius: 0 9999px 9999px 0;
    background: rgb(var(--v-theme-secondary));
    content: "";
    inline-size: 4px;
    inset-block: 6px;
    inset-inline-start: -12px;
  }
}

.app-nav__item--within {
  color: rgb(var(--v-theme-primary));
  font-weight: 700;
}

.app-nav__chevron {
  opacity: 0.7;
  transition: transform 0.2s;
}

.app-nav__chevron--open {
  transform: rotate(90deg);
}

.app-nav__children {
  display: flex;
  flex-direction: column;
  border-inline-start: 1px solid rgb(var(--v-theme-divider));
  gap: 2px;
  margin-block-start: 2px;
  margin-inline-start: 21px;
  padding-block-end: 4px;
  padding-inline-start: 8px;
}

.app-nav__item--child {
  block-size: 36px;

  &.app-nav__item--active::before {
    inline-size: 3px;
    inset-inline-start: -10px;
  }
}
</style>
