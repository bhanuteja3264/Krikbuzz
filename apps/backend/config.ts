import { z } from 'zod'

const origin = z.url().refine(value => {
  const url = new URL(value)
  return url.origin === value && (url.protocol === 'https:' ||
    (url.protocol === 'http:' && url.hostname === 'localhost' && process.env.NODE_ENV !== 'production'))
})

export const settings = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.enum(['127.0.0.1','0.0.0.0']).optional(),
  BEHIND_CADDY: z.enum(['true','false']).optional(),
  REDIS_URL: z.url().regex(/^rediss?:\/\//).optional(),
  AI_DAILY_CALL_LIMIT: z.coerce.number().int().min(0).max(10000000).optional(),
  VAPID_SUBJECT: z.string().startsWith('mailto:').optional(),
  VAPID_PUBLIC_KEY: z.string().min(1).optional(),
  VAPID_PRIVATE_KEY: z.string().min(1).optional(),
  WEB_ORIGIN: origin,
  AWS_REGION: z.string().min(1),
  COGNITO_CLIENT_ID: z.string().min(1),
  COGNITO_PASSWORD_FLOW: z.enum(['USER_AUTH', 'USER_PASSWORD_AUTH']).default('USER_AUTH'),
  COGNITO_CLIENT_SECRET: z.string().min(16),
  COGNITO_USER_POOL_ID: z.string().min(1),
  GOOGLE_LINK_CLIENT_ID: z.string().regex(/^[\w-]+\.apps\.googleusercontent\.com$/).optional(),
  BEDROCK_GUARDRAIL_ID: z.string().min(1).optional(),
  BEDROCK_GUARDRAIL_VERSION: z.string().min(1).optional(),
  BEDROCK_COMMENTARY_MODEL_ID: z.string().min(1).optional(),
  COGNITO_DOMAIN: origin.refine(value => value.startsWith('https://')),
  COGNITO_REDIRECT_URI: z.url().refine(value => {
    const url = new URL(value)
    return origin.safeParse(url.origin).success && value === url.origin + '/api/auth/callback'
  }),
}).superRefine((config, ctx) => {
  if (Boolean(config.BEDROCK_GUARDRAIL_ID) !== Boolean(config.BEDROCK_GUARDRAIL_VERSION)) {
    ctx.addIssue({
      code: 'custom',
      message: 'Configure both BEDROCK_GUARDRAIL_ID and BEDROCK_GUARDRAIL_VERSION.',
      path: ['BEDROCK_GUARDRAIL_ID'],
    })
  }
})
export type Settings = z.infer<typeof settings>
