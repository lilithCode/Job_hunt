// "AI" in a title is only a tech job when one of these words is there too
const BUILDER = /\b(engineer|engineering|developer|scientist|research(er)?|programmer|intern(ship)?|architect|specialist|trainee|builder)\b/i
const AI = /\b(ai|a\.i\.|ml|llms?|genai|gen ai|generative|nlp|rag|mlops|machine learning|deep learning|computer vision|prompt|applied scientist)\b/i

type Role = { id: string; label: string; query: string; test: (title: string) => boolean }
const re = (r: RegExp) => (t: string) => r.test(t)

export const ROLES: Role[] = [
  { id: 'ai', label: 'AI / ML engineer', query: 'AI engineer', test: (t) => AI.test(t) && BUILDER.test(t) },
  { id: 'fullstack', label: 'Full stack', query: 'full stack developer', test: re(/\bfull[\s-]?stack\b|\bmern\b/i) },
  { id: 'frontend', label: 'Frontend / React', query: 'react developer', test: (t) => /\bfront[\s-]?end\b|\bui (engineer|developer)\b|\bweb developer\b/i.test(t) || (/\breact(\.?js)?\b(?! native)|\bnext\.?js\b|\bvue(\.?js)?\b|\bangular\b/i.test(t) && BUILDER.test(t)) },
  { id: 'backend', label: 'Backend / Node', query: 'node.js developer', test: re(/\bback[\s-]?end\b|\bnode(\.?js)?\b|\bapi (engineer|developer)\b|\bdjango\b|\bfastapi\b/i) },
  { id: 'software', label: 'Software engineer', query: 'software engineer', test: re(/\bsoftware (development )?(engineer|developer)|\b(sde|swe)\b|\bprogrammer\b|\bproduct engineer\b|\b(javascript|typescript) (engineer|developer)\b|\bweb (engineer|developer)\b|\bforward deployed engineer\b/i) },
  { id: 'python', label: 'Python', query: 'python developer', test: re(/\bpython\b/i) },
  { id: 'trainer', label: 'AI trainer', query: 'AI trainer coding', test: re(/\b(ai|llm|model) (trainer|tutor|evaluator|rater)\b|\bdata annotat|\bai training\b/i) },
  { id: 'data', label: 'Data', query: 'data engineer', test: re(/\bdata (engineer|scientist|analyst|science)\b|\banalytics engineer\b|\bbusiness intelligence\b/i) },
  { id: 'mobile', label: 'Mobile', query: 'react native developer', test: re(/\breact native\b|\bflutter\b|\b(ios|android|mobile) (app )?(engineer|developer)\b/i) },
  { id: 'devops', label: 'DevOps / cloud', query: 'devops engineer', test: re(/\bdevops\b|\bsre\b|\bsite reliability\b|\b(platform|cloud|infrastructure) engineer\b/i) },
  { id: 'qa', label: 'QA / testing', query: 'qa engineer', test: re(/\bqa\b|\bquality assurance\b|\bsdet\b|\btest (automation )?engineer\b/i) },
  { id: 'support', label: 'Technical support', query: 'support engineer', test: re(/\b(technical )?support (engineer|specialist)\b|\btechnical support\b|\b(solutions|implementation) engineer\b/i) },
  { id: 'design', label: 'UI / UX design', query: 'ui ux designer', test: re(/\b(product|web|ui|ux|ui\/ux|graphic|visual) design(er)?\b/i) },
]

export const roleLabel = (id: string) => ROLES.find((r) => r.id === id)?.label || id
export const rolesOf = (title: string) => ROLES.filter((r) => r.test(title)).map((r) => r.id)
