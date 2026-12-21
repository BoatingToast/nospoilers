export function requestClientKey(request: Pick<Request, 'headers'>): string {
  return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || request.headers.get('x-real-ip')?.trim()
    || request.headers.get('cf-connecting-ip')?.trim()
    || 'unknown-client'
}

export function getClientIdentifier(request: Pick<Request, 'headers'>): string {
  return `ip:${requestClientKey(request).slice(0, 128)}`
}
