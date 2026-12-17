// Where every number on /scouting comes from, and what each publisher's own terms say about taking
// it. Data only, so the Sources view and the tests read one list (the pattern of src/wpbl/sources.ts).
//
// WHY THE TERMS ARE WRITTEN OUT. Two of these publishers' terms forbid what the loaders do: wbsc.org
// bans robots and republishing without written consent, and Omyutech bans crawling or scraping by
// anyone who uses the service. The hub is private and non-commercial and a removal request is
// honored, but that is the owner's decision to make with the terms in front of them, so they are
// here in plain words, with the date they were read, rather than in a doc nobody opens.
// Read Dec 17, 2026. When a publisher answers, or its terms change, change `permission` and `terms`.
//
// The event lists are checked against the loaders' own lists (WBSC_EVENTS, JAPAN_CUPS) by
// src/scouting/__tests__/sources.test.ts, so a new event cannot be loaded without being listed here.

export interface SourceEvent { season: number; name: string; url: string }

export interface ScoutSource {
  /** The hub's source keys this entry covers (SOURCE_LABELS in lines.ts). */
  keys: readonly string[]
  name: string
  publisher: string
  url: string
  /** What the hub takes. */
  data: string
  /** How it is read. */
  method: string
  terms: {
    /** The publisher's terms page, or null when it has none. */
    url: string | null
    /** Its own "last updated" date, when it gives one. */
    updated: string | null
    /** What it says about copying, automated access and republishing, in our words. */
    says: string
  }
  robots: string
  contact: string
  /** Whether any of it is shown outside /scouting. */
  publicOnSite: string
  permission: string
  events: readonly SourceEvent[]
}

export const SOURCES_READ_ON = 'Dec 17, 2026'

const wbscEvent = (host: string, key: string, season: number, name: string): SourceEvent =>
  ({ season, name, url: `https://${host}/en/events/${key}/schedule-and-results` })
const omyuCup = (cupId: string, season: number, name: string): SourceEvent =>
  ({ season, name, url: `https://baseball.omyutech.com/CupHomePageMain.action?cupId=${cupId}` })

// The regional sites run on WBSC's platform and publish the same data protection policy, which
// covers personal data only.
const REGIONAL_TERMS = 'A data protection policy only. It covers personal data and says nothing on copying, automated access or republishing.'

export const SCOUT_SOURCES: readonly ScoutSource[] = [
  {
    keys: ['wpbl'],
    name: 'WPBL',
    publisher: "Women's Pro Baseball League",
    url: 'https://www.womensprobaseballleague.com',
    data: 'Regular season and postseason lines for every WPBL player; 2027 re-signings and trades; hometown and birth date.',
    method: "The site's own ingest of the league's stats feed (the WPBL section's data). 2027 roster moves from league and team Instagram posts, each stored with its link.",
    terms: {
      url: 'https://www.womensprobaseballleague.com/privacy-policy/',
      updated: null,
      says: 'Titled "Privacy Policy and Terms of Service", but covers personal data, cookies and advertising only. Nothing on statistics, copying or automated access.',
    },
    robots: 'Allows everything but /wp-admin/ and form uploads.',
    contact: 'Postal: 108 West 13th Street, Wilmington, DE 19801. Media contact on /contact-us/.',
    publicOnSite: 'Yes: the WPBL section shows all of it.',
    permission: 'Not asked. Public league data, read as published, as on the rest of the site.',
    events: [{ season: 2026, name: 'WPBL 2026, regular season and postseason', url: 'https://www.womensprobaseballleague.com/schedule/' }],
  },
  {
    keys: ['wbsc'],
    name: 'World Cup',
    publisher: 'World Baseball Softball Confederation (WBSC)',
    url: 'https://www.wbsc.org',
    data: "Box scores of every Women's Baseball World Cup game from 2010, summed into one line per player per event; birth year, bats, throws, position.",
    method: "Automated: each event's schedule and box score pages on wbsc.org, fetched and cached on the owner's machine. 2010 from IBAF's pages on the Internet Archive.",
    terms: {
      url: 'https://www.wbsc.org/en/data-protection/terms-of-service',
      updated: 'Jul 9, 2024',
      says: 'Forbids reproducing, republishing, downloading or storing material from wbsc.org beyond a copy of a reasonable number of pages, and forbids any robot, spider or automatic means of access or copying without prior written consent.',
    },
    robots: 'Allows everything.',
    contact: "privacy@wbsc.org; general contacts behind the envelope icon in wbsc.org's header.",
    publicOnSite: 'Yes: a WPBL player\'s page shows their World Cup lines (since Nov 13, 2026).',
    permission: 'Asked in Oct 2026, no answer. Shown on implied permission since Nov 2, 2026; a removal request is honored.',
    events: [
      { season: 2010, name: "Women's Baseball World Cup 2010 (IBAF, archived)", url: 'https://web.archive.org/web/2010/http://ibaf.prod.kgroup.eu/stats/2010/venezuela/' },
      wbscEvent('www.wbsc.org', '2012-womens-baseball-world-cup', 2012, "Women's Baseball World Cup 2012"),
      wbscEvent('www.wbsc.org', '2014-womens-baseball-world-cup', 2014, "Women's Baseball World Cup 2014"),
      wbscEvent('www.wbsc.org', '2016-womens-baseball-world-cup', 2016, "Women's Baseball World Cup 2016"),
      wbscEvent('www.wbsc.org', '2018-womens-baseball-world-cup', 2018, "Women's Baseball World Cup 2018"),
      wbscEvent('www.wbsc.org', '2023-ix-womens-baseball-world-cup-group-a', 2023, "Women's Baseball World Cup 2023, Group A"),
      wbscEvent('www.wbsc.org', '2023-ix-womens-baseball-world-cup-group-b', 2023, "Women's Baseball World Cup 2023, Group B"),
      wbscEvent('www.wbsc.org', '2024-ix-womens-baseball-world-cup-finals', 2024, "Women's Baseball World Cup Finals 2024"),
      wbscEvent('www.wbsc.org', '2026-x-womens-baseball-world-cup-group-stage-rockford', 2026, "Women's Baseball World Cup 2026, Group Rockford"),
      wbscEvent('www.wbsc.org', '2026-x-womens-baseball-world-cup-group-stage-tainan', 2026, "Women's Baseball World Cup 2026, Group Tainan"),
    ],
  },
  {
    keys: ['wbsc-americas'],
    name: 'Americas (WBSC)',
    publisher: 'WBSC Americas',
    url: 'https://www.wbscamericas.org',
    data: 'Box scores of the Pan American championships and qualifiers, summed per player per event; birth year, bats, throws, position.',
    method: "Automated: schedule and box score pages, fetched and cached on the owner's machine, each line checked against WBSC's own event totals.",
    terms: { url: 'https://www.wbscamericas.org/en/legal-privacy-policy', updated: null, says: REGIONAL_TERMS },
    robots: 'Allows everything.',
    contact: 'office@wbscamericas.org',
    publicOnSite: 'Yes, for WPBL players: their regional lines show on their player page.',
    permission: 'Not asked.',
    events: [
      wbscEvent('www.wbscamericas.org', '2022-womens-baseball-americas-world-cup-qualifier', 2022, "Pan American Women's Baseball Championship 2022"),
      wbscEvent('www.wbscamericas.org', '2025-v-panamericano-de-beisbol-femenino-pan-american-womens-baseball-championship', 2025, "Pan American Women's Baseball Championship 2025"),
      wbscEvent('www.wbscamericas.org', '2026-serie-clasificatoria-de-beisbol-femenino-womens-baseball-qualifying-series-2026', 2026, "Women's Baseball Qualifying Series 2026"),
    ],
  },
  {
    keys: ['wbsc-asia'],
    name: 'Asia (WBSC)',
    publisher: 'WBSC Asia (Baseball Federation of Asia)',
    url: 'https://www.wbscasia.org',
    data: 'Box scores of the Asian Cups and their qualifier, summed per player per event; birth year, bats, throws, position.',
    method: "Automated, as Americas. The 2023 Asian Cup's lines come from WBSC's event totals: its schedule leaves out a game the totals count.",
    terms: { url: 'https://www.wbscasia.org/en/legal-privacy-policy', updated: null, says: REGIONAL_TERMS },
    robots: 'Allows everything.',
    contact: 'office@wbscasia.org',
    publicOnSite: 'Yes, for WPBL players: their regional lines show on their player page.',
    permission: 'Not asked.',
    events: [
      wbscEvent('www.wbscasia.org', '2023-bfa-iii-womens-baseball-asian-cup', 2023, "BFA Women's Baseball Asia Cup 2023"),
      wbscEvent('www.wbscasia.org', '2025-womens-baseball-asian-cup-Qualifier', 2025, "BFA Women's Baseball Asia Cup Qualifier 2025"),
      wbscEvent('www.wbscasia.org', '2025-womens-baseball-asian-cup', 2025, "BFA Women's Baseball Asia Cup 2025"),
    ],
  },
  {
    keys: ['wbsc-europe'],
    name: 'Europe (WBSC)',
    publisher: 'WBSC Europe',
    url: 'https://www.wbsceurope.org',
    data: 'Box scores of the European championships, summed per player per event; birth year, bats, throws, position.',
    method: 'Automated, as Americas.',
    terms: { url: 'https://www.wbsceurope.org/en/legal-privacy-policy', updated: null, says: REGIONAL_TERMS },
    robots: 'Allows everything.',
    contact: 'office@wbsceurope.org',
    publicOnSite: 'Yes, for WPBL players: their regional lines show on their player page.',
    permission: 'Not asked.',
    events: [
      wbscEvent('www.wbsceurope.org', '2022-european-womens-baseball-championship', 2022, "European Women's Baseball Championship 2022"),
      wbscEvent('www.wbsceurope.org', 'womenseurobaseball25', 2025, "Women's Baseball European Championship 2025"),
    ],
  },
  {
    keys: ['venezuela'],
    name: 'Venezuela',
    publisher: 'Venezuelan Baseball Federation, on WBSC\'s platform',
    url: 'https://ven.wbsc.org',
    data: 'Box scores of the national league, national championships and national games, adult and youth, summed per player per event; birth date, bats, throws, position.',
    method: 'Automated, as Americas. Teams are states, so every player is Venezuelan.',
    terms: {
      url: null,
      updated: null,
      says: "No terms of its own. wbsc.org's Terms of Service name wbsc.org; they do not say whether they cover this subdomain.",
    },
    robots: 'Allows everything.',
    contact: 'No email published. Postal address in Caracas in the site footer.',
    publicOnSite: 'No.',
    permission: 'Not asked.',
    events: [
      wbscEvent('ven.wbsc.org', '2022-liga-venezolana-de-beisbol-femenino-lvbf', 2022, 'Liga Venezolana de Béisbol Femenino 2022'),
      wbscEvent('ven.wbsc.org', '2023-xiii-campeonato-nacional-femenino-adultas', 2023, 'XIII Campeonato Nacional Femenino Adultas'),
      wbscEvent('ven.wbsc.org', '2024-xiv-campeonato-nacional-femenino-adultas', 2024, 'XIV Campeonato Nacional Femenino Adultas'),
      wbscEvent('ven.wbsc.org', '2024-xxi-juegos-deportivos-nacionales-beisbol-femenino', 2024, 'XXI Juegos Deportivos Nacionales, Béisbol Femenino'),
      wbscEvent('ven.wbsc.org', '2025-viii-campeonato-nacional-femenino-juvenil', 2025, 'VIII Campeonato Nacional Femenino Juvenil'),
      wbscEvent('ven.wbsc.org', '2025-xv-campeonato-nacional-femenino-adultas', 2025, 'XV Campeonato Nacional Femenino Adultas'),
      wbscEvent('ven.wbsc.org', '2026-xvi-campeonato-nacional-femenino-adultas', 2026, 'XVI Campeonato Nacional Femenino Adultas'),
      wbscEvent('ven.wbsc.org', '2026-xxii-juegos-deportivos-nacionales-beisbol-femenino', 2026, 'XXII Juegos Deportivos Nacionales, Béisbol Femenino'),
    ],
  },
  {
    keys: ['japan'],
    name: 'Japan',
    publisher: 'Omyu Technology (一球速報.com, ScoreJust)',
    url: 'https://baseball.omyutech.com',
    data: "Season lines of every player in five women's cups, as each team's scorer entered them; full birth date, bats, throws, position. Names in kanji.",
    method: "Automated: each cup's team stats and roster JSON, 1.5 seconds apart, cached on the owner's machine.",
    terms: {
      url: 'https://www.omyutech.com/terms-sj/',
      updated: 'Mar 27, 2020',
      says: 'Article 20 forbids anyone using the service from collecting its content, data entered by scorers included, by crawling or scraping, and from passing it to third parties for commercial purposes. Article 14 keeps the rights with Omyu Technology or its licensors.',
    },
    robots: 'Allows everything.',
    contact: 'Support page at omyutech.com/support.',
    publicOnSite: 'No.',
    permission: 'Not asked.',
    events: [
      omyuCup('20250000993', 2025, "All-Japan Women's Adult Team Championship 2025"),
      omyuCup('20250024851', 2025, 'Premier Venus League 2025'),
      omyuCup('20260002150', 2026, "All-Japan Women's Championship 2026"),
      omyuCup('20260022217', 2026, "All-Japan Women's Adult Team Championship 2026"),
      omyuCup('20260007467', 2026, 'Premier Venus League 2026'),
    ],
  },
]
