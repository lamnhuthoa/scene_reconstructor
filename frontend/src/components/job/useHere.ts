import { useEffect, useRef } from 'react'

/** False once the component left the page, for what follows an answer of the server. */
export function useHere() {
  const here = useRef(true)
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
    }
  }, [])
  return here
}
