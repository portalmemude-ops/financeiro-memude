import type { IconAliases, IconProps } from 'vuetify'

/* eslint-disable regex/invalid */
import checkboxChecked from '@images/svg/checkbox-checked.svg'
import checkboxIndeterminate from '@images/svg/checkbox-indeterminate.svg'
import checkboxUnchecked from '@images/svg/checkbox-unchecked.svg'
import radioChecked from '@images/svg/radio-checked.svg'
import radioUnchecked from '@images/svg/radio-unchecked.svg'

const customIcons: Record<string, unknown> = {
  'mdi-checkbox-blank-outline': checkboxUnchecked,
  'mdi-checkbox-marked': checkboxChecked,
  'mdi-minus-box': checkboxIndeterminate,
  'mdi-radiobox-marked': radioChecked,
  'mdi-radiobox-blank': radioUnchecked,
}

const aliases: Partial<IconAliases> = {
  info: 'lucide-circle-alert',
  success: 'lucide-circle-check',
  warning: 'lucide-triangle-alert',
  error: 'lucide-circle-alert',
  calendar: 'lucide-calendar',
  collapse: 'lucide-chevron-up',
  complete: 'lucide-check',
  cancel: 'lucide-x',
  close: 'lucide-x',
  delete: 'lucide-circle-x',
  clear: 'lucide-x',
  prev: 'lucide-chevron-left',
  next: 'lucide-chevron-right',
  delimiter: 'lucide-circle',
  sort: 'lucide-arrow-up',
  expand: 'lucide-chevron-down',
  menu: 'lucide-menu',
  subgroup: 'lucide-chevron-down',
  dropdown: 'lucide-chevron-down',
  edit: 'lucide-pencil',
  ratingEmpty: 'lucide-star',
  ratingFull: 'lucide-star',
  ratingHalf: 'lucide-star-half',
  loading: 'lucide-refresh-cw',
  first: 'lucide-skip-back',
  last: 'lucide-skip-forward',
  unfold: 'lucide-columns-2',
  file: 'lucide-paperclip',
  plus: 'lucide-plus',
  minus: 'lucide-minus',
  sortAsc: 'lucide-arrow-up',
  sortDesc: 'lucide-arrow-down',
}
/* eslint-enable */

export const iconify = {
  component: (props: IconProps) => {
    // Load custom SVG directly instead of going through icon component
    if (typeof props.icon === 'string') {
      const iconComponent = customIcons[props.icon]

      if (iconComponent)
        return h(iconComponent)
    }

    return h(
      props.tag,
      {
        ...props,

        // As we are using class based icons
        class: [props.icon],

        // Remove used props from DOM rendering
        tag: undefined,
        icon: undefined,
      },
    )
  },
}

export const icons = {
  defaultSet: 'iconify',
  aliases,
  sets: {
    iconify,
  },
}
