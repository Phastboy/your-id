import { SQL } from 'bun'

export function createDb(url: string) {
  return new SQL(url)
}
