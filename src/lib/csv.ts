/**
 * RFC 4180 compliant CSV parser. Handles:
 *   - quoted fields containing commas
 *   - quoted fields containing newlines (\n, \r\n, \r)
 *   - escaped double-quotes ("") within quoted fields
 *   - trailing newlines
 *
 * Skips completely blank records so a file with a trailing newline
 * doesn't produce an extra empty row. Throws with a useful message if
 * an unclosed quote is detected.
 */
export function parseCsv(source: string): string[][] {
  const records: string[][] = []
  let current: string[] = []
  let field = ''
  let inQuotes = false
  let i = 0
  const len = source.length

  while (i < len) {
    const ch = source[i]!
    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < len && source[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        inQuotes = false
        i += 1
        continue
      }
      field += ch
      i += 1
      continue
    }
    if (ch === '"') {
      inQuotes = true
      i += 1
      continue
    }
    if (ch === ',') {
      current.push(field)
      field = ''
      i += 1
      continue
    }
    if (ch === '\r' || ch === '\n') {
      current.push(field)
      field = ''
      // Only push a record if it has any content — avoids blank trailing
      // record when the file ends with a newline.
      if (current.length > 1 || current[0].trim() !== '') {
        records.push(current.map((f) => f.trim()))
      }
      current = []
      // Consume a paired \r\n as a single line ending.
      if (ch === '\r' && i + 1 < len && source[i + 1] === '\n') {
        i += 2
      } else {
        i += 1
      }
      continue
    }
    field += ch
    i += 1
  }

  if (inQuotes) {
    throw new Error(
      'CSV parse error: unterminated quoted field. Check for a missing closing quote.',
    )
  }

  // Flush the final record.
  current.push(field)
  if (current.length > 1 || current[0].trim() !== '') {
    records.push(current.map((f) => f.trim()))
  }

  return records
}
