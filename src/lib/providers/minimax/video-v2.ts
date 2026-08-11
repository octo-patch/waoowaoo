export const MINIMAX_DEFAULT_API_BASE_URL = 'https://api.minimaxi.com/v1'

export const MINIMAX_OFFICIAL_API_BASE_URLS = [
  'https://api.minimax.io/v1',
  MINIMAX_DEFAULT_API_BASE_URL,
] as const

const MINIMAX_OFFICIAL_API_BASE_URL_SET = new Set<string>(MINIMAX_OFFICIAL_API_BASE_URLS)

export type MinimaxVideoV2ContentRole =
  | 'first_frame'
  | 'last_frame'
  | 'reference_image'
  | 'reference_video'
  | 'reference_audio'

export type MinimaxVideoV2Content =
  | {
    type: 'text'
    text: string
  }
  | {
    type: 'image_url' | 'video_url' | 'audio_url'
    url: string
    role: MinimaxVideoV2ContentRole
  }

export interface MinimaxVideoV2CreateInput {
  apiKey: string
  baseUrl?: string
  content: MinimaxVideoV2Content[]
  resolution: '2K'
  duration: number
  ratio?: 'adaptive' | '21:9' | '16:9' | '4:3' | '1:1' | '3:4' | '9:16'
  callbackUrl?: string
  aigcWatermark?: boolean
}

export interface MinimaxVideoV2Task {
  id?: string
  model?: string
  status?: string
  error?: unknown
  content?: {
    url?: string
  }
  resolution?: string
  duration?: number
  ratio?: string
  task_type?: string
  modality?: string
  usage?: {
    total_seconds?: number
    input_seconds?: number
    output_seconds?: number
    image_count?: number
  }
}

export interface MinimaxVideoV2ListInput {
  apiKey: string
  baseUrl?: string
  pageNum?: number
  pageSize?: number
  filter?: {
    status?: string
    taskIds?: string[]
    model?: string
    taskType?: string
  }
}

function trimTrailingSlash(value: string): string {
  return value.trim().replace(/\/+$/, '')
}

export function isMinimaxOfficialApiBaseUrl(value: string): boolean {
  return MINIMAX_OFFICIAL_API_BASE_URL_SET.has(trimTrailingSlash(value))
}

export function normalizeMinimaxApiBaseUrl(value?: string): string {
  if (!value) return MINIMAX_DEFAULT_API_BASE_URL
  const normalized = trimTrailingSlash(value)
  return isMinimaxOfficialApiBaseUrl(normalized)
    ? normalized
    : MINIMAX_DEFAULT_API_BASE_URL
}

function buildMinimaxVideoV2Url(baseUrl: string | undefined, path: string): string {
  const origin = new URL(normalizeMinimaxApiBaseUrl(baseUrl)).origin
  return `${origin}/v2${path}`
}

function validateMinimaxVideoV2CreateBody(input: MinimaxVideoV2CreateInput, body: Record<string, unknown>): void {
  if (!Number.isInteger(input.duration) || input.duration < 4 || input.duration > 15) {
    throw new Error('MINIMAX_VIDEO_V2_DURATION_INVALID')
  }

  const textItems = input.content.filter((item) => item.type === 'text')
  if (textItems.length === 0 || textItems.every((item) => !item.text.trim())) {
    throw new Error('MINIMAX_VIDEO_V2_TEXT_REQUIRED')
  }
  if (textItems.some((item) => item.text.length > 7000)) {
    throw new Error('MINIMAX_VIDEO_V2_TEXT_TOO_LONG')
  }

  const frameRoles = new Set<MinimaxVideoV2ContentRole>(['first_frame', 'last_frame'])
  const referenceRoles = new Set<MinimaxVideoV2ContentRole>([
    'reference_image', 'reference_video', 'reference_audio',
  ])
  const urlItems = input.content.filter((item) => item.type !== 'text')
  const hasFrameRole = urlItems.some((item) => frameRoles.has(item.role))
  const hasReferenceRole = urlItems.some((item) => referenceRoles.has(item.role))
  if (hasFrameRole && hasReferenceRole) {
    throw new Error('MINIMAX_VIDEO_V2_CONTENT_ROLES_CONFLICT')
  }

  const hasReferenceAudio = urlItems.some((item) => item.role === 'reference_audio')
  const hasReferenceImageOrVideo = urlItems.some(
    (item) => item.role === 'reference_image' || item.role === 'reference_video',
  )
  if (hasReferenceAudio && !hasReferenceImageOrVideo) {
    throw new Error('MINIMAX_VIDEO_V2_REFERENCE_AUDIO_REQUIRES_VISUAL_INPUT')
  }

  const bodyBytes = new TextEncoder().encode(JSON.stringify(body)).byteLength
  if (bodyBytes > 64 * 1024 * 1024) {
    throw new Error('MINIMAX_VIDEO_V2_REQUEST_TOO_LARGE')
  }
}

async function parseJsonResponse(response: Response): Promise<Record<string, unknown>> {
  const raw = await response.text()
  if (!raw) return {}

  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('MINIMAX_VIDEO_V2_RESPONSE_INVALID')
    }
    return parsed as Record<string, unknown>
  } catch {
    throw new Error('MINIMAX_VIDEO_V2_RESPONSE_INVALID_JSON')
  }
}

async function requestMinimaxVideoV2(
  url: string,
  apiKey: string,
  init?: RequestInit,
): Promise<Record<string, unknown>> {
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      ...init?.headers,
    },
  })
  const data = await parseJsonResponse(response)

  if (!response.ok) {
    throw new Error(`MINIMAX_VIDEO_V2_REQUEST_FAILED(${response.status})`)
  }
  return data
}

export async function createMinimaxVideoTaskV2(input: MinimaxVideoV2CreateInput): Promise<string> {
  const normalizedBaseUrl = normalizeMinimaxApiBaseUrl(input.baseUrl)
  const body: Record<string, unknown> = {
    model: 'MiniMax-H3',
    content: input.content,
    resolution: input.resolution,
    duration: input.duration,
  }
  if (input.ratio) body.ratio = input.ratio
  if (input.callbackUrl) body.callback_url = input.callbackUrl
  if (typeof input.aigcWatermark === 'boolean') {
    if (new URL(normalizedBaseUrl).hostname !== 'api.minimaxi.com') {
      throw new Error('MINIMAX_VIDEO_V2_WATERMARK_REGION_UNSUPPORTED')
    }
    body.aigc_watermark = input.aigcWatermark
  }
  validateMinimaxVideoV2CreateBody(input, body)

  const data = await requestMinimaxVideoV2(
    buildMinimaxVideoV2Url(normalizedBaseUrl, '/video_generation'),
    input.apiKey,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  )
  const taskId = typeof data.task_id === 'string' ? data.task_id.trim() : ''
  if (!taskId) {
    throw new Error('MINIMAX_VIDEO_V2_TASK_ID_MISSING')
  }
  return taskId
}

export async function queryMinimaxVideoTaskV2(input: {
  apiKey: string
  baseUrl?: string
  taskId: string
}): Promise<MinimaxVideoV2Task> {
  const data = await requestMinimaxVideoV2(
    buildMinimaxVideoV2Url(input.baseUrl, `/query/video_generation/${encodeURIComponent(input.taskId)}`),
    input.apiKey,
  )
  const task = data.task && typeof data.task === 'object' && !Array.isArray(data.task)
    ? data.task
    : data
  return task as MinimaxVideoV2Task
}

export async function listMinimaxVideoTasksV2(input: MinimaxVideoV2ListInput): Promise<Record<string, unknown>> {
  const url = new URL(buildMinimaxVideoV2Url(input.baseUrl, '/query/video_generation'))
  if (input.pageNum !== undefined) url.searchParams.set('page_num', String(input.pageNum))
  if (input.pageSize !== undefined) url.searchParams.set('page_size', String(input.pageSize))
  if (input.filter?.status) url.searchParams.set('filter[status]', input.filter.status)
  if (input.filter?.taskIds?.length) url.searchParams.set('filter[task_ids]', input.filter.taskIds.join(','))
  if (input.filter?.model) url.searchParams.set('filter[model]', input.filter.model)
  if (input.filter?.taskType) url.searchParams.set('filter[task_type]', input.filter.taskType)
  return await requestMinimaxVideoV2(url.toString(), input.apiKey)
}

export async function deleteMinimaxVideoTaskV2(input: {
  apiKey: string
  baseUrl?: string
  taskId: string
}): Promise<Record<string, unknown>> {
  return await requestMinimaxVideoV2(
    buildMinimaxVideoV2Url(input.baseUrl, `/video_generation/${encodeURIComponent(input.taskId)}`),
    input.apiKey,
    { method: 'DELETE' },
  )
}
