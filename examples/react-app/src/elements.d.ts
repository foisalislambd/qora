import type { DetailedHTMLProps, HTMLAttributes } from 'react'

declare module 'react' {
  namespace JSX {
    interface IntrinsicElements {
      'qora-button': DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & { label?: string; balance?: 'show' | 'hide'; network?: 'show' | 'hide' }
    }
  }
}
