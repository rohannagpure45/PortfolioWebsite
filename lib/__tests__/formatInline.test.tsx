import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { formatInline } from '../formatInline'

const html = (text: string) => render(<p>{formatInline(text)}</p>).container.innerHTML

describe('formatInline', () => {
    it('leaves plain text alone', () => {
        expect(html('Just words.')).toBe('<p>Just words.</p>')
    })

    it('renders **bold**', () => {
        expect(html('A **big** deal')).toBe('<p>A <strong class="text-[#faf9f5]">big</strong> deal</p>')
    })

    it('renders [label](url) as an external link', () => {
        const p = render(<p>{formatInline('Code on [GitHub](https://github.com/x/y).')}</p>).container
        const a = p.querySelector('a')!
        expect(a.textContent).toBe('GitHub')
        expect(a.getAttribute('href')).toBe('https://github.com/x/y')
        expect(a.getAttribute('target')).toBe('_blank')
        expect(a.getAttribute('rel')).toBe('noopener noreferrer')
        expect(p.textContent).toBe('Code on GitHub.')
    })

    it('handles bold and several links in one line', () => {
        const p = render(<p>{formatInline('**Hi** [a](https://a.com) and [b](https://b.com)')}</p>).container
        expect(p.querySelector('strong')!.textContent).toBe('Hi')
        expect([...p.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['https://a.com', 'https://b.com'])
    })

    it('does not link non-http targets', () => {
        const p = render(<p>{formatInline('[x](javascript:alert(1))')}</p>).container
        expect(p.querySelector('a')).toBeNull()
        expect(p.textContent).toBe('[x](javascript:alert(1))')
    })
})
