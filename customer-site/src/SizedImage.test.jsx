import { render, screen, fireEvent } from '@testing-library/react'
import SizedImage from './SizedImage.jsx'

describe('SizedImage', () => {
  test('card variant requests the card/large sizes via src and srcset', () => {
    render(<SizedImage variant="card" src="/uploads/images/abc.jpg" alt="a lash set" />)
    const img = screen.getByRole('img', { name: 'a lash set' })
    expect(img).toHaveAttribute('src', '/uploads/images/abc-card.webp')
    expect(img).toHaveAttribute('srcset', '/uploads/images/abc-card.webp 600w, /uploads/images/abc-large.webp 1600w')
  })

  test('large variant requests just the large size, no srcset', () => {
    render(<SizedImage variant="large" src="/uploads/images/abc.jpg" alt="a lash set" />)
    const img = screen.getByRole('img', { name: 'a lash set' })
    expect(img).toHaveAttribute('src', '/uploads/images/abc-large.webp')
    expect(img).not.toHaveAttribute('srcset')
  })

  test('falls back to the original, with no srcset, once the generated size fails to load', () => {
    render(<SizedImage variant="card" src="/uploads/images/abc.jpg" alt="a lash set" />)
    const img = screen.getByRole('img', { name: 'a lash set' })
    expect(img).toHaveAttribute('src', '/uploads/images/abc-card.webp')

    fireEvent.error(img)

    expect(img).toHaveAttribute('src', '/uploads/images/abc.jpg')
    expect(img).not.toHaveAttribute('srcset')
  })

  test('an older image that never had sizes generated for it still renders, via the same fallback', () => {
    render(<SizedImage variant="large" src="/uploads/images/old-upload.jpg" alt="an older photo" />)
    const img = screen.getByRole('img', { name: 'an older photo' })
    fireEvent.error(img)
    expect(img).toHaveAttribute('src', '/uploads/images/old-upload.jpg')
  })

  test('resets the fallback state when the src prop changes to a new image', () => {
    const { rerender } = render(<SizedImage variant="card" src="/uploads/images/abc.jpg" alt="first" />)
    const img = screen.getByRole('img', { name: 'first' })
    fireEvent.error(img)
    expect(img).toHaveAttribute('src', '/uploads/images/abc.jpg')

    rerender(<SizedImage variant="card" src="/uploads/images/def.jpg" alt="first" />)
    expect(screen.getByRole('img', { name: 'first' })).toHaveAttribute('src', '/uploads/images/def-card.webp')
  })

  test('with no src at all, renders a plain img rather than deriving a broken url', () => {
    render(<SizedImage variant="card" src={null} alt="missing" />)
    const img = screen.getByRole('img', { name: 'missing' })
    expect(img).not.toHaveAttribute('src')
    expect(img).not.toHaveAttribute('srcset')
  })
})
