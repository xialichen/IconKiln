import { useState, type DragEvent } from 'react'

export function useFileDrop(accept: (files: File[]) => void) {
  const [over, setOver] = useState(false)
  return {
    'data-dropping': over || undefined,
    onDragOver(event: DragEvent) {
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      event.stopPropagation()
      event.dataTransfer.dropEffect = 'copy'
      setOver(true)
    },
    onDragLeave(event: DragEvent) {
      if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
      setOver(false)
    },
    onDrop(event: DragEvent) {
      setOver(false)
      if (!event.dataTransfer.types.includes('Files')) return
      event.preventDefault()
      event.stopPropagation()
      const files = Array.from(event.dataTransfer.files)
      if (files.length) accept(files)
    },
  }
}
