// Which calendar apps can take a subscription on the reader's device (CalendarSheet.tsx).

export type CalendarDevice = 'ios' | 'mac' | 'android' | 'other'

export function calendarDevice(nav: Pick<Navigator, 'userAgent' | 'maxTouchPoints'> = navigator): CalendarDevice {
  const ua = nav.userAgent
  if (/Android/i.test(ua)) return 'android'
  if (/iPhone|iPad|iPod/.test(ua)) return 'ios'
  // An iPad asks for desktop pages and calls itself a Mac. No Mac has a touch screen.
  if (/Macintosh/.test(ua)) return nav.maxTouchPoints > 1 ? 'ios' : 'mac'
  return 'other'
}
