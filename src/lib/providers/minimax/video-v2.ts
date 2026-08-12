export const MINIMAX_VIDEO_V2_MODEL = 'MiniMax-H3'
export const MINIMAX_VIDEO_V2_RESOLUTION = '2K'
export const MINIMAX_VIDEO_V2_DURATION_SECONDS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const
export const MINIMAX_VIDEO_V2_RATIOS = ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'] as const

const MINIMAX_CN_API_ROOT = 'https://api.minimaxi.com'
const MINIMAX_GLOBAL_API_ROOT = 'https://api.minimax.io'
const MINIMAX_VIDEO_V2_PATH = '/v2/video_generation'
const MINIMAX_VIDEO_V2_QUERY_PATH = '/v2/query/video_generation'

export type MinimaxVideoV2Duration = typeof MINIMAX_VIDEO_V2_DURATION_SECONDS[number]
export type MinimaxVideoV2Ratio = typeof MINIMAX_VIDEO_V2_RATIOS[number]
export type MinimaxVideoV2TaskStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled'

export type MinimaxVideoV2ContentItem =
  | { type: 'text'; text: string }
  | {
      type: 'image_url'
      image_url: { url: string }
      role?: 'first_frame' | 'last_frame' | 'reference_image'
    }
  | {
      type: 'video_url'
      video_url: { url: string }
      role: 'reference_video'
    }
  | {
      type: 'audio_url'
      audio_url: { url: string }
      role: 'reference_audio'
    }

export interface MinimaxVideoV2CreateRequest {
  model: typeof MINIMAX_VIDEO_V2_MODEL
  content: MinimaxVideoV2ContentItem[]
  resolution: typeof MINIMAX_VIDEO_V2_RESOLUTION
  duration: MinimaxVideoV2Duration
  ratio?: MinimaxVideoV2Ratio
  callback_url?: string
  aigc_watermark?: boolean
}

export interface MinimaxVideoV2Task {
  id: string
  model: string
  status: MinimaxVideoV2TaskStatus
  error?: {
    code?: string
    message?: string
  }
  content?: {
    url?: string
  }
  resolution?: string
  duration?: number
  usage?: {
    total_seconds?: number
    input_seconds?: number
    output_seconds?: number
    input_image_count?: number
  }
  ratio?: string
  task_type?: string
  modality?: string
}

export interface MinimaxVideoV2ListOptions {
  pageNum?: number
  pageSize?: number
  status?: MinimaxVideoV2TaskStatus
  taskIds?: string[]
  model?: string
  taskType?: 'generation' | 'h3_context_ir' | 'regeneration'
}

interface MinimaxVideoV2ClientOptions {
  apiKey: string
  baseUrl?: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function getApiErrorMessage(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined
  const error = value.error
  if (isRecord(error) && typeof error.message === 'string') return error.message
  if (typeof value.message === 'string') return value.message
  const baseResponse = value.base_resp
  if (isRecord(baseResponse) && typeof baseResponse.status_msg === 'string') {
    return baseResponse.status_msg
  }
  return undefined
}

export function resolveMinimaxVideoApiRoot(baseUrl?: string): string {
  const candidate = baseUrl?.trim() || `${MINIMAX_CN_API_ROOT}/v1`
  let origin: string
  try {
    origin = new URL(candidate).origin
  } catch {
    throw new Error('MINIMAX_VIDEO_BASE_URL_INVALID')
  }
  if (origin !== MINIMAX_CN_API_ROOT && origin !== MINIMAX_GLOBAL_API_ROOT) {
    throw new Error(`MINIMAX_VIDEO_BASE_URL_UNSUPPORTED: ${origin}`)
  }
  return origin
}

async function requestJson<T>(input: {
  apiKey: string
  url: string
  method?: 'GET' | 'POST' | 'DELETE'
  body?: unknown
}): Promise<T> {
  const response = await fetch(input.url, {
    method: input.method || 'GET',
    headers: {
      Authorization: `Bearer ${input.apiKey}`,
      ...(input.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(input.body === undefined ? {} : { body: JSON.stringify(input.body) }),
  })
  const data = await response.json().catch(() => undefined)
  if (!response.ok) {
    const message = getApiErrorMessage(data) || `HTTP ${response.status}`
    throw new Error(`MINIMAX_VIDEO_V2_API_ERROR: ${message}`)
  }
  return data as T
}

export async function createMinimaxVideoV2Task(
  options: MinimaxVideoV2ClientOptions & { request: MinimaxVideoV2CreateRequest },
): Promise<{ task_id: string }> {
  const apiRoot = resolveMinimaxVideoApiRoot(options.baseUrl)
  const data = await requestJson<{ task_id?: unknown }>({
    apiKey: options.apiKey,
    url: `${apiRoot}${MINIMAX_VIDEO_V2_PATH}`,
    method: 'POST',
    body: options.request,
  })
  if (typeof data.task_id !== 'string' || data.task_id.length === 0) {
    throw new Error('MINIMAX_VIDEO_V2_RESPONSE_INVALID: task_id')
  }
  return { task_id: data.task_id }
}

export async function queryMinimaxVideoV2Task(
  options: MinimaxVideoV2ClientOptions & { taskId: string },
): Promise<{ task: MinimaxVideoV2Task }> {
  const apiRoot = resolveMinimaxVideoApiRoot(options.baseUrl)
  const data = await requestJson<{ task?: MinimaxVideoV2Task }>({
    apiKey: options.apiKey,
    url: `${apiRoot}${MINIMAX_VIDEO_V2_QUERY_PATH}/${encodeURIComponent(options.taskId)}`,
  })
  if (!data.task || typeof data.task.id !== 'string' || typeof data.task.status !== 'string') {
    throw new Error('MINIMAX_VIDEO_V2_RESPONSE_INVALID: task')
  }
  return { task: data.task }
}

export async function listMinimaxVideoV2Tasks(
  options: MinimaxVideoV2ClientOptions & MinimaxVideoV2ListOptions,
): Promise<{ items: MinimaxVideoV2Task[]; total: number }> {
  const apiRoot = resolveMinimaxVideoApiRoot(options.baseUrl)
  const query = new URLSearchParams()
  if (options.pageNum !== undefined) query.set('page_num', String(options.pageNum))
  if (options.pageSize !== undefined) query.set('page_size', String(options.pageSize))
  if (options.status) query.set('filter.status', options.status)
  for (const taskId of options.taskIds || []) query.append('filter.task_ids', taskId)
  if (options.model) query.set('filter.model', options.model)
  if (options.taskType) query.set('filter.task_type', options.taskType)
  const suffix = query.size > 0 ? `?${query.toString()}` : ''
  const data = await requestJson<{ items?: unknown; total?: unknown }>({
    apiKey: options.apiKey,
    url: `${apiRoot}${MINIMAX_VIDEO_V2_QUERY_PATH}${suffix}`,
  })
  if (!Array.isArray(data.items) || typeof data.total !== 'number') {
    throw new Error('MINIMAX_VIDEO_V2_RESPONSE_INVALID: list')
  }
  return { items: data.items as MinimaxVideoV2Task[], total: data.total }
}

export async function deleteMinimaxVideoV2Task(
  options: MinimaxVideoV2ClientOptions & { taskId: string },
): Promise<{ task_id: string; action: 'cancelled' | 'deleted'; status: 'cancelled' | 'deleted' }> {
  const apiRoot = resolveMinimaxVideoApiRoot(options.baseUrl)
  const data = await requestJson<{
    task_id?: unknown
    action?: unknown
    status?: unknown
  }>({
    apiKey: options.apiKey,
    url: `${apiRoot}${MINIMAX_VIDEO_V2_PATH}/${encodeURIComponent(options.taskId)}`,
    method: 'DELETE',
  })
  if (
    typeof data.task_id !== 'string'
    || (data.action !== 'cancelled' && data.action !== 'deleted')
    || (data.status !== 'cancelled' && data.status !== 'deleted')
  ) {
    throw new Error('MINIMAX_VIDEO_V2_RESPONSE_INVALID: delete')
  }
  return {
    task_id: data.task_id,
    action: data.action,
    status: data.status,
  }
}
