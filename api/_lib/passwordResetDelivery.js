export const PASSWORD_RESET_AMBIGUOUS_MESSAGE =
  'If an account exists for this email, a reset link has been sent.'

/** Resend can return neither an error nor a message id. That is not a successful send. */
export function passwordResetDeliveryError({ error, data } = {}) {
  if (error) {
    if (typeof error === 'string') return error
    return error.message || error.name || 'Failed to send password reset email.'
  }
  if (!data?.id) return 'Email provider did not accept the message.'
  return null
}
