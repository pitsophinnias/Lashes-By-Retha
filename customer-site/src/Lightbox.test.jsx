import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import Lightbox from './Lightbox.jsx'

const image = (n) => ({ type: 'image', url: `https://example.com/${n}.jpg`, alt: `Photo ${n}` })

describe('Lightbox', () => {
  test('renders a single image with no counter or arrows', () => {
    const onClose = vi.fn()
    render(<Lightbox items={[image(1)]} onClose={onClose} />)
    expect(screen.getByAltText('Photo 1')).toBeInTheDocument()
    expect(screen.queryByText(/of/)).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Next image')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Previous image')).not.toBeInTheDocument()
  })

  test('shows a "1 of 3" counter and the first image when there are multiple items', () => {
    const onClose = vi.fn()
    render(<Lightbox items={[image(1), image(2), image(3)]} onClose={onClose} />)
    expect(screen.getByText('1 of 3')).toBeInTheDocument()
    expect(screen.getByAltText('Photo 1')).toBeInTheDocument()
  })

  test('the Next arrow advances to the next image and wraps around', () => {
    const onClose = vi.fn()
    render(<Lightbox items={[image(1), image(2), image(3)]} onClose={onClose} />)
    fireEvent.click(screen.getByLabelText('Next image'))
    expect(screen.getByText('2 of 3')).toBeInTheDocument()
    expect(screen.getByAltText('Photo 2')).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('Next image'))
    fireEvent.click(screen.getByLabelText('Next image'))
    expect(screen.getByText('1 of 3')).toBeInTheDocument()
  })

  test('the Previous arrow wraps back to the last image', () => {
    const onClose = vi.fn()
    render(<Lightbox items={[image(1), image(2), image(3)]} onClose={onClose} />)
    fireEvent.click(screen.getByLabelText('Previous image'))
    expect(screen.getByText('3 of 3')).toBeInTheDocument()
  })

  test('ArrowRight and ArrowLeft keys navigate between images', () => {
    const onClose = vi.fn()
    render(<Lightbox items={[image(1), image(2), image(3)]} onClose={onClose} />)
    fireEvent.keyDown(document, { key: 'ArrowRight' })
    expect(screen.getByText('2 of 3')).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'ArrowLeft' })
    expect(screen.getByText('1 of 3')).toBeInTheDocument()
  })

  test('a left swipe advances to the next image, a right swipe goes back', () => {
    const onClose = vi.fn()
    render(<Lightbox items={[image(1), image(2), image(3)]} onClose={onClose} />)
    const media = screen.getByAltText('Photo 1').parentElement

    fireEvent.touchStart(media, { touches: [{ clientX: 200, clientY: 100 }] })
    fireEvent.touchEnd(media, { changedTouches: [{ clientX: 100, clientY: 100 }] })
    expect(screen.getByText('2 of 3')).toBeInTheDocument()

    fireEvent.touchStart(media, { touches: [{ clientX: 100, clientY: 100 }] })
    fireEvent.touchEnd(media, { changedTouches: [{ clientX: 200, clientY: 100 }] })
    expect(screen.getByText('1 of 3')).toBeInTheDocument()
  })

  test('a mostly-vertical touch gesture is not treated as a swipe', () => {
    const onClose = vi.fn()
    render(<Lightbox items={[image(1), image(2)]} onClose={onClose} />)
    const media = screen.getByAltText('Photo 1').parentElement
    fireEvent.touchStart(media, { touches: [{ clientX: 100, clientY: 100 }] })
    fireEvent.touchEnd(media, { changedTouches: [{ clientX: 110, clientY: 250 }] })
    expect(screen.getByText('1 of 2')).toBeInTheDocument()
  })

  test('renders a video with controls for a video item', () => {
    const onClose = vi.fn()
    render(<Lightbox items={[{ type: 'video', url: 'https://example.com/clip.mp4', alt: 'Clip' }]} onClose={onClose} />)
    const video = document.querySelector('video')
    expect(video).toBeTruthy()
    expect(video).toHaveAttribute('src', 'https://example.com/clip.mp4')
    expect(video).toHaveAttribute('controls')
  })

  test('the Escape key closes the viewer', async () => {
    const onClose = vi.fn()
    render(<Lightbox items={[image(1)]} onClose={onClose} />)
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  test('the close (X) button closes the viewer', async () => {
    const onClose = vi.fn()
    render(<Lightbox items={[image(1)]} onClose={onClose} />)
    fireEvent.click(screen.getByLabelText('Close'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  test('clicking the backdrop closes the viewer, but clicking the image itself does not', async () => {
    const onClose = vi.fn()
    render(<Lightbox items={[image(1)]} onClose={onClose} />)

    fireEvent.click(screen.getByAltText('Photo 1'))
    // give any async close a chance to (not) happen
    await new Promise((r) => setTimeout(r, 0))
    expect(onClose).not.toHaveBeenCalled()

    fireEvent.click(document.querySelector('.hbh-lightbox-backdrop'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  test('the browser back button closes the viewer', async () => {
    const onClose = vi.fn()
    render(<Lightbox items={[image(1)]} onClose={onClose} />)
    window.dispatchEvent(new PopStateEvent('popstate'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
  })

  test('locks body scroll while open', () => {
    const onClose = vi.fn()
    const { unmount } = render(<Lightbox items={[image(1)]} onClose={onClose} />)
    expect(document.body.style.overflow).toBe('hidden')
    unmount()
    expect(document.body.style.overflow).not.toBe('hidden')
  })
})
