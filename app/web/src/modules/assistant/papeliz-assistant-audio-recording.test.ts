import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  convertPapelizAudioToSpeechWavPieces,
  PapelizAssistantAudioRecordingError,
  papelizAssistantAudioDecodeByteLimit,
  papelizAssistantAudioDurationLimitSeconds,
  readPapelizAudioDurationSeconds,
} from './papeliz-assistant-audio-recording'

afterEach(() => {
  vi.unstubAllGlobals()
})

function createSizedAudioBlob(reportedByteSize: number): { audioBlob: Blob; arrayBufferSpy: ReturnType<typeof vi.fn> } {
  const audioBlob = new Blob([Uint8Array.from([0x52, 0x49, 0x46, 0x46])], { type: 'audio/wav' })
  Object.defineProperty(audioBlob, 'size', { value: reportedByteSize })
  const arrayBufferSpy = vi.fn(async () => new ArrayBuffer(4))
  Object.defineProperty(audioBlob, 'arrayBuffer', { value: arrayBufferSpy })
  return { audioBlob, arrayBufferSpy }
}

describe('audio decode size and duration limits', () => {
  it('refuses audio files over 100 MB before reading bytes into memory', async () => {
    const { audioBlob, arrayBufferSpy } = createSizedAudioBlob(papelizAssistantAudioDecodeByteLimit + 1)
    await expect(readPapelizAudioDurationSeconds(audioBlob)).rejects.toThrow(PapelizAssistantAudioRecordingError)
    await expect(convertPapelizAudioToSpeechWavPieces(audioBlob, 60)).rejects.toThrow(/over 100 MB/)
    expect(arrayBufferSpy).not.toHaveBeenCalled()
  })

  it('refuses decoded audio longer than 2 hours before allocating a resampling OfflineAudioContext', async () => {
    const constructedSampleCounts: number[] = []
    class FakeOfflineAudioContext {
      destination = {}
      constructor(_channelCount: number, sampleCount: number, _sampleRate: number) {
        constructedSampleCounts.push(sampleCount)
      }
      async decodeAudioData(): Promise<AudioBuffer> {
        return { duration: papelizAssistantAudioDurationLimitSeconds + 1 } as AudioBuffer
      }
    }
    vi.stubGlobal('OfflineAudioContext', FakeOfflineAudioContext)
    const smallAudioBlob = new Blob([Uint8Array.from([0x52, 0x49, 0x46, 0x46])], { type: 'audio/wav' })

    await expect(readPapelizAudioDurationSeconds(smallAudioBlob)).rejects.toThrow(/longer than 2 hours/)
    await expect(convertPapelizAudioToSpeechWavPieces(smallAudioBlob, 60)).rejects.toThrow(/longer than 2 hours/)
    // Only the 1-sample decode contexts were created; no multi-hour resampling buffer was allocated.
    expect(constructedSampleCounts).toEqual([1, 1])
  })

  it('converts valid audio within the size and duration limits into speech WAV pieces', async () => {
    const renderedSamples = new Float32Array(16_000)
    class FakeOfflineAudioContext {
      destination = {}
      async decodeAudioData(): Promise<AudioBuffer> {
        return { duration: 1 } as AudioBuffer
      }
      createBufferSource() {
        return { buffer: null, connect: () => undefined, start: () => undefined }
      }
      async startRendering() {
        return { getChannelData: () => renderedSamples }
      }
    }
    vi.stubGlobal('OfflineAudioContext', FakeOfflineAudioContext)
    const smallAudioBlob = new Blob([Uint8Array.from([0x52, 0x49, 0x46, 0x46])], { type: 'audio/wav' })

    expect(await readPapelizAudioDurationSeconds(smallAudioBlob)).toBe(1)
    const wavPieces = await convertPapelizAudioToSpeechWavPieces(smallAudioBlob, 60)
    expect(wavPieces).toHaveLength(1)
    expect(wavPieces[0]?.type).toBe('audio/wav')
  })
})
