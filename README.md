# Job Hunt

Fill in your details once, pick the kind of job you want, and apply to every match with one click. Newest jobs first.

It runs on your own computer. Your resume and details stay in the `data` folder, which is never pushed.

## Run it

You need Node 24 or newer and Google Chrome.

```bash
npm install
npm run build
npm start
```

Open http://localhost:4800, go to **Profile**, add your details and resume, then press **Apply** on the **Jobs** page.

Keep it running to collect new jobs. Each company page is read about every 30 minutes.

You can also load a profile from a file. Copy `profile.example.json` to `data/my-profile.json`, change it, then run:

```bash
npm run load-profile -- data/my-profile.json
```

## How it applies

| Job is on | What happens |
|---|---|
| A company page on Greenhouse, Lever, Ashby or Workable | Filled and sent for you |
| Any other job site | **Open and fill** opens it in a window with a "Fill my details" button. You check it and send it |
| LinkedIn or Indeed | You apply on the site. Their rules ban bots and they restrict accounts that use them |

- A question your profile can't answer is never guessed. It goes to **Questions**, and one answer works for every job that asks the same thing.
- A job is only marked Applied after the site confirms it.
- Captchas are left for you.
- By default it sends up to 600 applications a day and 2 per company every 90 days. Change this in **Settings**.

## LinkedIn and Indeed listings

Add a free [JSearch](https://rapidapi.com/letscrape-6bRBa3QguO5/api/jsearch) key in **Settings** to see their jobs in the list.

## Tests

```bash
npm test
```

The tests fill copies of real application forms on a local server. They never contact a company.

## Folders

- `src/app`: pages and API routes
- `src/lib/sources`: reading job sites
- `src/lib/apply`: answering questions, filling forms, the queue worker
- `src/data/companies.json`: company hiring pages to read
- `docs/PLAN.md`: the project plan
