import { beforeEach, describe, expect, it, vi } from 'vitest'

const getProviderConfigMock = vi.hoisted(() => vi.fn(async () => ({
  id: 'minimax',
  name: 'MiniMax',
  apiKey: 'mm-key',
  baseUrl: 'https://api.minimax.io/v1',
})))

vi.mock('@/lib/api-config', () => ({
  getProviderConfig: getProviderConfigMock,
}))

vi.mock('@/lib/media/outbound-image', () => ({
  normalizeToBase64ForGeneration: vi.fn(async (url: string) => `data:image/png;base64,${url}`),
}))

import { MinimaxVideoGenerator } from '@/lib/generators/minimax'
import {
  deleteMinimaxVideoTaskV2,
  listMinimaxVideoTasksV2,
} from '@/lib/providers/minimax/video-v2'

describe('MiniMax video v2', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('submits MiniMax H3 first and last frame content to the regional v2 endpoint', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ task_id: 'task-h3' }),
    }))
    vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch)

    const result = await new MinimaxVideoGenerator().generate({
      userId: 'user-1',
      imageUrl: 'data:image/png;base64,first',
      prompt: 'A slow cinematic camera move',
      options: {
        provider: 'minimax',
        modelId: 'minimax-h3',
        modelKey: 'minimax::minimax-h3',
        generationMode: 'firstlastframe',
        lastFrameImageUrl: 'data:image/png;base64,last',
        resolution: '2K',
        duration: 15,
        aspectRatio: '16:9',
        generateAudio: true,
        callbackUrl: 'https://callback.example/video',
      },
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(call[0]).toBe('https://api.minimax.io/v2/video_generation')
    expect(call[1].method).toBe('POST')
    expect(call[1].headers).toEqual({
      Authorization: 'Bearer mm-key',
      'Content-Type': 'application/json',
    })
    expect(JSON.parse(String(call[1].body))).toEqual({
      model: 'MiniMax-H3',
      content: [
        { type: 'text', text: 'A slow cinematic camera move' },
        { type: 'image_url', url: 'data:image/png;base64,first', role: 'first_frame' },
        { type: 'image_url', url: 'data:image/png;base64,last', role: 'last_frame' },
      ],
      resolution: '2K',
      duration: 15,
      ratio: '16:9',
      callback_url: 'https://callback.example/video',
    })
    expect(result).toEqual({
      success: true,
      async: true,
      requestId: 'task-h3',
      externalId: 'MINIMAX:VIDEO:v2:task-h3',
    })
  })

  it('uses the v2 list and delete contract', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ items: [], total: 0 }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ task_id: 'task-h3', action: 'delete', status: 'success' }),
      })
    vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch)

    await listMinimaxVideoTasksV2({
      apiKey: 'mm-key',
      baseUrl: 'https://api.minimaxi.com/v1',
      pageNum: 2,
      pageSize: 20,
      filter: {
        status: 'Success',
        taskIds: ['task-h3'],
        model: 'MiniMax-H3',
        taskType: 'video_generation',
      },
    })
    await deleteMinimaxVideoTaskV2({
      apiKey: 'mm-key',
      baseUrl: 'https://api.minimaxi.com/v1',
      taskId: 'task-h3',
    })

    const listCall = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    const listUrl = new URL(listCall[0])
    expect(listUrl.origin + listUrl.pathname).toBe('https://api.minimaxi.com/v2/query/video_generation')
    expect(listUrl.searchParams.get('page_num')).toBe('2')
    expect(listUrl.searchParams.get('page_size')).toBe('20')
    expect(listUrl.searchParams.get('filter[status]')).toBe('Success')
    expect(listUrl.searchParams.get('filter[task_ids]')).toBe('task-h3')
    expect(listUrl.searchParams.get('filter[model]')).toBe('MiniMax-H3')
    expect(listUrl.searchParams.get('filter[task_type]')).toBe('video_generation')

    const deleteCall = fetchMock.mock.calls[1] as unknown as [string, RequestInit]
    expect(deleteCall[0]).toBe('https://api.minimaxi.com/v2/video_generation/task-h3')
    expect(deleteCall[1].method).toBe('DELETE')
  })
})
