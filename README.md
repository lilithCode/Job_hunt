# Job Hunt

I made this so I don't have to fill the same job form again and again.

You add your details and resume once, pick the kind of job you want, and it finds recent remote jobs from any country. The default age filter is one hour.

Everyone who uses it makes their own account. Each person's profile, resume, answers and applications are kept in their own folder and database under `data/people`, so nobody can see anyone else's. Only the job list is shared. The `data` folder never gets pushed to GitHub.

## How to run it

You need Node 24 or newer and Google Chrome.

```bash
npm install
npm run build
npm start
```

Then open http://localhost:4800

Create an account, then:

1. Go to **Profile**, fill in your details and upload your resume.
2. Go to **Jobs** and pick the job types you want.
3. Pick how new the jobs should be. Each time range shows how many jobs are ready to send.
4. Click **Apply to N jobs**.

You get 10 seconds to undo before anything is sent.

In **Settings**, turn on notifications to hear about new jobs and your applications, even when the app is closed. New jobs are told together, at most every 30 minutes. On an iPhone, add the app to the Home Screen first.

## Keep it running all day (Linux)

Save this as `~/.config/systemd/user/job-hunt.service` and change the folder to yours:

```ini
[Unit]
Description=Job Hunt

[Service]
WorkingDirectory=%h/Job_hunt
Environment=NEXT_DIST_DIR=.next-job-hunt-live
ExecStart=/usr/bin/node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 4800
Restart=always
RestartSec=5

[Install]
WantedBy=default.target
```

Then run:

```bash
systemctl --user enable job-hunt
npm run deploy
```

Run `npm run deploy` again after every change.

On a server without a screen, add `Environment=JOB_HUNT_SERVER=1`. Jobs you finish yourself then open in your own browser. If the server has no Google Chrome, run `npx playwright-core install chromium` and set `BROWSER_PATH` to it.

Run it in one place only. Two copies don't know about each other and could apply to the same job twice.

To open it on your phone, use [Tailscale](https://tailscale.com) and add `Environment=JOB_HUNT_HOST=your-laptop.your-tailnet.ts.net:8443` to the file. 
## Accounts

- `npm run first-account -- you@example.com` moves the data from the version before accounts into the first account. It keeps a copy in `data/jobs-before-accounts.db`.
- `npm run reset-link -- person@example.com` makes a link for someone who forgot their password. It works once, for 24 hours.
- The owner can connect Gmail in Settings with an app password. Job Hunt then reads job emails every 5 minutes and updates the Tracking page. It never changes or sends anything.
- Set `JOB_HUNT_SIGNUP=closed` to stop new accounts. There is room for 100, change it with `JOB_HUNT_MAX_PEOPLE`.
- Set `JOB_HUNT_PUBLIC=name.vercel.app` when people reach the server through another address.
- New accounts can send 25 applications a day. All accounts share one queue that takes turns, with a pause between forms on the same hiring system.

## Where the jobs come from

- **Company job pages** on Greenhouse, Lever, Ashby and Workable. These get filled and sent for you.
- **Job sites** like We Work Remotely, Remote OK, Remotive, Himalayas and Jobicy. In the background the app looks for the same job on the company's own page. When it finds it, the job moves to **Ready to send**. The rest stay under **Apply yourself**, where you open them and mark them as applied.
- An older job under **Needs you** can be checked again with **Recheck company page** if its company has since added a supported application page.
- Himalayas and Jobicy block automatic tools, so their jobs open in your normal browser.
- **LinkedIn and Indeed** don't allow unauthorized bots. Add a free JSearch key in Settings to see some listings from these and other sites through Google Jobs. JSearch checks every four hours on its free plan; open the job's source link and apply yourself.
- **Wellfound, Remote.co and FlexJobs** are available as direct links under **Apply yourself**. Job Hunt doesn't collect listings from these sites, so use their own job alerts for new-post notifications.

## Good to know

- If a form asks something your profile can't answer, the job waits on the **Questions** page. Answer it once and every job with the same question uses it.
- A job only counts as applied when the site says it got it.
- Captchas are left for you.
- One role posted for many countries is sent once.
- On a free server, **Free limits** in Settings shows how much of the Oracle and Vercel free plans is used. Near a limit the app stops by itself, and starts again when it refills.
- **Apply automatically** in Settings sends new matches as soon as they are found, without asking. It is off until you turn it on, and it follows your filters and limits.
- By default it sends up to 25 a day and 2 per company every 90 days. You can change this in Settings. The count on the Apply button already leaves out what goes over these limits.

## Tests

```bash
npm test
```

The tests use copies of real forms on your own computer, so nothing goes to a real company.
