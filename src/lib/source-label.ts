const SOURCES: Record<string, string> = {
  greenhouse: 'Greenhouse',
  lever: 'Lever',
  ashby: 'Ashby',
  workable: 'Workable',
  wwr: 'We Work Remotely',
  remoteok: 'Remote OK',
  remotive: 'Remotive',
  himalayas: 'Himalayas',
  jobicy: 'Jobicy',
  arbeitnow: 'Arbeitnow',
  hn: 'Hacker News Who Is Hiring',
  jsearch: 'Google Jobs',
}

export const sourceLabel = (source: string, publisher = '') => publisher.trim() || SOURCES[source] || source
