import { ApplyGuardrailCommand, BedrockRuntimeClient } from '@aws-sdk/client-bedrock-runtime'
import type { Settings } from '../config.ts'
import {modelClient} from '../model-quota.ts'
import type {PrismaClient} from '../../../packages/database/generated/client.ts'
import { ApiError } from '../errors.ts'

export type ChatModeration = { blocked(text: string): Promise<boolean>, close?: () => void }

export function moderationUnavailable() {
  return new ApiError(503, 'MODERATION_UNAVAILABLE',
    'Chat moderation is temporarily unavailable. Your message was not sent; please retry shortly.')
}

export function chatModeration(config: Settings, db?: PrismaClient): ChatModeration {
  if (!config.BEDROCK_GUARDRAIL_ID || !config.BEDROCK_GUARDRAIL_VERSION) {
    return { async blocked() { throw moderationUnavailable() } }
  }

  const client = modelClient(config,db,'chat')
  return {
    close: () => client.destroy(),
    async blocked(text) {
      let action: string | undefined
      try {
        const result = await client.send(new ApplyGuardrailCommand({
          guardrailIdentifier: config.BEDROCK_GUARDRAIL_ID,
          guardrailVersion: config.BEDROCK_GUARDRAIL_VERSION,
          source: 'INPUT',
          content: [{ text: { text } }],
        }), { abortSignal: AbortSignal.timeout(8000) })
        action = result.action
      } catch {
        throw moderationUnavailable()
      }
      if (action === 'GUARDRAIL_INTERVENED') return true
      if (action === 'NONE') return false
      throw moderationUnavailable()
    },
  }
}
