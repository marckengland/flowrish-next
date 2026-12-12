'use client'

import { useEffect, useState } from 'react'
import { SelectField } from './field'
import { Input } from './input'

interface RecordSelectProps<T extends { id: string }> {
  id: string
  name: string
  label: string
  initial: readonly T[]
  defaultValue: string
  error?: string
  required?: boolean
  format: (record: T) => string
  load: (search: string, page: number) => Promise<{
    data: T[]
    pagination: { totalPages: number }
  }>
}

export function RecordSelect<T extends { id: string }>({
  initial, format, load, defaultValue, ...field
}: RecordSelectProps<T>) {
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<{ rows: readonly T[]; pages: number } | null>(null)
  const [failed, setFailed] = useState(false)
  const term = search.trim()

  useEffect(() => {
    if (!term) return
    let current = true
    const timer = setTimeout(async () => {
      try {
        const response = await load(term, page)
        if (current) setResult({ rows: response.data, pages: response.pagination.totalPages })
      } catch {
        if (current) setFailed(true)
      }
    }, 250)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [term, page, load])

  function changeQuery(value: string, nextPage: number) {
    if (value.trim() !== term || nextPage !== page) {
      setResult(null)
      setFailed(false)
    }
    setSearch(value)
    setPage(nextPage)
  }

  const rows = term ? result?.rows ?? [] : initial
  const status = failed ? 'Search failed. Try again.'
    : !result ? 'Searching…'
    : rows.length === 0 ? 'No matches'
    : `Page ${page} of ${result.pages}`

  return (
    <div className="space-y-2">
      {initial.length >= 100 && (
        <Input
          type="search"
          placeholder={`Search all ${field.label === 'Lead' ? 'leads' : 'companies'}`}
          aria-label={`Search by ${field.label.toLowerCase()} name`}
          value={search}
          onChange={event => changeQuery(event.target.value, 1)}
        />
      )}
      <SelectField {...field} key={JSON.stringify([term, page])} defaultValue={term ? '' : defaultValue}>
        {(!field.required || term || !rows.length) && (
          <option value="">{field.required ? 'Choose a lead' : 'No company'}</option>
        )}
        {rows.map(row => <option key={row.id} value={row.id}>{format(row)}</option>)}
      </SelectField>
      {term && (
        <div className="flex gap-2 text-xs">
          <span role="status">{status}</span>
          {page > 1 && <button type="button" onClick={() => changeQuery(search, page - 1)}>Previous</button>}
          {result && page < result.pages && (
            <button type="button" onClick={() => changeQuery(search, page + 1)}>Next</button>
          )}
        </div>
      )}
    </div>
  )
}
