// Erfundene Dateien für die Prüfungen: so klein wie möglich, im Test selbst gebaut.

const fromBase64 = (base64: string): Uint8Array =>
  Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))

/** Ein Bild von einem Pixel */
export const PNG = fromBase64(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
)

export const text = (value: string): Uint8Array => new TextEncoder().encode(value)
