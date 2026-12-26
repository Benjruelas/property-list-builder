import { useEffect, useState } from 'react'

/** Matches Tailwind `md` / mobile carousel breakpoint (max-width: 767px). */
const NARROW_MQ = '(max-width: 767px)'

export function useIsNarrowViewport() {
  const [narrow, setNarrow] = useState(() => (
    typeof window !== 'undefined' ? window.matchMedia(NARROW_MQ).matches : false
  ))

  useEffect(() => {
    const mq = window.matchMedia(NARROW_MQ)
    const onChange = () => setNarrow(mq.matches)
    onChange()
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  return narrow
}
