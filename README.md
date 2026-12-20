# Job Hunt

I made this so I don't have to fill the same job form again and again.

You add your details and resume once, pick the kind of job you want, and it applies to the newest remote jobs for you, from any country.

It runs on your own laptop. Your resume and details stay in the `data` folder, which never gets pushed to GitHub.

## How to run it

You need Node 24 or newer and Google Chrome.

```bash
npm install
npm run build
npm start
```

Then open http://localhost:4800

1. Go to **Profile**, fill in your details and upload your resume.
2. Go to **Jobs** and pick the job types you want.
3. Pick how new the jobs should be. Each time range shows how many jobs are ready to send.
4. Click **Apply to N jobs**.

You get 10 seconds to undo before anything is sent.

## Where the jobs come from

- **Company job pages** on Greenhouse, Lever, Ashby and Workable. These get filled and sent for you.
- **Job sites** like We Work Remotely, Remote OK, Remotive, Himalayas and Jobicy. In the background the app looks for the same job on the company's own page. When it finds it, the job moves to **Ready to send**. The rest stay under **Apply yourself**, where you open them and mark them as applied.
- Himalayas and Jobicy block automatic tools, so their jobs open in your normal browser.
- **LinkedIn and Indeed** don't allow bots, so you only get a search link for them. Add a free JSearch key in Settings and their jobs show up in the list too.

## Good to know

- If a form asks something your profile can't answer, the job waits on the **Questions** page. Answer it once and every job with the same question uses it.
- A job only counts as applied when the site says it got it.
- Captchas are left for you.
- One role posted for many countries is sent once.
- By default it sends up to 600 a day and 2 per company every 90 days. You can change this in Settings. The count on the Apply button already leaves out what goes over these limits.

## Tests

```bash
npm test
```

The tests use copies of real forms on your own computer, so nothing goes to a real company.
