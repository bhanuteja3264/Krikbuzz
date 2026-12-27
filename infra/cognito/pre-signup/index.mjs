// Cognito Pre sign-up trigger. Scope this to the confidential Krikbuzz app client.
export async function handler(event) {
  const pool = process.env.COGNITO_USER_POOL_ID
  const client = process.env.COGNITO_CLIENT_ID
  if (pool && client && event.userPoolId === pool && event.callerContext?.clientId === client
    && event.triggerSource === 'PreSignUp_SignUp') {
    event.response.autoConfirmUser = true
    event.response.autoVerifyEmail = false
  }
  return event
}
