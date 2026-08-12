import { beforeEach, describe, expect, it, vi } from 'vitest'

const queryV2Mock = vi.hoisted(() => vi.fn())

vi.mock('@/lib/logging/core', () => ({ logInfo: vi.fn(), logError: vi.fn() }))
vi.mock('@/lib/async-submit', () => ({ queryFalStatus: vi.fn() }))
vi.mock('@/lib/async-task-utils', () => ({
  queryGeminiBatchStatus: vi.fn(),
  querySeedanceVideoStatus: vi.fn(),
  queryGoogleVideoStatus: vi.fn(),
}))
vi.mock('@/lib/api-config', () => ({
  getProviderConfig: vi.fn(async () => ({
    id: 'minimax',
    name: 'MiniMax',
    apiKey: 'test-key',
    baseUrl: 'https://api.minimax.io/v1',
  })),
  getUserModels: vi.fn(),
}))
vi.mock('@/lib/openai-compat-template-runtime', () => ({
  buildRenderedTemplateRequest: vi.fn(),
  buildTemplateVariables: vi.fn(),
  normalizeResponseJson: vi.fn(),
  readJsonPath: vi.fn(),
}))
vi.mock('@/lib/model-config-contract', () => ({ composeModelKey: vi.fn() }))
vi.mock('@/lib/providers/minimax/video-v2', () => ({
  queryMinimaxVideoV2Task: queryV2Mock,
  resolveMinimaxVideoApiRoot: vi.fn(() => 'https://api.minimax.io'),
}))

import { parseExternalId, pollAsyncTask } from '@/lib/async-poll'

describe('MiniMax v2 async polling', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('parses the v2 marker and returns the task video URL', async () => {
    queryV2Mock.mockResolvedValueOnce({
      task: {
        id: 'task-1',
        model: 'MiniMax-H3',
        status: 'succeeded',
        content: { url: 'https://cdn.example/video.mp4' },
      },
    })

    expect(parseExternalId('MINIMAX:VIDEO:V2:task-1')).toMatchObject({
      provider: 'MINIMAX',
      type: 'VIDEO',
      apiVersion: 'v2',
      requestId: 'task-1',
    })
    const result = await pollAsyncTask('MINIMAX:VIDEO:V2:task-1', 'user-1')

    expect(queryV2Mock).toHaveBeenCalledWith({
      apiKey: 'test-key',
      baseUrl: 'https://api.minimax.io/v1',
      taskId: 'task-1',
    })
    expect(result).toEqual({
      status: 'completed',
      videoUrl: 'https://cdn.example/video.mp4',
      resultUrl: 'https://cdn.example/video.mp4',
    })
  })

  it('maps queued v2 tasks to pending', async () => {
    queryV2Mock.mockResolvedValueOnce({
      task: { id: 'task-2', model: 'MiniMax-H3', status: 'queued' },
    })

    await expect(pollAsyncTask('MINIMAX:VIDEO:V2:task-2', 'user-1')).resolves.toEqual({ status: 'pending' })
  })
})
