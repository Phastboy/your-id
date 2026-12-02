import postgres from 'postgres'

export function createDb(url: string) {
  return postgres(url, { max: 10 })
}

export type Db = ReturnType<typeof createDb>

