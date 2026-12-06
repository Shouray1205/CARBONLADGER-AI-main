import React, { useEffect, useState } from 'react'
import { KeyRound, LogIn, Mail, ShieldCheck, UserPlus } from 'lucide-react'
import { useWorkspace } from '@/contexts/WorkspaceContext'
import { useToast } from '@/contexts/ToastContext'
import { api, decodeJwtIdentity } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'

interface AuthTokenResponse {
  access_token: string
  refresh_token?: string | null
  token_type?: string
  expires_in?: number | null
  message?: string | null
}

type AuthMode = 'login' | 'signup' | 'token'

export function AuthModal() {
  const {
    authModalOpen,
    closeAuthModal,
    token,
    loginWithToken,
    logout,
    isAuthenticated,
    sessionExpiredMessage,
    identity,
    activeRole,
  } = useWorkspace()
  const toast = useToast()

  const [mode, setMode] = useState<AuthMode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [inputToken, setInputToken] = useState<string>(token || '')
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [infoMsg, setInfoMsg] = useState<string | null>(null)

  useEffect(() => {
    setInputToken(token || '')
    setErrorMsg(null)
    setInfoMsg(null)
  }, [token, authModalOpen])

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    setInfoMsg(null)

    const trimmedEmail = email.trim()
    if (!trimmedEmail || !password) {
      setErrorMsg('Please enter both email address and password.')
      return
    }
    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters.')
      return
    }

    setSubmitting(true)
    try {
      const endpoint = mode === 'signup' ? '/api/auth/signup' : '/api/auth/login'
      const payload =
        mode === 'signup'
          ? { email: trimmedEmail, password, full_name: fullName.trim() || undefined }
          : { email: trimmedEmail, password }

      const res = await api.post<AuthTokenResponse>(endpoint, payload)
      if (res.error || !res.data) {
        const msg = res.error || 'Authentication failed. Please check your credentials.'
        setErrorMsg(msg)
        return
      }

      if (res.data.access_token) {
        loginWithToken(res.data.access_token, res.data.refresh_token ?? null)
        toast.success(
          mode === 'signup' ? 'Account created' : 'Signed in',
          `Signed in as ${trimmedEmail}`
        )
        setPassword('')
        closeAuthModal()
      } else if (res.data.message) {
        setInfoMsg(res.data.message)
        toast.info('Check your email', res.data.message)
      }
    } finally {
      setSubmitting(false)
    }
  }

  const handleTokenSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    const cleaned = inputToken.trim()
    if (!cleaned) {
      toast.error('Token required', 'Paste a valid Supabase or API Bearer JWT.')
      return
    }
    const parsed = decodeJwtIdentity(cleaned)
    if (parsed?.isExpired) {
      toast.error('Token expired', 'The provided JWT appears to be expired already.')
      return
    }
    loginWithToken(cleaned)
    toast.success('Session connected', parsed?.email ? `Signed in as ${parsed.email}` : 'Token saved.')
    closeAuthModal()
  }

  return (
    <Dialog
      open={authModalOpen}
      onClose={closeAuthModal}
      title="CarbonLedger AI Authentication"
      description="Sign in with your email and password to access your organization workspace."
    >
      {sessionExpiredMessage && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          {/missing authorization/i.test(sessionExpiredMessage)
            ? 'Please sign in with your email and password to continue.'
            : sessionExpiredMessage}
        </div>
      )}

      {isAuthenticated && identity && (
        <div className="rounded-lg border bg-muted/40 p-3 text-xs space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-foreground">
            <ShieldCheck className="h-4 w-4 text-primary" /> Active Session
          </div>
          {identity.email && <div>Email: {identity.email}</div>}
          {identity.sub && <div className="font-mono">User ID: {identity.sub}</div>}
          <div>
            Verified Organization Role:{' '}
            <span className="font-semibold uppercase">{activeRole || 'resolving…'}</span>
          </div>
        </div>
      )}

      <div className="flex items-center gap-1 rounded-lg bg-muted p-1 text-xs">
        <button
          type="button"
          onClick={() => {
            setMode('login')
            setErrorMsg(null)
            setInfoMsg(null)
          }}
          className={`flex-1 rounded-md px-3 py-1.5 font-medium transition ${
            mode === 'login'
              ? 'bg-background text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          Sign In
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('signup')
            setErrorMsg(null)
            setInfoMsg(null)
          }}
          className={`flex-1 rounded-md px-3 py-1.5 font-medium transition ${
            mode === 'signup'
              ? 'bg-background text-foreground shadow-sm'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          Create Account
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive">
          {errorMsg}
        </div>
      )}

      {infoMsg && (
        <div className="rounded-lg border border-primary/30 bg-primary/10 p-2.5 text-xs text-foreground">
          {infoMsg}
        </div>
      )}

      {mode !== 'token' ? (
        <form onSubmit={handleEmailAuth} className="space-y-3">
          {mode === 'signup' && (
            <div>
              <label htmlFor="cl-fullname-input" className="mb-1.5 block text-xs font-medium text-muted-foreground">
                Full Name (optional)
              </label>
              <input
                id="cl-fullname-input"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Jane Doe"
                className="w-full rounded-md border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          )}

          <div>
            <label htmlFor="cl-email-input" className="mb-1.5 block text-xs font-medium text-muted-foreground">
              Email Address
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <input
                id="cl-email-input"
                type="email"
                required
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                className="w-full rounded-md border bg-background pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
          </div>

          <div>
            <label htmlFor="cl-password-input" className="mb-1.5 block text-xs font-medium text-muted-foreground">
              Password
            </label>
            <input
              id="cl-password-input"
              type="password"
              required
              minLength={6}
              autoComplete="off"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-md border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            {token ? (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                onClick={() => {
                  logout()
                  closeAuthModal()
                  toast.info('Signed out', 'Session cleared from this browser.')
                }}
              >
                Sign Out
              </Button>
            ) : (
              <button
                type="button"
                onClick={() => setMode('token')}
                className="text-xs text-muted-foreground underline hover:text-foreground"
              >
                Use JWT token instead
              </button>
            )}
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={closeAuthModal}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={submitting}>
                {mode === 'signup' ? (
                  <>
                    <UserPlus className="mr-1.5 h-3.5 w-3.5" />
                    {submitting ? 'Creating…' : 'Create Account'}
                  </>
                ) : (
                  <>
                    <LogIn className="mr-1.5 h-3.5 w-3.5" />
                    {submitting ? 'Signing in…' : 'Sign In'}
                  </>
                )}
              </Button>
            </div>
          </div>
        </form>
      ) : (
        <form onSubmit={handleTokenSubmit} className="space-y-3">
          <div>
            <label htmlFor="cl-jwt-input" className="mb-1.5 block text-xs font-medium text-muted-foreground">
              Bearer JWT Token (Advanced)
            </label>
            <textarea
              id="cl-jwt-input"
              rows={3}
              value={inputToken}
              onChange={(e) => setInputToken(e.target.value)}
              placeholder="eyJhbGciOi..."
              className="w-full rounded-md border bg-background px-3 py-2 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => setMode('login')}
              className="text-xs text-muted-foreground underline hover:text-foreground"
            >
              Back to Email &amp; Password
            </button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={closeAuthModal}>
                Cancel
              </Button>
              <Button type="submit" size="sm">
                <KeyRound className="mr-1.5 h-3.5 w-3.5" /> Save Token
              </Button>
            </div>
          </div>
        </form>
      )}
    </Dialog>
  )
}
