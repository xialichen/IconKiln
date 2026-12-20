import { limits } from './limits'

// SVG 允许省略重复命令、数字间的部分分隔符，以及紧邻的圆弧标志位。
// 浏览器会绘制损坏路径的有效前缀，因此试绘有像素不能替代语法检查。
const arity: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 }

export function validPath(path: string) {
  if (!/^[Mm]/.test(path)) return false
  const number = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/iy
  let command = ''
  let index = 0
  let values = 0
  while (index < path.length) {
    const token = path[index].toLowerCase()
    const complete = values > 0 && values % arity[command] === 0
    if (Object.hasOwn(arity, token)) {
      if (command && command !== 'z' && !complete) return false
      command = token
      values = 0
      index++
    } else {
      if (!arity[command]) return false
      const slot = values % arity[command]
      if (command === 'a' && (slot === 3 || slot === 4)) {
        if (token !== '0' && token !== '1') return false
        index++
      } else {
        number.lastIndex = index
        if (!number.test(path)) return false
        const value = Number(path.slice(index, number.lastIndex))
        if (Math.abs(value) > limits.coordinate || command === 'a' && slot < 2 && value < 0) return false
        index = number.lastIndex
      }
      values++
    }
    while (/\s/.test(path[index])) index++
    if (path[index] === ',') {
      if (!values) return false
      index++
      while (/\s/.test(path[index])) index++
      if (index === path.length || /[a-z]/i.test(path[index])) return false
    }
  }
  return command === 'z' || values > 0 && values % arity[command] === 0
}
