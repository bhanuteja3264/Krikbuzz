export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message)
  }
}

export function unauthenticated() {
  return new ApiError(401, 'AUTH_REQUIRED', 'Sign in again to continue.')
}

export function limited() {
  return new ApiError(429, 'RATE_LIMITED', 'Too many attempts. Wait a few minutes and try again.')
}
