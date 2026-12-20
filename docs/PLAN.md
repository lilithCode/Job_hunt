# Job Hunt: project plan

## The problem

Applying for jobs means opening many sites, clicking each job, uploading the same resume and typing the same details again and again. New jobs get the most attention in their first hours, so slow applying also means late applying.

## The goal

Fill in your details once. Pick the kind of job you want and how new it should be. Press one button and the app applies to every matching job it can, then shows exactly what happened to each one.

## How it works

1. **Collect.** The app reads public job feeds and company hiring pages, and saves the jobs in a local database.
2. **Filter.** You pick job types, how recent, your level, and whether the job accepts people in your country.
3. **Queue.** One click adds every matching job to a queue (up to 600 a day by default).
4. **Apply.** A browser opens each application form, fills it from your profile, attaches your resume and submits it.
5. **Ask once.** If a form has a question your profile can't answer, the app doesn't guess. It asks you once, saves the answer and uses it on every other form with the same question.
6. **Track.** Every job ends as Applied, Waiting for an answer, Needs you, or Failed, with the reason.

## Where jobs come from

| Source | How we read it | How we apply |
|---|---|---|
| Company hiring pages on Greenhouse, Lever, Ashby, Workable | Public job APIs | Automatic |
| We Work Remotely, Remote OK, Remotive, Himalayas, Jobicy, Arbeitnow | Public feeds | Open the job, one click fills the form |
| Hacker News "Who is hiring" | Public API | Link to the post. New company pages found here join the automatic list |
| LinkedIn, Indeed, Glassdoor | JSearch API (free key needed), plus search links that open with your filters | Automatic when the same job is on a company page above, otherwise you apply on the site |

### Why LinkedIn and Indeed are different

Their rules don't allow bots to read pages or press Apply, and accounts that do it get restricted. Losing a LinkedIn account would hurt a job hunt more than it helps. So the app never logs in to them. It lists their jobs through an API and sends the application on the company's own page when there is one.

## Rules the app follows

- Never make up an answer. Unknown required questions go to the Questions page.
- Only mark a job Applied after the site shows a confirmation.
- Never try to get around a captcha. Those jobs go to Needs you, and the form opens already filled.
- Never apply twice to the same job.
- At most 2 applications per company in 90 days by default. Some companies reject people who send more.
- Wait between applications to the same hiring system.
- Keep personal data on this computer. The `data` folder is never committed.

## Pages

- **Jobs** (home): pick job types and how recent, see the matches, apply to all of them.
- **Applications**: live progress and the result of every job.
- **Questions**: things forms asked that your profile doesn't cover yet.
- **Profile**: your details, resume, certificates, experience, and cover letter.
- **Settings**: limits, speed, API key, job sources.

## Tech

- Next.js and TypeScript for the site and the API
- SQLite (built into Node) for storage, so there's nothing to install or host
- Playwright with the Chrome already on the computer, to fill the forms

It runs on your own computer, not on Vercel. Filling forms needs a real browser that stays open for a long time, and your resume and details stay private.

## Build steps

1. Database, profile and document uploads
2. Job sources and filters
3. Form filling and the apply queue
4. Pages
5. Tests against copies of real application forms, so no test ever sends a real application

## Later

- Email alerts for new matches
- A different resume for each job type
- More hiring systems (SmartRecruiters, Recruitee, Teamtailor)
