import { Box, Typography } from '@mui/material'
import { CONTACT_EMAIL } from './lib/contact'
import { typePx } from './ui/scale'
import { TYPE_SCALE } from './ui/card'

// Privacy Policy + Terms of Service pages. Reachable at /privacy and /terms, linked
// from the footer, and used as the Google OAuth consent-screen policy links. Written
// to match how the site actually works (Supabase auth, a predictions game, feedback),
// not boilerplate. Plain language, no legalese theater.

const LAST_UPDATED = 'December 26, 2026'
const SITE = 'sportydolphin.fun'

// Underlined, because these links sit inside sentences: the site blue measures 2.5:1 against the
// dark theme's body text, under the 3:1 a color alone needs to mark a link (axe's
// link-in-text-block, which the layout sweep runs).
const INLINE_LINK_SX = { color: 'primary.main', textDecoration: 'underline', textUnderlineOffset: '2px' } as const

function LegalLayout({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Box sx={{ maxWidth: 760, mx: 'auto', px: { xs: 0.5, sm: 1 }, py: 1, lineHeight: 1.6 }}>
      <Typography sx={{ fontSize: TYPE_SCALE.page, fontWeight: 900, letterSpacing: typePx(-0.5) }}>
        {title}
      </Typography>
      <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary', mt: 0.5, mb: 3 }}>
        Last updated: {LAST_UPDATED}
      </Typography>
      {children}
      <Typography sx={{ fontSize: TYPE_SCALE.body, color: 'text.secondary', mt: 4, pt: 2, borderTop: '1px solid', borderColor: 'divider' }}>
        Questions? Email <Box component="a" href={`mailto:${CONTACT_EMAIL}`} sx={INLINE_LINK_SX}>{CONTACT_EMAIL}</Box>.
      </Typography>
    </Box>
  )
}

function H({ children }: { children: React.ReactNode }) {
  return (
    <Typography component="h2" sx={{ fontSize: TYPE_SCALE.heading, fontWeight: 800, mt: 3.5, mb: 1 }}>
      {children}
    </Typography>
  )
}

function P({ children }: { children: React.ReactNode }) {
  return (
    <Typography sx={{ fontSize: TYPE_SCALE.title, color: 'text.primary', mb: 1.25 }}>
      {children}
    </Typography>
  )
}

function Bullets({ items }: { items: React.ReactNode[] }) {
  return (
    <Box component="ul" sx={{ pl: 3, mb: 1.5, '& li': { fontSize: TYPE_SCALE.title, color: 'text.primary', mb: 0.6 } }}>
      {items.map((it, i) => <li key={i}>{it}</li>)}
    </Box>
  )
}

export function PrivacyPolicy() {
  return (
    <LegalLayout title="Privacy Policy">
      <P>
        {SITE} is a free, personal baseball stats project. It covers Major League Baseball and
        the Women's Pro Baseball League, and it includes an optional predictions game. This
        policy explains what information the site collects, why, and what happens to it. The
        short version: the site collects as little as it can, does not sell your data, and does
        not show ads.
      </P>

      <H>Who runs this site</H>
      <P>
        {SITE} is run by an individual hobbyist, not a company. You can reach the operator at{' '}
        {CONTACT_EMAIL}.
      </P>

      <H>Information the site collects</H>
      <P>You can browse most of the site without signing in. The site collects information only in these cases:</P>
      <Bullets items={[
        <><b>When you sign in with Google.</b> The site uses Google sign-in (through Supabase Auth) to create your account. From Google it receives your email address and basic profile information (such as your name and profile image). It does not receive your Google password.</>,
        <><b>When you use your account.</b> If you set a username or display name, make picks in the predictions game, or follow players and teams, that information is stored and tied to your account so the site can show it back to you.</>,
        <><b>When you send feedback.</b> If you use the feedback form, the message you write is stored, along with your account email if you are signed in, so the operator can read and respond.</>,
        <><b>When you help name who is in a fan photo.</b> No account is needed. The site stores the names you pick for a photo, a random identifier kept in your browser, and a scrambled (salted and hashed) form of your connection's IP address, never the address itself. These are used only to review the suggestions and to stop spam and abuse, and are never shown to other visitors. If you are signed in, your account is noted beside your suggestions.</>,
        <><b>When you comment on a story.</b> The site stores your comment, tied to your account, and shows it publicly with your username. A copy goes to a private Discord channel where the people who run the news section check comments. If you report a comment, the site stores that you did. If a comment of yours is removed, or your account is stopped from commenting, that is stored too. Deleting a comment erases its text from the site and from that channel.</>,
        <><b>When you submit photos.</b> You need an account. The site stores the photos you send (resized copies made on your device, without the location or camera details the original file carries), the name you ask to be credited as, any note and any names you pick for a photo, the date, and the wording of the permission you agreed to. Until a photo is approved it is kept privately and seen only by you and the operator. A photo that is not approved is deleted from storage within 30 days.</>,
        <><b>Basic technical data.</b> Like most websites, the hosting and database providers may process standard technical information (such as IP address and browser type) to run and secure the service.</>,
      ]} />
      <P>
        The site also stores some preferences directly in your browser (for example your theme
        choice, followed players and teams, recent searches, and notification state). This stays
        on your device and is not an account profile.
      </P>

      <H>How the information is used</H>
      <Bullets items={[
        'To sign you in and keep you signed in.',
        'To save and show your account content: username, predictions, record, and followed players and teams.',
        'To respond to feedback you send.',
        'To operate, secure, and improve the site.',
      ]} />
      <P>The site does not use your information for advertising and does not sell or rent it to anyone.</P>

      <H>Services the site relies on</H>
      <P>A few third-party services help run the site. When you use the site, some data is handled by:</P>
      <Bullets items={[
        <><b>Supabase</b> hosts the database and handles sign-in. Your account and account content are stored there.</>,
        <><b>Google</b> provides the sign-in. Your use of Google sign-in is also covered by Google's own privacy policy.</>,
        <><b>MLB Stats API and the official WPBL stats feed</b> supply the baseball data shown on the site. These are read-only sources; the site does not send your personal information to them.</>,
        <><b>Ko-fi</b> hosts the optional support link. If you follow it, any information you provide there is handled by Ko-fi under its own policy.</>,
        <><b>Cloudflare</b> serves the site and provides privacy-friendly, cookieless traffic analytics (aggregate page views and performance). It does not use cookies, does not track you across other sites, and does not collect personal information.</>,
      ]} />

      <H>Cookies and local storage</H>
      <P>
        The site uses cookies and browser local storage only for essential purposes: keeping you
        signed in and remembering your preferences. It does not use advertising or cross-site
        tracking cookies. The site's traffic analytics are cookieless, so they add no cookies of
        their own.
      </P>

      <H>Keeping and deleting your data</H>
      <P>
        Your account data is kept while your account exists. You can delete your account and
        everything attached to it at any time: see{' '}
        <Box component="a" href="/delete-account" sx={INLINE_LINK_SX}>Delete your account and data</Box>,
        which covers both the in-app route and how to ask by email if you can no longer sign in,
        and lists exactly what is removed and what is kept. You can also clear the
        browser-stored preferences at any time by clearing your browser data.
      </P>

      <H>Children</H>
      <P>
        This site is not directed to children under 13, and it does not knowingly collect
        information from them.
      </P>

      <H>Changes to this policy</H>
      <P>
        This policy may be updated from time to time. When it changes, the date at the top of the
        page will be updated.
      </P>

      <H>Not affiliated</H>
      <P>
        {SITE} is an independent fan project. It is not affiliated with, endorsed by, or
        sponsored by Major League Baseball, the Women's Pro Baseball League, or any team.
      </P>
    </LegalLayout>
  )
}

/**
 * The account-and-data deletion page, at its own URL.
 *
 * WHY IT IS A PAGE AND NOT A PARAGRAPH IN THE PRIVACY POLICY. Google Play's Data safety form
 * takes a "data deletion request" URL, and the requirement it has to satisfy is that someone
 * who is NOT signed in, and may not even have the app installed any more, can land on it cold
 * and find out how to get their data removed. A section of /privacy does not answer that: it
 * is one heading down a long page, and it is not a link that can be pasted into a store form
 * or an email. So this route exists to be a destination.
 *
 * IT MUST STAY REACHABLE WITHOUT AN ACCOUNT. No auth gate, no modal, no redirect to sign-in.
 * That is the whole point of it: the reader most likely to need this page is exactly the one
 * who has lost access to the account, and a page that asks them to sign in first to ask for
 * deletion is a page that fails the only case it was built for.
 *
 * KEEP IT TRUE. Everything under "What deleting removes" is what
 * `supabase/functions/delete-account/index.ts` actually does, table by table, and everything
 * under "What is kept" is what it deliberately leaves behind. If that function grows a table
 * or stops clearing one, this page becomes a false statement about personal data on a URL
 * handed to an app store. Change them together.
 */
export function DeleteAccount() {
  return (
    <LegalLayout title="Delete your account and data">
      <P>
        You can delete your {SITE} account and the data attached to it at any time, and you do
        not need anyone's permission to do it. There are two ways, below. Both remove the same
        things.
      </P>

      <H>Delete it yourself, right now</H>
      <P>
        This is immediate and does not wait on anybody.
      </P>
      <Bullets items={[
        <>Sign in at <Box component="a" href="/" sx={INLINE_LINK_SX}>{SITE}</Box>.</>,
        <>Open the account menu, then <b>Settings</b>.</>,
        <>Scroll to <b>Danger zone</b> and choose <b>Delete account</b>.</>,
        <>Type <b>DELETE</b> to confirm.</>,
      ]} />
      <P>
        The account is gone as soon as that finishes. There is no grace period and no undo, so
        do not do this expecting to change your mind.
      </P>

      <H>Or ask by email</H>
      <P>
        Use this if you cannot sign in: you have lost access to the Google account you signed up
        with, you no longer have the app, or the steps above will not work for you.
      </P>
      <P>
        Email <Box component="a" href={`mailto:${CONTACT_EMAIL}?subject=Delete%20my%20account`} sx={INLINE_LINK_SX}>{CONTACT_EMAIL}</Box> with
        the subject <b>Delete my account</b>, and say which email address the account uses. Send
        it from that address if you still can, since that is the quickest way to confirm the
        account is yours. If you cannot, say so and there will be another way to check.
      </P>
      <P>
        Requests are handled within <b>30 days</b>, and in practice much sooner. You will get a
        reply confirming when it is done.
      </P>

      <H>What deleting removes</H>
      <P>
        All of this goes, permanently:
      </P>
      <Bullets items={[
        <>Your sign-in record, including the email address and any linked Google sign-in.</>,
        <>Your username, and with it your name on any leaderboard.</>,
        <>Your saved preferences: followed teams and players, notification settings, theme and units, recent searches.</>,
        <>Your prediction history and prediction stats, including any streak or leaderboard standing.</>,
        <>Your Streak Survivor picks and record, and your postseason pick'em answers.</>,
        <>Your push notification subscriptions, so the site stops sending to your devices.</>,
        <>Your comments on stories. Where someone replied to one, a line marked Deleted stays in its place, with no name or words.</>,
        <>Stories you wrote that are not published, including ones in review.</>,
        <>Photos you submitted: ones still waiting for review are deleted, and published ones are taken off the site.</>,
      ]} />

      <H>What is kept, and why</H>
      <P>
        Six things survive, and none is tied to your account afterwards:
      </P>
      <Bullets items={[
        <><b>Anonymous usage counts.</b> Records of which pages and features were used have the
          account link stripped out, and what is left is a count with nobody attached. Deleting
          them outright would silently change historical totals for activity that really did
          happen.</>,
        <><b>Any feedback or bug report you sent.</b> The message text is kept so a reported bug
          does not vanish before it is fixed, but your name, account link and reply-to address
          are removed from it. If you would rather the message itself went too, say so in your
          email and it will be deleted.</>,
        <><b>That you once gave permission for your photos.</b> Your submitted photos are taken off the
          site, but the photographer record stays, marked with the date the permission ended, as the
          record of why those photos were shown. It holds the credit name, not your account.</>,
        <><b>Photo tags you suggested.</b> A tag says who is in a public photo, not anything about
          you, so it stays for the photo, with the account link removed.</>,
        <><b>Stories you published.</b> They stay on the site without your name or account link.</>,
        <><b>That a scouting page was opened.</b> The record keeps the page, the time and the country.
          Your email, account link, IP address and browser are removed from it.</>,
      ]} />
      <P>
        Nothing is kept that identifies you, and nothing is ever sold or shared. See the{' '}
        <Box component="a" href="/privacy" sx={INLINE_LINK_SX}>Privacy Policy</Box> for
        what is collected in the first place.
      </P>

      <H>Uninstalling the app is not the same thing</H>
      <P>
        Removing the app from a phone stops that device using it, but it does not delete the
        account or anything stored against it. Use one of the two routes above.
      </P>
    </LegalLayout>
  )
}

export function TermsOfService() {
  return (
    <LegalLayout title="Terms of Service">
      <P>
        Welcome to {SITE}, a free baseball stats project covering Major League Baseball and the
        Women's Pro Baseball League. By using the site you agree to these terms. If you do not
        agree, please do not use the site.
      </P>

      <H>What the site is</H>
      <P>
        {SITE} is a personal, non-commercial hobby project. It shows baseball statistics and
        includes an optional predictions game for fun. It is provided free of charge and is
        offered as-is, with no guarantee that it will always be available, complete, or accurate.
      </P>

      <H>Accuracy of the data</H>
      <P>
        Statistics and scores come from third-party sources, including the public MLB Stats API
        and the official WPBL stats feed. Every source behind the WPBL section, what was used from
        each and on what basis, is listed on the{' '}
        <Box component="a" href="/wpbl/sources" sx={INLINE_LINK_SX}>data sources</Box>{' '}
        page. The site does its best to present this data faithfully, but it cannot guarantee that
        everything is correct or up to date. Do not rely on the site for any decision that matters,
        and never for betting or wagering.
      </P>

      <H>Your account</H>
      <Bullets items={[
        'You sign in using Google. You are responsible for keeping your Google account secure.',
        'You agree to provide accurate information and not to impersonate anyone else.',
        'The operator may suspend or remove accounts that abuse the site or these terms.',
      ]} />

      <H>The predictions game</H>
      <P>
        The predictions game is for entertainment only. It does not involve real money, wagering,
        or prizes. Standings and records are just for fun.
      </P>

      <H>Acceptable use</H>
      <P>You agree not to:</P>
      <Bullets items={[
        'Use the site for any unlawful purpose.',
        'Attempt to disrupt, overload, attack, or gain unauthorized access to the site or its data.',
        'Scrape or bulk-download the site in a way that harms its operation.',
        'Submit abusive, hateful, or unlawful content through the feedback form.',
      ]} />

      <H>Comments</H>
      <P>
        Signed-in readers with a username can comment on stories. You must be at least 13 years old. A
        comment is public and shows your username. You keep the rights to what you write and give{' '}
        {SITE} permission to show it on this website. Do not post abuse, harassment, slurs, threats,
        sexual remarks, private information about anyone, spam or links. Comments are filtered
        automatically and not read before they appear. The operator may remove any comment, turn
        comments off, or stop an account from commenting. You can report a comment to have it checked,
        and delete your own at any time.
      </P>

      <H>Submitting photos</H>
      <P>
        You can send photos you took at Women's Pro Baseball League games from the photos page,
        signed in. By sending them you confirm that you took them and that you are at least 13
        years old, and you give {SITE} permission to show them on this website, credited to the
        name you enter. That permission covers this website only: not social media, not print. You
        keep the rights to your photos. Every photo is reviewed before it appears, and the operator
        may decline or remove any photo. Do not send photos where a member of the public or a child
        is the subject, or anything that is not from the league. You can withdraw a waiting photo or
        take down a published one at any time from the same page, and deleting your account takes
        all of them down.
      </P>

      <H>Naming who is in fan photos</H>
      <P>
        Anyone can suggest who is in a published fan photo. A suggestion is
        not a tag: nothing appears on the site until the operator has checked it, and the operator
        may reject any suggestion or stop accepting them from anyone. Please suggest only people you
        actually recognize. If a photo should not be on the site at all (for example it shows a
        child or a member of the public as its subject), use its Report button or email{' '}
        {CONTACT_EMAIL}, and it is taken out of view until it has been reviewed.
      </P>

      <H>Names and logos</H>
      <P>
        Team names, logos, and other marks shown on the site belong to their respective owners
        and are used only to identify teams and players. {SITE} claims no ownership of them and is
        not affiliated with, endorsed by, or sponsored by Major League Baseball, the Women's Pro
        Baseball League, or any team.
      </P>

      <H>No warranty and limitation of liability</H>
      <P>
        The site is provided without warranties of any kind. To the fullest extent allowed by law,
        the operator is not liable for any damages arising from your use of, or inability to use,
        the site.
      </P>

      <H>Changes to these terms</H>
      <P>
        These terms may be updated from time to time. When they change, the date at the top of the
        page will be updated. Continuing to use the site after a change means you accept the
        updated terms.
      </P>

      <H>Contact</H>
      <P>
        If you have any questions about these terms, email {CONTACT_EMAIL}.
      </P>
    </LegalLayout>
  )
}
