import { afterEach, describe, expect, it, vi } from 'vitest'
import { papelizMicrophoneFirstAskSentence, startPapelizAssistantAudioRecording } from './papeliz-assistant-audio-recording'
import { papelizAssistantCallsFromPlaceName } from './papeliz-assistant-calls-from-place-name'
import { generatePapelizAssistantImages } from './papeliz-assistant-image-and-audio-client'
import { streamPapelizChatCompletion } from './papeliz-openai-compatible-client'

// This file runs as Papeliz for Android and iOS does: the Assistant's words name this phone and Papeliz, never a
// browser or a page. The web build's words stay checked in the Assistant's other tests.
vi.mock('virtual:papeliz-mobile-platform-availability', () => ({ isPapelizMobileApp: true }))

const testProviderConnection = {
  providerBaseUrl: 'https://papeliz-test-provider.invalid/v1/',
  providerApiKey: 'papeliz-test-key-not-a-real-key-0123456789',
  providerModelName: 'papeliz-test-image-model',
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the Assistant’s words in the phone app', () => {
  it('says the calls start from this phone', () => {
    expect(papelizAssistantCallsFromPlaceName).toBe('this phone')
  })

  it('asks whether the provider accepts calls from Papeliz, not from a browser', async () => {
    const providerErrorPromise = streamPapelizChatCompletion({
      providerConnection: { providerBaseUrl: 'https://provider.test/v1/', providerApiKey: 'test-key', providerModelName: 'test-model' },
      chatMessages: [{ role: 'user', content: 'Hi' }],
      fetchFunction: async () => {
        throw new TypeError('Failed to fetch')
      },
    })
    await expect(providerErrorPromise).rejects.toThrow(
      'Could not reach provider.test. Check the base URL and your connection, and that the provider accepts calls from Papeliz.',
    )
  })

  it('names Papeliz for a picture provider out of reach and a picture link it can’t download', async () => {
    const generateTestPictures = (fetchFunction: (requestUrl: string, requestInit: RequestInit) => Promise<Response>) =>
      generatePapelizAssistantImages({
        providerConnection: testProviderConnection,
        imageGenerationProviderPath: 'images/generations',
        imageSizeFieldStyle: 'size-text',
        imagePromptText: 'A red fox in snow',
        imageSizeValue: '1024x1024',
        generatedImageCount: 1,
        imageResponseFormatValue: 'b64_json',
        fetchFunction,
      })
    await expect(
      generateTestPictures(async () => {
        throw new TypeError('Failed to fetch')
      }),
    ).rejects.toThrow('Could not reach papeliz-test-provider.invalid. Check the base URL and your connection, and that the provider accepts calls from Papeliz.')
    await expect(
      generateTestPictures(async (requestUrl) => {
        if (requestUrl.startsWith('https://pictures.test/')) throw new TypeError('Failed to fetch')
        return Response.json({ data: [{ url: 'https://pictures.test/fox.png' }] })
      }),
    ).rejects.toThrow('The picture is at pictures.test, which doesn’t let Papeliz download it.')
  })

  it('says Papeliz asks for the microphone, and that it is allowed again in the phone’s settings for Papeliz', async () => {
    expect(papelizMicrophoneFirstAskSentence).toBe('Papeliz asks for the microphone the first time')
    vi.stubGlobal('MediaRecorder', class {})
    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: async () => {
          throw new DOMException('Permission denied', 'NotAllowedError')
        },
      },
    })
    await expect(startPapelizAssistantAudioRecording()).rejects.toThrow(
      'The microphone isn’t allowed for Papeliz. Allow it in the phone’s settings for Papeliz, or bring in an audio file.',
    )
  })

  it('says Papeliz can’t record audio on this phone where there is no recorder', async () => {
    vi.stubGlobal('MediaRecorder', undefined)
    await expect(startPapelizAssistantAudioRecording()).rejects.toThrow('Papeliz can’t record audio on this phone. Bring in an audio file instead.')
  })
})
