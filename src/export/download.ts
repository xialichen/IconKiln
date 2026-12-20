export function downloadZip(bytes: Uint8Array<ArrayBuffer>) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }))
  link.download = 'icons.zip'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}
