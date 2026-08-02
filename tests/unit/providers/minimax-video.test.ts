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

  it('submits H3 video requests against the v2 endpoint', async () => {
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
        modelId: 'minimax-h3',
        duration: 15,
        resolution: '2K',
      },
    })

    expect(result).toEqual({
      success: true,
      async: true,
      requestId: 'task-123',
      externalId: 'MINIMAX:VIDEO:v2:task-123',
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://api.minimaxi.com/v2/video_generation')
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string)).toEqual({
      model: 'MiniMax-H3',
      content: [
        { type: 'text', text: 'Animate this scene' },
        { type: 'image_url', image_url: 'data:image/png;base64,QQ==', role: 'first_frame' },
      ],
      resolution: '2K',
      duration: 15,
    })
  })

  it('rejects H3 requests without text', async () => {
    const generator = new MinimaxVideoGenerator()
    const result = await generator.generate({
      userId: 'user-1',
      imageUrl: 'https://example.com/seed.png',
      options: {
        modelId: 'minimax-h3',
        duration: 4,
      },
    })

    expect(result.success).toBe(false)
    expect(result.error).toContain('MINIMAX_VIDEO_OPTION_REQUIRED')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
