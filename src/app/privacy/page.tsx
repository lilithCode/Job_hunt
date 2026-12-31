import Link from 'next/link'
import { Logo } from '../logo'

const PARTS: [string, string[]][] = [
  ['What is saved', ['Your email and a scrambled version of your password. Nobody can read the password itself.', 'What you add to your profile: your details, resume, certificates and saved answers.', 'Your application history, with a picture of each form after it was sent.', 'If you turn on notifications, the address your browser gives for them.']],
  ['Who sees it', ['The company you apply to gets your details, resume and answers. That only happens for jobs you choose, or for new matches if you turn on Apply automatically in Settings.', 'Other people who use Job Hunt can\'t see any of it.', 'The person who runs this site can reach the server where it is stored. It is not sold or shared, and there are no ads or trackers.']],
  ['How long it stays', ['Until you delete it. Settings has a Delete account button that removes your profile, files, answers and history right away.', 'Applications you already sent stay with the companies. Ask them if you want those removed.']],
  ['Good to know', ['Job Hunt fills forms for you, but you are responsible for what is sent in your name. Check your profile before you apply.', 'This is a small personal project and still new, so keep your own copy of your resume.']],
]

export const metadata = { title: 'Privacy, Job Hunt' }
export default function Privacy() {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-10">
      <Link href="/" className="mb-8 inline-block text-fresh-deep"><Logo /></Link>
      <h1 className="text-[2.125rem] leading-10 font-bold tracking-[-0.015em]">Privacy</h1>
      <p className="mt-1.5 text-soft">What Job Hunt keeps about you, in plain words.</p>
      {PARTS.map(([title, lines]) => (
        <section key={title} className="surface mt-3 p-4 sm:p-5">
          <h2 className="text-base font-semibold tracking-tight">{title}</h2>
          <ul className="mt-2 grid list-disc gap-1.5 pl-5">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
        </section>
      ))}
      <p className="mt-4 text-soft">Questions? Write on <a className="font-semibold text-fresh-deep underline underline-offset-4" href="https://github.com/lilithCode/Job_hunt/issues" target="_blank" rel="noreferrer">GitHub</a>. Don't post personal details there, everyone can read it.</p>
    </main>
  )
}
