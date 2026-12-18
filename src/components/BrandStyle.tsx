import { useEffect } from 'react'
import { applyBrand } from '../brand'
import { useStore } from '../data/store'

/** Recolors the app whenever the company's brand colors change. */
export function BrandStyle() {
  const { db } = useStore()
  const { brandPrimary, brandAccent } = db.settings
  useEffect(() => applyBrand({ brandPrimary, brandAccent }), [brandPrimary, brandAccent])
  return null
}
