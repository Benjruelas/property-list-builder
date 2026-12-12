export const PASSWORD_RESET_AMBIGUOUS_MESSAGE =
  'If an account exists for this email, a reset link has been sent.'

/**
 * Unknown accounts must look like a successful request.
 * Firebase sometimes throws INTERNAL ASSERT FAILED / "Unable to create the
 * email action link" instead of auth/user-not-found.
 */
export function isUnknownPasswordResetAccount(err) {
  const code = err?.code || err?.errorInfo?.code || ''
  const message = String(err?.message || err?.errorInfo?.message || '')
  if (code === 'auth/user-not-found') return true
  return /unable to create the email action link/i.test(message)
}

/** Resend can return neither an error nor a message id. That is not a successful send. */
export function passwordResetDeliveryError({ error, data } = {}) {
  if (error) {
    if (typeof error === 'string') return error
    return error.message || error.name || 'Failed to send password reset email.'
  }
  if (!data?.id) return 'Email provider did not accept the message.'
  return null
}
