'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'
import PasswordInput from '@/components/ui/PasswordInput'

export default function RecoveryForm({ mode }: { mode: 'request' | 'reset' }) {
  const resetting = mode === 'reset'
  const token = useRef('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [expired, setExpired] = useState(false)

  useEffect(() => {
    if (!resetting || token.current) return
    token.current = window.location.hash.slice(1)
    window.history.replaceState(null, '', window.location.pathname)
    setExpired(!/^[a-f0-9]{64}$/.test(token.current))
  }, [resetting])

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const values = new FormData(event.currentTarget)
    const password = String(values.get('password') ?? '')
    if (resetting && (password.length < 8 || new TextEncoder().encode(password).length > 72)) {
      return setError('Use at least 8 characters and up to 72 bytes.')
    }
    if (resetting && password !== values.get('confirm')) return setError('The passwords must match.')
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/auth/recovery', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(resetting
          ? { action: mode, token: token.current, password }
          : { action: mode, email: values.get('email') }),
      })
      if (response.ok) setDone(true)
      else if (response.status === 410) setExpired(true)
      else if (response.status === 429) setError('Too many attempts. Try again in 15 minutes.')
      else if (response.status === 400) setError('Check your details and try again.')
      else setError('Password recovery is temporarily unavailable. Try again later.')
    } catch {
      setError('Check your connection and try again.')
    } finally {
      setBusy(false)
    }
  }

  const title = expired ? 'Link expired or invalid' : resetting ? 'Choose a new password' : 'Forgot password?'
  return (
    <div className="w-full max-w-md space-y-6">
      <h1 className="font-display text-4xl text-ns-text">{done ? (resetting ? 'Password updated' : 'Check your email') : title}</h1>
      {done ? (
        <p role="status" className="text-ns-muted">{resetting
          ? 'Sign in again with your new password on each device.'
          : 'If an account matches that address, you’ll receive a link that works for 30 minutes. Check your spam folder too.'}</p>
      ) : expired ? (
        <Link href="/forgot-password" className="block text-ns-secondary-readable underline">Request a new link</Link>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-5">
          {resetting ? (
            <>
              <p className="text-ns-muted">Use at least 8 characters. Changing your password signs you out everywhere.</p>
              <PasswordInput id="password" name="password" label="New password" autoComplete="new-password" required />
              <PasswordInput id="confirm" name="confirm" label="Confirm password" autoComplete="new-password" required />
            </>
          ) : (
            <>
              <p className="text-ns-muted">Enter your account email to receive a password reset link.</p>
              <Input id="email" name="email" label="Email" type="email" autoComplete="email" maxLength={254} required />
            </>
          )}
          {error && <p role="alert" className="text-ns-danger">{error}</p>}
          <Button type="submit" size="lg" loading={busy}>{resetting ? 'Change password' : 'Send reset link'}</Button>
        </form>
      )}
      <Link href="/login" className="inline-block font-semibold text-ns-text underline underline-offset-4">Back to sign in</Link>
    </div>
  )
}
