/** A user agent in two words ("Chrome on Windows"), for the access log. The full string stays in
 *  the cell's title: this is for scanning, and two different browsers must still read differently. */
export function deviceOf(ua: string | null): string {
  if (!ua) return '—'
  const os = /iPhone|iPad/.test(ua) ? (ua.includes('iPad') ? 'iPad' : 'iPhone')
    : /Android/.test(ua) ? 'Android'
      : /Windows/.test(ua) ? 'Windows'
        : /Mac OS X|Macintosh/.test(ua) ? 'Mac'
          : /CrOS/.test(ua) ? 'ChromeOS'
            : /Linux/.test(ua) ? 'Linux' : null
  const browser = /Edg\//.test(ua) ? 'Edge'
    : /OPR\//.test(ua) ? 'Opera'
      : /Firefox\/|FxiOS/.test(ua) ? 'Firefox'
        : /CriOS|Chrome\//.test(ua) ? 'Chrome'
          : /Safari\//.test(ua) ? 'Safari'
            : ua.split(/[\s/]/)[0] || 'Unknown'
  return os ? `${browser} on ${os}` : browser
}
