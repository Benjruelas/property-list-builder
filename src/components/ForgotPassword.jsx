import { useState } from 'react'
import { Mail, ArrowLeft } from 'lucide-react'
import { Button } from './ui/button'
import { Input } from './ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from './ui/dialog'
import { useAuth } from '../contexts/AuthContext'

export function ForgotPassword({ isOpen, onClose, onSwitchToLogin }) {
  const [email, setEmail] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [emailSent, setEmailSent] = useState(false)
  const [sentMessage, setSentMessage] = useState('')
  const { resetPassword } = useAuth()

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!email) {
      return
    }

    setIsLoading(true)
    try {
      const result = await resetPassword(email)
      setSentMessage(result?.message || 'If an account exists for this email, a reset link has been sent.')
      setEmailSent(true)
    } catch (error) {
      // Error is handled in AuthContext
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <Dialog open={isOpen} onOpenChange={(open) => {
      if (!open) {
        onClose()
        setEmail('')
        setEmailSent(false)
      }
    }}>
      <DialogContent className="map-panel auth-dialog max-w-md" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="text-2xl font-bold">
            Reset Password
          </DialogTitle>
          <DialogDescription className={emailSent ? 'sr-only' : undefined}>
            {emailSent
              ? 'Password reset request finished.'
              : 'Enter your email address and we\'ll send you a link to reset your password'}
          </DialogDescription>
        </DialogHeader>

        {emailSent ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-white/20 p-4">
              <p className="text-sm text-white/90 leading-relaxed">
                {sentMessage}
              </p>
            </div>
            {onSwitchToLogin && (
              <Button
                onClick={onSwitchToLogin}
                className="w-full"
              >
                <ArrowLeft className="mr-2 h-4 w-4" />
                Back to Sign In
              </Button>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <label htmlFor="forgot-email" className="text-sm font-medium text-gray-700">
                Email
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
                <Input
                  id="forgot-email"
                  type="email"
                  placeholder="your@email.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="pl-10"
                  required
                  disabled={isLoading}
                />
              </div>
            </div>

            <Button
              type="submit"
              className="w-full"
              disabled={isLoading || !email}
            >
              {isLoading ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                  Sending...
                </>
              ) : (
                'Send Reset Link'
              )}
            </Button>

            {onSwitchToLogin && (
              <Button
                type="button"
                variant="outline"
                onClick={onSwitchToLogin}
                className="w-full"
              >
                <ArrowLeft className="mr-2 h-4 w-4" />
                Back to Sign In
              </Button>
            )}
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
