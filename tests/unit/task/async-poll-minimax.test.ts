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

vi.mock('@/lib/async-submit', () => ({
  queryFalStatus: vi.fn(),
}))

vi.mock('@/lib/async-task-utils', () => ({
  queryGeminiBatchStatus: vi.fn(),
  queryGoogleVideoStatus: vi.fn(),
  querySeedanceVideoStatus: vi.fn(),
}))

import { pollAsyncTask } from '@/lib/async-poll'

describe('MiniMax video v2 polling', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns the completed v2 content URL', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        task: {
          id: 'task-h3',
          status: 'Success',
          content: { url: 'https://video.example/h3.mp4' },
        },
      }),
    }))
    vi.stubGlobal('fetch', fetchMock as unknown as typeof fetch)

    const result = await pollAsyncTask('MINIMAX:VIDEO:v2:task-h3', 'user-1')

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.minimax.io/v2/query/video_generation/task-h3',
      { headers: { Authorization: 'Bearer mm-key' } },
    )
    expect(result).toEqual({
      status: 'completed',
      videoUrl: 'https://video.example/h3.mp4',
      imageUrl: undefined,
      resultUrl: 'https://video.example/h3.mp4',
      error: undefined,
    })
  })
})
