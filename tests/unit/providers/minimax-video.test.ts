import { beforeEach, describe, expect, it, vi } from 'vitest'

const getProviderConfigMock = vi.hoisted(() => vi.fn(async () => ({
  id: 'minimax',
  apiKey: 'mm-key',
})))

const normalizeToBase64ForGenerationMock = vi.hoisted(() => vi.fn(async () => 'data:image/png;base64,QQ=='))

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock('@/lib/api-config', () => ({
  getProviderConfig: getProviderConfigMock,
}))

vi.mock('@/lib/media/outbound-image', () => ({
  normalizeToBase64ForGeneration: normalizeToBase64ForGenerationMock,
}))

import { MinimaxVideoGenerator } from '@/lib/generators/minimax'

describe('MinimaxVideoGenerator', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch)
  })

  it('submits i2v-01 image-to-video requests against the v1 endpoint', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        base_resp: { status_code: 0 },
        task_id: 'task-123',
      }),
    })

    const generator = new MinimaxVideoGenerator()
    const result = await generator.generate({
      userId: 'user-1',
      imageUrl: 'https://example.com/seed.png',
      prompt: 'Animate this scene',
      options: {
        modelId: 'i2v-01',
        duration: 6,
        resolution: '720p',
      },
    })

    expect(result).toEqual({
      success: true,
      async: true,
      requestId: 'task-123',
      externalId: 'MINIMAX:VIDEO:task-123',
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://api.minimaxi.com/v1/video_generation')
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string)).toEqual({
      model: 'I2V-01',
      prompt: 'Animate this scene',
      prompt_optimizer: true,
      duration: 6,
      resolution: '720P',
      first_frame_image: 'data:image/png;base64,QQ==',
    })
  })

  it('rejects i2v-01 requests without a first frame image', async () => {
    const generator = new MinimaxVideoGenerator()
    const result = await generator.generate({
      userId: 'user-1',
      imageUrl: '',
      prompt: 'Animate this scene',
      options: {
        modelId: 'i2v-01',
      },
    })

    expect(result.success).toBe(false)
    expect(result.error).toContain('MINIMAX_VIDEO_OPTION_REQUIRED: firstFrameImage for i2v-01')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
