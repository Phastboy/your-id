declare module 'oidc-provider' {
  export default class Provider {
    constructor(issuer: string, config: any)
    static Grant: any
    Grant: any
    proxy: boolean
    callback(): any
    interactionDetails(req: any, res: any): Promise<any>
    interactionFinished(req: any, res: any, result: any, options?: any): Promise<void>
  }
  export type Configuration = any
}
