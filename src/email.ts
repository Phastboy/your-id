import { mkdir, appendFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { createTransport } from 'nodemailer'
import type { IssuerConfig } from './config'

export function createMailer(config: IssuerConfig) {
  if (config.mailFile) {
    if (config.isProduction) throw new Error('MAIL_FILE is not allowed in production')
    return async (to: string, subject: string, text: string, link: string) => {
      await mkdir(dirname(config.mailFile!), { recursive: true })
      await appendFile(config.mailFile!, JSON.stringify({ to, subject, text, link, at: new Date().toISOString() }) + '\n')
    }
  }
  if (config.smtpUrl && config.smtpFrom) {
    const transport = createTransport(config.smtpUrl)
    return async (to: string, subject: string, text: string) => {
      await transport.sendMail({ from: config.smtpFrom!, to, subject, text })
    }
  }
  return async (_to: string, _subject: string, _text: string, _link: string) => {
    throw new Error('Email is not configured. Set SMTP_URL/SMTP_FROM or MAIL_FILE for local development.')
  }
}
