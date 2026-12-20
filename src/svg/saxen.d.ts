declare module 'saxen' {
  export function decode(value: string): string
  export class Parser {
    on(event: 'openTag', handler: (name: string, attributes: () => Record<string, string>) => void): this
    on(event: 'closeTag' | 'text' | 'question' | 'attention' | 'cdata', handler: (value: string) => void): this
    on(event: 'warn' | 'error', handler: (error: Error) => void): this
    parse(source: string): void
  }
}
