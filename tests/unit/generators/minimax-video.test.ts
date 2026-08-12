import { beforeEach, describe, expect, it, vi } from 'vitest'

const createTaskMock = vi.hoisted(() => vi.fn(
  async (input: { request: unknown }) => {
    void input
    return { task_id: 'h3-task' }
  },
))
const normalizeImageMock = vi.hoisted(() => vi.fn(async (url: string) => `data:image/png;base64,${url}`))

vi.mock('@/lib/logging/core', () => ({
  logInfo: vi.fn(),
  logError: vi.fn(),
  logWarn: vi.fn(),
}))

vi.mock('@/lib/api-config', () => ({
  getProviderConfig: vi.fn(async () => ({
    id: 'minimax',
    name: 'MiniMax',
    apiKey: 'test-key',
    baseUrl: 'https://api.minimax.io/v1',
  })),
}))

vi.mock('@/lib/media/outbound-image', () => ({
  normalizeToBase64ForGeneration: normalizeImageMock,
}))

vi.mock('@/lib/providers/minimax/video-v2', () => ({
  createMinimaxVideoV2Task: createTaskMock,
  MINIMAX_VIDEO_V2_DURATION_SECONDS: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  MINIMAX_VIDEO_V2_MODEL: 'MiniMax-H3',
  MINIMAX_VIDEO_V2_RATIOS: ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'],
  MINIMAX_VIDEO_V2_RESOLUTION: '2K',
  resolveMinimaxVideoApiRoot: vi.fn(() => 'https://api.minimax.io'),
}))

import { MinimaxVideoGenerator } from '@/lib/generators/minimax'

describe('MinimaxVideoGenerator H3 contract', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    createTaskMock.mockResolvedValue({ task_id: 'h3-task' })
  })

  it('submits a 2K text-to-video request through the v2 endpoint', async () => {
    const result = await new MinimaxVideoGenerator().generate({
      userId: 'user-1',
      imageUrl: '',
      prompt: 'A tracking shot through a forest',
      options: {
        modelId: 'minimax-h3',
        resolution: '2k',
        duration: 15,
        aspectRatio: '16:9',
        generateAudio: true,
      },
    })

    expect(result).toMatchObject({
      success: true,
      async: true,
      requestId: 'h3-task',
      externalId: 'MINIMAX:VIDEO:V2:h3-task',
    })
    expect(createTaskMock).toHaveBeenCalledWith({
      apiKey: 'test-key',
      baseUrl: 'https://api.minimax.io/v1',
      request: {
        model: 'MiniMax-H3',
        content: [{ type: 'text', text: 'A tracking shot through a forest' }],
        resolution: '2K',
        duration: 15,
        ratio: '16:9',
      },
    })
  })

  it('maps first and last frames into v2 content roles', async () => {
    const result = await new MinimaxVideoGenerator().generate({
      userId: 'user-1',
      imageUrl: 'https://images.example/first.png',
      prompt: 'Transition between the frames',
      options: {
        modelId: 'minimax-h3',
        resolution: '2K',
        duration: 4,
        generationMode: 'firstlastframe',
        lastFrameImageUrl: 'https://images.example/last.png',
        aspectRatio: '9:16',
      },
    })

    expect(result.success).toBe(true)
    expect(createTaskMock.mock.calls[0]?.[0]?.request).toMatchObject({
      content: [
        { type: 'text', text: 'Transition between the frames' },
        { type: 'image_url', role: 'first_frame' },
        { type: 'image_url', role: 'last_frame' },
      ],
      ratio: 'adaptive',
    })
    expect(normalizeImageMock).toHaveBeenCalledTimes(2)
  })

  it('rejects prompts longer than the v2 contract allows', async () => {
    const result = await new MinimaxVideoGenerator().generate({
      userId: 'user-1',
      imageUrl: '',
      prompt: 'x'.repeat(7_001),
      options: {
        modelId: 'minimax-h3',
        resolution: '2K',
        duration: 4,
        aspectRatio: '16:9',
      },
    })

    expect(result).toMatchObject({
      success: false,
      error: 'MINIMAX_VIDEO_OPTION_VALUE_UNSUPPORTED: prompt length > 7000',
    })
    expect(createTaskMock).not.toHaveBeenCalled()
  })
})
