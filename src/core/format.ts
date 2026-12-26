// Datum, Uhrzeit und Grösse, wie sie in der Trefferliste stehen. Die Filterzeile der Tabelle
// sucht in genau diesem Text.

export const two = (value: number): string => String(value).padStart(2, '0')

export const formatDate = (ms: number): string => {
  if (!ms) return ''
  const date = new Date(ms)
  return `${two(date.getDate())}.${two(date.getMonth() + 1)}.${date.getFullYear()}`
}

export const formatTime = (ms: number): string => {
  const date = new Date(ms)
  return `${two(date.getHours())}:${two(date.getMinutes())}`
}

export const formatSize = (bytes: number): string => {
  if (!bytes) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`
}
