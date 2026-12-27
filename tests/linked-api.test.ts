import { expect, it, vi } from 'vitest'
import { checkLocalIdentity } from '../scripts/linked-api.mjs'

const dev = 'arn:aws:iam::123456789012:user/krikbuzz-dev'
it('accepts the dedicated CLI login only after confirming the active AWS user', () => {
  const read = vi.fn().mockReturnValueOnce('').mockReturnValue(dev)
  expect(() => checkLocalIdentity(read)).not.toThrow()
  expect(read).toHaveBeenCalledWith('configure', 'get', 'login_session')
  expect(read).toHaveBeenCalledWith('sts', 'get-caller-identity', '--query', 'Arn', '--output', 'text')
})

it.each(['', 'arn:aws:iam::123456789012:root', 'arn:aws:iam::123456789012:user/admin'])(
  'rejects an unconfigured or unintended AWS login before invoking STS (%s)', login => {
    const read = vi.fn().mockReturnValueOnce('').mockReturnValue(login)
    expect(() => checkLocalIdentity(read)).toThrow()
    expect(read).toHaveBeenCalledTimes(2)
  })

it('rejects a named profile resolving to another account', () => {
  const read = vi.fn().mockReturnValueOnce('').mockReturnValueOnce(dev).mockReturnValueOnce(dev.replace('123456789012', '123456789013'))
  expect(() => checkLocalIdentity(read)).toThrow()
})

const role = 'arn:aws:iam::123456789012:role/KrikbuzzLinkingDev'
const assumed = 'arn:aws:sts::123456789012:assumed-role/KrikbuzzLinkingDev/test-session'
function readRole(arn = role, source = 'krikbuzz-project', caller = assumed) {
  return vi.fn().mockReturnValueOnce(arn).mockReturnValueOnce(source).mockReturnValueOnce(caller)
}

it('accepts a project login only through the named development role', () => {
  expect(() => checkLocalIdentity(readRole())).not.toThrow()
  expect(() => checkLocalIdentity(readRole(role.replace('KrikbuzzLinkingDev', 'Admin')))).toThrow()
  expect(() => checkLocalIdentity(readRole(role, 'default'))).toThrow()
  expect(() => checkLocalIdentity(readRole(role, 'krikbuzz-project', assumed.replace('123456789012', '987654321012')))).toThrow()
  expect(() => checkLocalIdentity(readRole(role, 'krikbuzz-project', assumed.replace('KrikbuzzLinkingDev', 'Admin')))).toThrow()
})

it('retains IAM sign-in for accounts where AWS CLI reports a missing role setting', () => {
  const read = vi.fn().mockImplementationOnce(() => { throw Object.assign(new Error(), { status: 1 }) }).mockReturnValue(dev)
  expect(() => checkLocalIdentity(read)).not.toThrow()
})
