import { useState, type FormEvent } from 'react'
import { ConfirmButton, Empty, Field, Header } from '../components/ui'
import { newId, useStore } from '../data/store'
import type { CatalogItem } from '../data/types'
import { money2 } from '../format'
import { back } from '../router'

export function CatalogList() {
  const { db, can } = useStore()
  const [q, setQ] = useState('')
  const needle = q.trim().toLowerCase()
  const items = db.catalog.filter((c) => !needle || `${c.name} ${c.category}`.toLowerCase().includes(needle))
  const categories = [...new Set(items.map((c) => c.category))].sort()
  return (
    <>
      <Header title="Price list" onBack action={can('settings') ? <a href="#/settings/catalog/new">Add</a> : undefined} />
      <div className="pad"><input className="search" type="search" placeholder="Search items…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {items.length === 0 && <Empty>No items yet.</Empty>}
      {categories.map((cat) => (
        <section key={cat} className="section">
          <div className="section-head"><h2>{cat}</h2></div>
          <ul className="list">
            {items.filter((c) => c.category === cat).sort((a, b) => a.name.localeCompare(b.name)).map((c) => (
              <li key={c.id}>
                <a className="row" href={can('settings') ? `#/settings/catalog/${c.id}` : undefined}>
                  <span className="row-main"><strong>{c.name}</strong></span>
                  <span className="row-value">{money2(c.unitPrice)} <small className="muted">/ {c.unit}</small></span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}

export function CatalogForm({ id }: { id?: string }) {
  const { db, upsertCatalogItem, deleteCatalogItem, can } = useStore()
  const existing = id ? db.catalog.find((c) => c.id === id) : undefined
  const [c, setC] = useState<CatalogItem>(existing ?? { id: newId(), name: '', category: 'Roofing', unit: 'each', unitPrice: 0 })
  const set = <K extends keyof CatalogItem>(k: K, v: CatalogItem[K]) => setC((x) => ({ ...x, [k]: v }))
  const categories = [...new Set(['Roofing', 'Repair', 'Gutters', 'Siding', 'Other', ...db.catalog.map((x) => x.category)])]
  const save = (e: FormEvent) => {
    e.preventDefault()
    if (!c.name.trim()) return
    upsertCatalogItem({ ...c, name: c.name.trim(), category: c.category.trim() || 'Other', unit: c.unit.trim() || 'each' })
    back()
  }
  if (!can('settings')) return <><Header title="Price list" onBack /><Empty>Only owners and admins can change the price list.</Empty></>
  return (
    <>
      <Header title={existing ? 'Edit item' : 'New item'} onBack />
      <form className="form pad" onSubmit={save}>
        <Field label="Name *"><input required autoFocus={!existing} value={c.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="Category">
          <input list="catalog-categories" value={c.category} onChange={(e) => set('category', e.target.value)} />
          <datalist id="catalog-categories">{categories.map((x) => <option key={x} value={x} />)}</datalist>
        </Field>
        <div className="two-col">
          <Field label="Price ($)"><input type="number" inputMode="decimal" min={0} step="any" value={c.unitPrice || ''} onChange={(e) => set('unitPrice', Number(e.target.value) || 0)} /></Field>
          <Field label="Per (unit)">
            <input list="catalog-units" value={c.unit} onChange={(e) => set('unit', e.target.value)} />
            <datalist id="catalog-units">{['sq', 'ln ft', 'sq ft', 'each', 'job', 'hour'].map((x) => <option key={x} value={x} />)}</datalist>
          </Field>
        </div>
        <p className="muted">A roofing square (sq) is 100 square feet.</p>
        <button className="btn primary wide" type="submit">Save</button>
        {existing && (
          <div className="spaced">
            <ConfirmButton label="Delete item" confirmLabel="Tap again to delete" onConfirm={() => { deleteCatalogItem(c.id); back() }} />
          </div>
        )}
      </form>
    </>
  )
}
