import { useCallback } from 'react'
import type { DocCompany } from '../components/ProposalDocument'
import { isNative } from '../platform'
import { useStore } from './store'
import type { CompanyDocument, Settings } from './types'

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** The company details printed at the top of a proposal. */
export const companyOf = (s: Settings): DocCompany => ({
  phone: s.companyPhone, email: s.companyEmail, website: s.website, address: s.companyAddress, licenseNumber: s.licenseNumber, logoUrl: s.logoUrl,
})
/** Opens a document in a new tab (or the iPhone's viewer). */
export function useOpenDocument() {
  const { documentUrl } = useStore()
  return useCallback(async (d: CompanyDocument) => {
    // Open the window first: Safari blocks pop-ups that open after waiting for the network.
    const w = isNative ? null : window.open('', '_blank')
    try {
      const url = await documentUrl(d)
      if (w) w.location.href = url
      else window.open(url, '_blank')
    } catch (e) {
      w?.close()
      alert(errorText(e))
    }
  }, [documentUrl])
}

