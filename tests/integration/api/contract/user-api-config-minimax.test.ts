import { beforeEach, describe, expect, it, vi } from 'vitest'
import { buildMockRequest } from '../../../helpers/request'
import {
  installAuthMocks,
  mockAuthenticated,
  resetAuthMockState,
} from '../../../helpers/auth'

const prismaMock = vi.hoisted(() => ({
  userPreference: {
    findUnique: vi.fn(),
    upsert: vi.fn(),
  },
}))

vi.mock('@/lib/prisma', () => ({
  prisma: prismaMock,
}))

vi.mock('@/lib/crypto-utils', () => ({
  encryptApiKey: vi.fn((value: string) => `enc:${value}`),
  decryptApiKey: vi.fn((value: string) => value.replace(/^enc:/, '')),
}))

vi.mock('@/lib/billing/mode', () => ({
  getBillingMode: vi.fn(async () => 'OFF'),
}))

describe('MiniMax provider endpoint contract', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    resetAuthMockState()
    prismaMock.userPreference.findUnique.mockResolvedValue({
      customProviders: null,
      customModels: null,
    })
    prismaMock.userPreference.upsert.mockResolvedValue({ id: 'pref-1' })
  })

  it('persists the official global endpoint', async () => {
    installAuthMocks()
    mockAuthenticated('user-1')
    const route = await import('@/app/api/user/api-config/route')
    const req = buildMockRequest({
      path: '/api/user/api-config',
      method: 'PUT',
      body: {
        providers: [
          { id: 'minimax', name: 'MiniMax', baseUrl: 'https://api.minimax.io/v1', apiKey: 'mm-key' },
        ],
      },
    })

    const res = await route.PUT(req, { params: Promise.resolve({}) })

    expect(res.status).toBe(200)
    const firstCall = prismaMock.userPreference.upsert.mock.calls[0]
    expect(firstCall).toBeDefined()
    const payload = firstCall?.[0] as { update?: { customProviders?: string } } | undefined
    const providers = JSON.parse(payload?.update?.customProviders || '[]') as Array<Record<string, unknown>>
    expect(providers).toEqual([
      expect.objectContaining({
        id: 'minimax',
        name: 'MiniMax',
        baseUrl: 'https://api.minimax.io/v1',
      }),
    ])
  })
})
