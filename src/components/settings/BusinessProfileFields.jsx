import { useEffect, useState } from 'react'
import { Input } from '../ui/input'
import { Button } from '../ui/button'

const EMPTY = {
  legalName: '',
  street: '',
  city: '',
  state: '',
  postalCode: '',
  phone: '',
  licenseNumber: '',
  insuranceCarrier: '',
  insurancePolicy: '',
  defaultTerms: '',
  warranty: '',
  paymentTerms: '',
  depositTerms: '',
}

export function BusinessProfileFields({ settings, update }) {
  const [draft, setDraft] = useState(EMPTY)

  useEffect(() => {
    const profile = settings?.businessProfile || {}
    setDraft({ ...EMPTY, ...profile, state: profile.state || '' })
  }, [settings?.businessProfile])

  const set = (key) => (event) => setDraft((prev) => ({ ...prev, [key]: event.target.value }))
  const field = (label, key, extra) => (
    <label className="block text-sm">
      <span className="text-xs text-muted-foreground">{label}</span>
      {extra === 'area' ? (
        <textarea className="mt-1 w-full min-h-[64px] rounded-md border px-2 py-1 text-sm" value={draft[key]} onChange={set(key)} />
      ) : (
        <Input className="mt-1" value={draft[key]} onChange={set(key)} maxLength={key === 'state' ? 2 : 160} />
      )}
    </label>
  )

  return (
    <div className="space-y-2 px-1 py-3">
      <p className="text-sm font-medium">Business profile</p>
      <p className="text-xs text-muted-foreground">Shown on quotes, forms, and PDFs. Texas notices turn on when the state is TX.</p>
      {field('Legal name', 'legalName')}
      {field('Street', 'street')}
      {field('City', 'city')}
      {field('State', 'state')}
      {field('Postal code', 'postalCode')}
      {field('Phone', 'phone')}
      {field('License or registration', 'licenseNumber')}
      {field('Insurance carrier', 'insuranceCarrier')}
      {field('Insurance policy', 'insurancePolicy')}
      {field('Default terms', 'defaultTerms', 'area')}
      {field('Warranty', 'warranty', 'area')}
      {field('Payment terms', 'paymentTerms', 'area')}
      {field('Deposit terms', 'depositTerms', 'area')}
      <Button
        type="button"
        size="sm"
        onClick={() => update({ businessProfile: { ...draft, state: String(draft.state || '').toUpperCase().slice(0, 2) } })}
      >
        Save business profile
      </Button>
    </div>
  )
}
