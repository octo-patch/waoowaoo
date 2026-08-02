import { logInfo as _ulogInfo, logError as _ulogError } from '@/lib/logging/core'
/**
 * MiniMax video generator.
 */

import { BaseVideoGenerator, VideoGenerateParams, GenerateResult } from './base'
import { getProviderConfig } from '@/lib/api-config'
import { normalizeToBase64ForGeneration } from '@/lib/media/outbound-image'

const MINIMAX_V1_BASE_URL = 'https://api.minimaxi.com/v1'
const MINIMAX_V2_BASE_URL = 'https://api.minimaxi.com/v2'
type MinimaxVideoGenerationMode = 'normal' | 'firstlastframe'
type MinimaxApiVersion = 'v1' | 'v2'
type MinimaxResolution = '512P' | '720P' | '768P' | '1080P' | '2K'

interface MinimaxVideoOptions {
    modelId?: string
    duration?: number
    resolution?: string
    generationMode?: MinimaxVideoGenerationMode
    generateAudio?: boolean
    lastFrameImageUrl?: string
}

interface MinimaxResolutionDurationRule {
    resolution: MinimaxResolution
    durations: readonly number[]
    durationRange?: {
        min: number
        max: number
    }
}

interface MinimaxVideoModelSpec {
    apiModel: string
    apiVersion: MinimaxApiVersion
    supportsImageInput: boolean
    supportsFirstLastFrame: boolean
    supportsAudioOutput: boolean
    normalRules: readonly MinimaxResolutionDurationRule[]
    firstLastFrameRules?: readonly MinimaxResolutionDurationRule[]
}

const MINIMAX_VIDEO_MODEL_SPECS: Record<string, MinimaxVideoModelSpec> = {
    'minimax-h3': {
        apiModel: 'MiniMax-H3',
        apiVersion: 'v2',
        supportsImageInput: true,
        supportsFirstLastFrame: true,
        supportsAudioOutput: true,
        normalRules: [
            { resolution: '2K', durations: [], durationRange: { min: 4, max: 15 } },
        ],
        firstLastFrameRules: [
            { resolution: '2K', durations: [], durationRange: { min: 4, max: 15 } },
        ],
    },
    'minimax-hailuo-2.3': {
        apiModel: 'MiniMax-Hailuo-2.3',
        apiVersion: 'v1',
        supportsImageInput: true,
        supportsFirstLastFrame: false,
        supportsAudioOutput: false,
        normalRules: [
            { resolution: '768P', durations: [6, 10] },
            { resolution: '1080P', durations: [6] },
        ],
    },
    'minimax-hailuo-2.3-fast': {
        apiModel: 'MiniMax-Hailuo-2.3-Fast',
        apiVersion: 'v1',
        supportsImageInput: true,
        supportsFirstLastFrame: false,
        supportsAudioOutput: false,
        normalRules: [
            { resolution: '768P', durations: [6, 10] },
            { resolution: '1080P', durations: [6] },
        ],
    },
    'minimax-hailuo-02': {
        apiModel: 'MiniMax-Hailuo-02',
        apiVersion: 'v1',
        supportsImageInput: true,
        supportsFirstLastFrame: true,
        supportsAudioOutput: false,
        normalRules: [
            { resolution: '512P', durations: [6, 10] },
            { resolution: '768P', durations: [6, 10] },
            { resolution: '1080P', durations: [6] },
        ],
        firstLastFrameRules: [
            { resolution: '768P', durations: [6, 10] },
            { resolution: '1080P', durations: [6] },
        ],
    },
    't2v-01': {
        apiModel: 'T2V-01',
        apiVersion: 'v1',
        supportsImageInput: false,
        supportsFirstLastFrame: false,
        supportsAudioOutput: false,
        normalRules: [
            { resolution: '720P', durations: [6] },
        ],
    },
    't2v-01-director': {
        apiModel: 'T2V-01-Director',
        apiVersion: 'v1',
        supportsImageInput: false,
        supportsFirstLastFrame: false,
        supportsAudioOutput: false,
        normalRules: [
            { resolution: '720P', durations: [6] },
        ],
    },
}

function isNonEmptyString(value: unknown): value is string {
    return typeof value === 'string' && value.trim().length > 0
}

function getVideoModelSpec(modelId: string): MinimaxVideoModelSpec {
    const spec = MINIMAX_VIDEO_MODEL_SPECS[modelId]
    if (!spec) {
        throw new Error(`MINIMAX_VIDEO_OPTION_VALUE_UNSUPPORTED: modelId=${modelId}`)
    }
    return spec
}

function normalizeGenerationMode(raw: unknown): MinimaxVideoGenerationMode {
    if (raw === undefined || raw === null || raw === '') return 'normal'
    if (raw === 'normal' || raw === 'firstlastframe') return raw
    throw new Error(`MINIMAX_VIDEO_OPTION_VALUE_UNSUPPORTED: generationMode=${String(raw)}`)
}

function normalizeResolution(raw: string): MinimaxResolution {
    const normalized = raw.trim().toLowerCase()
    if (normalized.includes('512')) return '512P'
    if (normalized.includes('768')) return '768P'
    if (normalized.includes('720')) return '720P'
    if (normalized.includes('1080')) return '1080P'
    if (normalized.includes('2k')) return '2K'
    throw new Error(`MINIMAX_VIDEO_OPTION_VALUE_UNSUPPORTED: resolution=${raw}`)
}

function pickRulesByMode(
    modelId: string,
    spec: MinimaxVideoModelSpec,
    mode: MinimaxVideoGenerationMode,
): readonly MinimaxResolutionDurationRule[] {
    if (mode === 'normal') return spec.normalRules
    if (!spec.supportsFirstLastFrame) {
        throw new Error(`MINIMAX_VIDEO_OPTION_UNSUPPORTED: generationMode=${mode} for ${modelId}`)
    }
    return spec.firstLastFrameRules || []
}

function validateResolutionAndDuration(input: {
    modelId: string
    rules: readonly MinimaxResolutionDurationRule[]
    resolution?: MinimaxResolution
    duration?: number
}) {
    const { modelId, rules, resolution, duration } = input
    if (rules.length === 0) {
        throw new Error(`MINIMAX_VIDEO_OPTION_UNSUPPORTED: no rules for ${modelId}`)
    }

    if (resolution) {
        const matchedResolutionRule = rules.find((rule) => rule.resolution === resolution)
        if (!matchedResolutionRule) {
            throw new Error(`MINIMAX_VIDEO_OPTION_VALUE_UNSUPPORTED: resolution=${resolution} for ${modelId}`)
        }
        if (typeof duration !== 'number') return
        if (matchedResolutionRule.durationRange) {
            if (!Number.isInteger(duration) || duration < matchedResolutionRule.durationRange.min || duration > matchedResolutionRule.durationRange.max) {
                throw new Error(
                    `MINIMAX_VIDEO_OPTION_VALUE_UNSUPPORTED: duration=${duration} for resolution=${resolution} in ${modelId}`,
                )
            }
            return
        }
        if (!matchedResolutionRule.durations.includes(duration)) {
            throw new Error(
                `MINIMAX_VIDEO_OPTION_VALUE_UNSUPPORTED: duration=${duration} for resolution=${resolution} in ${modelId}`,
            )
        }
        return
    }

    if (typeof duration !== 'number') return

    const supportsDuration = rules.some((rule) => {
        if (rule.durationRange) {
            return Number.isInteger(duration) && duration >= rule.durationRange.min && duration <= rule.durationRange.max
        }
        return rule.durations.includes(duration)
    })
    if (!supportsDuration) {
        throw new Error(`MINIMAX_VIDEO_OPTION_VALUE_UNSUPPORTED: duration=${duration} for ${modelId}`)
    }
}

function buildMinimaxV2Content(input: {
    prompt: string
    firstFrameImage?: string
    lastFrameImage?: string
}): Array<Record<string, string>> {
    const content: Array<Record<string, string>> = []
    if (!isNonEmptyString(input.prompt)) {
        throw new Error('MINIMAX_VIDEO_OPTION_REQUIRED: prompt')
    }
    content.push({ type: 'text', text: input.prompt })
    if (input.firstFrameImage) {
        content.push({ type: 'image_url', image_url: input.firstFrameImage, role: 'first_frame' })
    }
    if (input.lastFrameImage) {
        content.push({ type: 'image_url', image_url: input.lastFrameImage, role: 'last_frame' })
    }
    if (content.length === 0) {
        throw new Error('MINIMAX_VIDEO_OPTION_REQUIRED: prompt or firstFrameImage')
    }
    return content
}

// ==================== 视频生成器 ====================

export class MinimaxVideoGenerator extends BaseVideoGenerator {
    protected async doGenerate(params: VideoGenerateParams): Promise<GenerateResult> {
        const { userId, imageUrl, prompt = '', options = {} } = params

        const { apiKey } = await getProviderConfig(userId, 'minimax')
        const {
            modelId,
            duration,
            resolution,
            generationMode: rawGenerationMode,
            generateAudio,
            lastFrameImageUrl,
        } = options as MinimaxVideoOptions
        if (!modelId) {
            throw new Error('MINIMAX_VIDEO_OPTION_REQUIRED: modelId')
        }
        const modelSpec = getVideoModelSpec(modelId)
        const inferredGenerationMode: MinimaxVideoGenerationMode = isNonEmptyString(lastFrameImageUrl)
            ? 'firstlastframe'
            : 'normal'
        const generationMode = rawGenerationMode === undefined
            ? inferredGenerationMode
            : normalizeGenerationMode(rawGenerationMode)
        if (rawGenerationMode !== undefined && generationMode !== inferredGenerationMode) {
            throw new Error(`MINIMAX_VIDEO_OPTION_VALUE_UNSUPPORTED: generationMode=${String(rawGenerationMode)}`)
        }
        const resolvedRules = pickRulesByMode(modelId, modelSpec, generationMode)
        const normalizedResolution = resolution ? normalizeResolution(resolution) : modelSpec.apiVersion === 'v2' ? '2K' : undefined
        const hasFirstFrameImage = isNonEmptyString(imageUrl)
        if (modelSpec.apiVersion === 'v2' && typeof duration !== 'number') {
            throw new Error(`MINIMAX_VIDEO_OPTION_REQUIRED: duration for ${modelId}`)
        }
        validateResolutionAndDuration({
            modelId,
            rules: resolvedRules,
            resolution: normalizedResolution,
            duration,
        })

        if (generateAudio === true && !modelSpec.supportsAudioOutput) {
            throw new Error(`MINIMAX_VIDEO_OPTION_UNSUPPORTED: generateAudio for ${modelId}`)
        }
        if (generateAudio !== undefined && typeof generateAudio !== 'boolean') {
            throw new Error(`MINIMAX_VIDEO_OPTION_VALUE_UNSUPPORTED: generateAudio=${String(generateAudio)}`)
        }
        if (generationMode === 'firstlastframe' && !isNonEmptyString(lastFrameImageUrl)) {
            throw new Error('MINIMAX_VIDEO_OPTION_REQUIRED: lastFrameImageUrl')
        }
        if (generationMode === 'normal' && lastFrameImageUrl !== undefined) {
            throw new Error('MINIMAX_VIDEO_OPTION_UNSUPPORTED: lastFrameImageUrl for normal mode')
        }
        if (generationMode === 'firstlastframe' && !hasFirstFrameImage) {
            throw new Error('MINIMAX_VIDEO_OPTION_REQUIRED: firstFrameImage')
        }
        if (
            modelId === 'minimax-hailuo-02'
            && generationMode === 'normal'
            && normalizedResolution === '512P'
            && !hasFirstFrameImage
        ) {
            throw new Error('MINIMAX_VIDEO_OPTION_REQUIRED: firstFrameImage for resolution=512P')
        }

        const allowedOptionKeys = new Set([
            'provider',
            'modelId',
            'modelKey',
            'duration',
            'resolution',
            'generationMode',
            'generateAudio',
            'lastFrameImageUrl',
            'aspectRatio',
        ])
        for (const [key, value] of Object.entries(options)) {
            if (value === undefined) continue
            if (!allowedOptionKeys.has(key)) {
                throw new Error(`MINIMAX_VIDEO_OPTION_UNSUPPORTED: ${key}`)
            }
        }

        const logPrefix = `[MiniMax Video ${modelId}]`
        if (modelSpec.apiVersion === 'v2' && !isNonEmptyString(prompt)) {
            throw new Error('MINIMAX_VIDEO_OPTION_REQUIRED: prompt')
        }

        const firstFrameDataUrl = modelSpec.supportsImageInput && hasFirstFrameImage
            ? imageUrl.startsWith('data:') ? imageUrl : await normalizeToBase64ForGeneration(imageUrl)
            : undefined
        const lastFrameDataUrl = generationMode === 'firstlastframe' && isNonEmptyString(lastFrameImageUrl)
            ? lastFrameImageUrl.startsWith('data:') ? lastFrameImageUrl : await normalizeToBase64ForGeneration(lastFrameImageUrl)
            : undefined

        const requestBody: Record<string, unknown> = modelSpec.apiVersion === 'v2'
            ? {
                model: modelSpec.apiModel,
                content: buildMinimaxV2Content({
                    prompt,
                    firstFrameImage: firstFrameDataUrl,
                    lastFrameImage: lastFrameDataUrl,
                }),
                resolution: normalizedResolution,
                duration,
            }
            : {
                model: modelSpec.apiModel,
                prompt: prompt,
                prompt_optimizer: true,
                ...(typeof duration === 'number' ? { duration } : {}),
                ...(normalizedResolution ? { resolution: normalizedResolution } : {}),
                ...(firstFrameDataUrl ? { first_frame_image: firstFrameDataUrl } : {}),
                ...(lastFrameDataUrl ? { last_frame_image: lastFrameDataUrl } : {}),
            }

        _ulogInfo(
            `${logPrefix} 提交任务，mode=${generationMode}，duration=${duration ?? '(provider default)'}s，resolution=${normalizedResolution ?? '(provider default)'}`,
        )

        try {
            const response = await fetch(
                modelSpec.apiVersion === 'v2'
                    ? `${MINIMAX_V2_BASE_URL}/video_generation`
                    : `${MINIMAX_V1_BASE_URL}/video_generation`,
                {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${apiKey}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify(requestBody)
                },
            )

            if (!response.ok) {
                const errorText = await response.text()
                _ulogError(`${logPrefix} API请求失败:`, response.status, errorText)
                throw new Error(`MiniMax API Error: ${response.status} - ${errorText}`)
            }

            const data = await response.json()

            // 检查响应
            if (data.base_resp?.status_code !== 0) {
                const errMsg = data.base_resp?.status_msg || '未知错误'
                _ulogError(`${logPrefix} 任务提交失败:`, errMsg)
                throw new Error(`MiniMax: ${errMsg}`)
            }

            const taskId = data.task_id
            if (!taskId) {
                _ulogError(`${logPrefix} 响应中缺少 task_id:`, data)
                throw new Error('MiniMax未返回task_id')
            }

            _ulogInfo(`${logPrefix} 任务已提交，task_id=${taskId}`)

            return {
                success: true,
                async: true,
                requestId: taskId,
                externalId: modelSpec.apiVersion === 'v2'
                    ? `MINIMAX:VIDEO:v2:${taskId}`
                    : `MINIMAX:VIDEO:${taskId}`
            }
        } catch (error: unknown) {
            _ulogError(`${logPrefix} 生成失败:`, error)
            throw error
        }
    }
}
