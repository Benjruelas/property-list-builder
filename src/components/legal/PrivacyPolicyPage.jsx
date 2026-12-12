import { useState } from 'react'
import { LegalPage } from './LegalPage'
import { PRIVACY_SECTIONS, PRIVACY_TITLE } from '../../legal/privacyContent'
import { getApiBase } from '../../utils/apiBase'

function PrivacyRequestForm() {
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [kind, setKind] = useState('access')
  const [status, setStatus] = useState('')

  const submit = async (event) => {
    event.preventDefault()
    setStatus('')
    try {
      const res = await fetch(`${getApiBase()}/privacy-request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, message, kind }),
      })
      const body = await res.json().catch(() => ({}))
      setStatus(res.ok ? 'Request received.' : (body.error || 'Could not submit the request.'))
    } catch {
      setStatus('You appear to be offline. Check your connection and try again.')
    }
  }

  return (
    <form onSubmit={submit} className="mt-8 space-y-3 max-w-lg">
      <h2 className="text-lg font-semibold">Privacy request</h2>
      <p className="text-sm text-gray-600">Access, correction, and deletion requests are stored for the business to review. Do not email privacy@knockscout.com — that domain does not receive mail.</p>
      <label className="block text-sm">
        Email
        <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full rounded-md border px-2 py-1.5" />
      </label>
      <label className="block text-sm">
        Request
        <select value={kind} onChange={(e) => setKind(e.target.value)} className="mt-1 w-full rounded-md border px-2 py-1.5">
          <option value="access">Access</option>
          <option value="correction">Correction</option>
          <option value="deletion">Deletion</option>
        </select>
      </label>
      <label className="block text-sm">
        Details
        <textarea required minLength={8} value={message} onChange={(e) => setMessage(e.target.value)} className="mt-1 w-full min-h-[80px] rounded-md border px-2 py-1.5" />
      </label>
      <button type="submit" className="rounded-md bg-gray-900 text-white px-3 py-2 text-sm">Submit request</button>
      {status ? <p className="text-sm">{status}</p> : null}
    </form>
  )
}

export function PrivacyPolicyPage() {
  return (
    <>
      <LegalPage title={PRIVACY_TITLE} sections={PRIVACY_SECTIONS} />
      <div className="px-4 pb-10 max-w-3xl mx-auto">
        <PrivacyRequestForm />
      </div>
    </>
  )
}

export default PrivacyPolicyPage
