import { afterEach, describe, expect, it, vi } from 'vitest'
import { createPapelizPdfExportPagePictureTools } from '../pdf-export/papeliz-pdf-export-assets'
import {
  fetchPapelizDocxExportWebPictureFromPage,
  fetchPapelizDocxExportWebPictureWithLimits,
  papelizDocxExportPictureFileByteLimit,
} from './papeliz-docx-export-pictures'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('fetchPapelizDocxExportWebPictureWithLimits', () => {
  it('streams a valid web picture within the byte cap and preserves its bytes and media type', async () => {
    vi.stubGlobal('document', {})
    const firstChunk = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    const secondChunk = new Uint8Array([0x0d, 0x0a, 0x1a, 0x0a])
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const pictureStream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(firstChunk)
            controller.enqueue(secondChunk)
            controller.close()
          },
        })
        return new Response(pictureStream, {
          status: 200,
          headers: { 'content-type': 'image/png; charset=binary', 'content-length': '8' },
        })
      }),
    )

    const fetchedBlob = await fetchPapelizDocxExportWebPictureWithLimits('https://pictures.example/ok.png', undefined, {
      pictureFileByteLimit: 16,
      webPictureTimeoutMilliseconds: 5_000,
    })
    expect(fetchedBlob).not.toBeNull()
    expect(fetchedBlob?.type).toBe('image/png; charset=binary')
    expect(new Uint8Array(await fetchedBlob!.arrayBuffer())).toEqual(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  })

  it('rejects immediately on an oversized Content-Length before reading any body bytes', async () => {
    vi.stubGlobal('document', {})
    let capturedAbortSignal: AbortSignal | undefined
    const getReaderSpy = vi.fn()
    const cancelBodySpy = vi.fn(async () => undefined)
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, requestInit?: RequestInit) => {
        capturedAbortSignal = requestInit?.signal ?? undefined
        return {
          ok: true,
          headers: new Headers({ 'content-length': String(papelizDocxExportPictureFileByteLimit + 1), 'content-type': 'image/png' }),
          body: { getReader: getReaderSpy, cancel: cancelBodySpy },
          blob: vi.fn(),
        } as unknown as Response
      }),
    )

    const fetchedBlob = await fetchPapelizDocxExportWebPictureFromPage('https://pictures.example/too-big.png', undefined)
    expect(fetchedBlob).toBeNull()
    expect(getReaderSpy).not.toHaveBeenCalled()
    expect(cancelBodySpy).toHaveBeenCalledTimes(1)
    expect(capturedAbortSignal?.aborted).toBe(true)
  })

  it('aborts mid-stream as soon as a chunked response exceeds the byte limit', async () => {
    vi.stubGlobal('document', {})
    let capturedAbortSignal: AbortSignal | undefined
    let pulledChunkCount = 0
    let isStreamCancelled = false
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, requestInit?: RequestInit) => {
        capturedAbortSignal = requestInit?.signal ?? undefined
        const oversizedChunkStream = new ReadableStream<Uint8Array>({
          pull(controller) {
            pulledChunkCount += 1
            controller.enqueue(new Uint8Array(40))
          },
          cancel() {
            isStreamCancelled = true
          },
        })
        return new Response(oversizedChunkStream, {
          status: 200,
          headers: { 'content-type': 'image/png' },
        })
      }),
    )

    const fetchedBlob = await fetchPapelizDocxExportWebPictureWithLimits('https://pictures.example/endless.png', undefined, {
      pictureFileByteLimit: 100,
      webPictureTimeoutMilliseconds: 5_000,
    })
    expect(fetchedBlob).toBeNull()
    expect(capturedAbortSignal?.aborted).toBe(true)
    expect(isStreamCancelled).toBe(true)
    // Stops immediately on the 3rd chunk (120 bytes > 100 bytes), never buffering an unbounded stream.
    expect(pulledChunkCount).toBeLessThanOrEqual(4)
  })

  it('aborts and returns null when the per-image timeout expires while waiting for headers or body chunks', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('document', {})

    // Stalled before headers arrive.
    let headerFetchSignal: AbortSignal | undefined
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, requestInit?: RequestInit) => {
        headerFetchSignal = requestInit?.signal ?? undefined
        return new Promise<Response>((_resolve, reject) => {
          headerFetchSignal?.addEventListener('abort', () => reject(new DOMException('Timed out', 'AbortError')), { once: true })
        })
      }),
    )
    const pendingHeaderFetch = fetchPapelizDocxExportWebPictureWithLimits('https://pictures.example/stalled-headers.png', undefined, {
      pictureFileByteLimit: 1024,
      webPictureTimeoutMilliseconds: 250,
    })
    await vi.advanceTimersByTimeAsync(250)
    expect(await pendingHeaderFetch).toBeNull()
    expect(headerFetchSignal?.aborted).toBe(true)

    // Stalled mid-stream after headers arrive.
    let bodyFetchSignal: AbortSignal | undefined
    let isStalledBodyCancelled = false
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, requestInit?: RequestInit) => {
        bodyFetchSignal = requestInit?.signal ?? undefined
        const stalledBodyStream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new Uint8Array([1, 2, 3, 4]))
          },
          cancel() {
            isStalledBodyCancelled = true
          },
        })
        return new Response(stalledBodyStream, { status: 200, headers: { 'content-type': 'image/png' } })
      }),
    )
    const pendingBodyFetch = fetchPapelizDocxExportWebPictureWithLimits('https://pictures.example/stalled-body.png', undefined, {
      pictureFileByteLimit: 1024,
      webPictureTimeoutMilliseconds: 250,
    })
    await vi.advanceTimersByTimeAsync(250)
    expect(await pendingBodyFetch).toBeNull()
    expect(bodyFetchSignal?.aborted).toBe(true)
    expect(isStalledBodyCancelled).toBe(true)
  })

  it('composes with a caller abort signal and safely falls back when response.body is unavailable', async () => {
    vi.stubGlobal('document', {})
    const callerAbortController = new AbortController()
    callerAbortController.abort()
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)

    expect(await fetchPapelizDocxExportWebPictureFromPage('https://pictures.example/cancelled.png', callerAbortController.signal)).toBeNull()
    expect(fetchSpy).not.toHaveBeenCalled()

    // Fallback path when a mock response provides blob() without a ReadableStream body.
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        headers: new Headers({ 'content-type': 'image/png' }),
        body: null,
        blob: async () => new Blob([new Uint8Array(64)], { type: 'image/png' }),
      }) as unknown as Response),
    )
    expect(
      await fetchPapelizDocxExportWebPictureWithLimits('https://pictures.example/fallback-oversized.png', undefined, {
        pictureFileByteLimit: 32,
      }),
    ).toBeNull()
    const validFallbackBlob = await fetchPapelizDocxExportWebPictureWithLimits('https://pictures.example/fallback-ok.png', undefined, {
      pictureFileByteLimit: 64,
    })
    expect(validFallbackBlob?.size).toBe(64)

    // PDF export reuses the exact same bounded web picture fetcher.
    expect(createPapelizPdfExportPagePictureTools().fetchDocxExportWebPicture).toBe(fetchPapelizDocxExportWebPictureFromPage)
  })
})
