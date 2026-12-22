// 常规样本 v1。视口、属性和元素使用规范写法，交付物可直接与输入逐字节对照。
function svg(content: string) {
  return '<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">' + content + '</svg>'
}

export function house(chimney: 0 | 1 | 2) {
  const roof = ['L90 45', 'L70 25V12H80V35L90 45', 'L70 25V3H80V35L90 45'][chimney]
  return svg('<path d="M10 45L50 5' + roof + 'V90H60V60H40V90H10Z"></path>')
}

const star = 'M50 5L64 34L96 38L73 60L79 93L50 77L21 93L27 60L4 38L36 34Z'
export const outlineStar = svg('<path d="' + star + '" fill="none" stroke="black" stroke-width="6" stroke-linejoin="round"></path>')

function chart(n: number, line: boolean) {
  // 八档、三列，顺序打散。每组高度唯一，区分码位正确但图形串位的情况。
  const value = n * 173 % 512
  const y = [1, 8, 64].map(div => 80 - Math.floor(value / div) % 8 * 10)
  if (line) {
    return svg('<polyline fill="none" stroke="black" stroke-linecap="round" stroke-width="8" points="10 ' +
      y[0] + ' 50 ' + y[1] + ' 90 ' + y[2] + '"></polyline>')
  }
  return svg(y.map((top, col) => '<rect x="' + (10 + 30 * col) + '" y="' + top +
    '" width="20" height="' + (90 - top) + '"></rect>').join(''))
}

function clock(n: number) {
  const minutes = n * 137 % 720
  return svg('<g fill="none" stroke="black" stroke-width="6" stroke-linecap="round">' +
    '<circle cx="50" cy="50" r="43"></circle>' +
    '<path transform="rotate(' + (minutes / 2) + ' 50 50)" d="M50 50V30"></path>' +
    '<path transform="rotate(' + (minutes % 60 * 6) + ' 50 50)" d="M50 50V16"></path></g>')
}

function battery(n: number) {
  const colors = ['#15803d', '#b45309', '#dc2626', '#2563eb', '#0891b2', '#4f46e5', '#9333ea', '#db2777']
  return svg('<path fill="#202020" fill-rule="evenodd" d="M5 23H89V38H96V62H89V77H5Z M11 29H83V71H11Z"></path>' +
    '<rect x="14" y="32" width="' + (n % 64 + 3) + '" height="36" fill="' + colors[Math.floor(n / 64)] + '"></rect>')
}

export function iconFiles(count = 1000) {
  if (count < 4 || count > 2052) throw Error('此组样本最多有 2052 枚不同图形')
  const icons: [string, string][] = [
    ['home', house(0)],
    ['user', svg('<circle cx="50" cy="28" r="20"></circle><path d="M10 92Q10 54 50 54T90 92Z"></path>')],
    ['star', svg('<path d="' + star + '"></path>')],
    ['mail', svg('<rect x="6" y="20" width="88" height="60" fill="#1e40af"></rect><path d="M6 20H94L50 56Z" fill="#60a5fa"></path>')],
  ]
  for (let i = 0; icons.length < count; i++) {
    icons.push(['bars-' + i, chart(i, false)], ['trend-' + i, chart(i, true)],
      ['clock-' + i, clock(i)], ['battery-' + i, battery(i)])
  }
  return icons.slice(0, count).map(([name, source]) => ({
    name: name + '.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(source),
  }))
}

// 工作台样本沿用常规样本的顺序和容量，以四个方向替换第一组图表。
export function workbenchFiles(count = 1000) {
  const files = iconFiles(count)
  const arrows = [
    ['left', 'M5 50L45 10V40H95V60H45V90Z'],
    ['right', 'M95 50L55 10V40H5V60H55V90Z'],
    ['up', 'M50 5L10 45H40V95H60V45H90Z'],
    ['down', 'M50 95L10 55H40V5H60V55H90Z'],
  ]
  files.splice(4, 4, ...arrows.map(([name, d]) => ({
    name: 'arrow-' + name + '.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg('<path d="' + d + '"></path>')),
  })))
  return files
}
