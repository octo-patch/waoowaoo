import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  createMinimaxVideoV2Task,
  deleteMinimaxVideoV2Task,
  listMinimaxVideoV2Tasks,
  queryMinimaxVideoV2Task,
} from '@/lib/providers/minimax/video-v2'

describe('MiniMax video v2 client', () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    globalThis.fetch = fetchMock as unknown as typeof fetch
  })

  it('uses the global create and query contracts', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ task_id: 'task-1' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          task: {
            id: 'task-1',
            model: 'MiniMax-H3',
            status: 'succeeded',
            content: { url: 'https://cdn.example/video.mp4' },
          },
        }),
      })

    const created = await createMinimaxVideoV2Task({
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
    const queried = await queryMinimaxVideoV2Task({
      apiKey: 'test-key',
      baseUrl: 'https://api.minimax.io/v2',
      taskId: created.task_id,
    })

    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://api.minimax.io/v2/video_generation')
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: 'POST' })
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({
      model: 'MiniMax-H3',
      resolution: '2K',
      duration: 15,
    })
    expect(fetchMock.mock.calls[1]?.[0]).toBe('https://api.minimax.io/v2/query/video_generation/task-1')
    expect(queried.task.content?.url).toBe('https://cdn.example/video.mp4')
  })

  it('uses the China list and delete contracts', async () => {
    fetchMock
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ items: [], total: 0 }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ task_id: 'task-2', action: 'cancelled', status: 'cancelled' }),
      })

    await listMinimaxVideoV2Tasks({
      apiKey: 'test-key',
      baseUrl: 'https://api.minimaxi.com/v1',
      pageNum: 1,
      pageSize: 20,
      status: 'queued',
      taskIds: ['task-2'],
      model: 'MiniMax-H3',
      taskType: 'generation',
    })
    const deleted = await deleteMinimaxVideoV2Task({
      apiKey: 'test-key',
      baseUrl: 'https://api.minimaxi.com/v1',
      taskId: 'task-2',
    })

    const listUrl = new URL(String(fetchMock.mock.calls[0]?.[0]))
    expect(listUrl.origin + listUrl.pathname).toBe('https://api.minimaxi.com/v2/query/video_generation')
    expect(listUrl.searchParams.get('filter.status')).toBe('queued')
    expect(listUrl.searchParams.getAll('filter.task_ids')).toEqual(['task-2'])
    expect(fetchMock.mock.calls[1]?.[0]).toBe('https://api.minimaxi.com/v2/video_generation/task-2')
    expect(fetchMock.mock.calls[1]?.[1]).toMatchObject({ method: 'DELETE' })
    expect(deleted.action).toBe('cancelled')
  })
})
