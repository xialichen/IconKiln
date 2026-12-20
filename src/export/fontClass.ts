export function fontClass(name: string) {
  return 'icon-' + name.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '-')
}

export function classConflicts(icons: { name: string }[]) {
  const names = new Map<string, string>()
  const conflicts: string[] = []
  for (const { name } of icons) {
    const key = fontClass(name)
    const previous = names.get(key)
    if (previous !== undefined) conflicts.push(`「${previous}」和「${name}」均为 .${key}`)
    else names.set(key, name)
  }
  return conflicts
}
