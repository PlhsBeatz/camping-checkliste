/**
 * Project-Status ↔ Milestone abgleichen und Status → Issue-Labels spiegeln.
 *
 * Planung läuft nur über den Milestone (= Version):
 *   - offenes Issue mit Milestone, Status Backlog/leer → Status „Todo“
 *   - offenes Issue ohne Milestone, Status „Todo“       → Status „Backlog“
 * Danach werden die Labels status:* für die In-App-Anzeige gesetzt
 * (die App kann das user-eigene Project nicht lesen).
 *
 * Env:
 *   GH_PROJECT_TOKEN oder GITHUB_TOKEN – Classic-PAT mit repo + project
 *   PROJECT_OWNER – z. B. PlhsBeatz (Default)
 *   PROJECT_NUMBER – Project-Nummer aus der URL …/projects/N
 *   PROJECT_OWNER_TYPE – user | organization (Default: user)
 *   MODE – backfill | item | issue (Default: item bei ITEM_NODE_ID, issue bei ISSUE_NUMBER, sonst backfill)
 *   ITEM_NODE_ID – bei MODE=item: einzelnes ProjectV2Item
 *   ISSUE_NUMBER – bei MODE=issue: Issue-Nummer (z. B. aus dem milestoned-Event)
 *   REPO_FULL – nur Issues dieses Repos (Default: PlhsBeatz/camping-checkliste)
 *   DRY_RUN – „1“: nur anzeigen, nichts ändern
 */

const TOKEN = (process.env.GH_PROJECT_TOKEN || process.env.GITHUB_TOKEN || '').trim()
const OWNER = (process.env.PROJECT_OWNER || 'PlhsBeatz').trim()
const OWNER_TYPE = (process.env.PROJECT_OWNER_TYPE || 'user').trim().toLowerCase()
const PROJECT_NUMBER = Number(process.env.PROJECT_NUMBER || '0')
const REPO_FULL = (process.env.REPO_FULL || 'PlhsBeatz/camping-checkliste').trim()
const ITEM_NODE_ID = (process.env.ITEM_NODE_ID || '').trim()
const ISSUE_NUMBER = Number(process.env.ISSUE_NUMBER || '0')
const DRY_RUN = ['1', 'true', 'yes'].includes((process.env.DRY_RUN || '').trim().toLowerCase())
const MODE =
  (process.env.MODE || '').trim() ||
  (ITEM_NODE_ID ? 'item' : ISSUE_NUMBER ? 'issue' : 'backfill')

const STATUS_FIELD_NAME = 'Status'
const STATUS_BACKLOG = 'Backlog'
const STATUS_TODO = 'Todo'

/** Alle Labels, die dieses Skript verwaltet (inkl. Altlasten, werden entfernt). */
const ALL_MIRROR_LABELS = [
  'roadmap',
  'status:todo',
  'status:in-progress',
  'status:in-test',
  'status:geplant',
  'status:in-arbeit',
  'status:erledigt',
  'status:done',
]

/**
 * „Geplant“ steht im Milestone – daher kein `roadmap`-Label mehr.
 * @type {Record<string, string[]>}
 */
const STATUS_TO_LABELS = {
  Backlog: [],
  Todo: ['status:todo'],
  'In Progress': ['status:in-progress'],
  'In Test': ['status:in-test'],
  Done: [],
}

if (!TOKEN) {
  console.error('GH_PROJECT_TOKEN / GITHUB_TOKEN fehlt')
  process.exit(1)
}
if (!PROJECT_NUMBER || Number.isNaN(PROJECT_NUMBER)) {
  console.error('PROJECT_NUMBER fehlt oder ist ungültig (z. B. 1 aus …/projects/1)')
  process.exit(1)
}

async function ghGraphql(query, variables = {}) {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
      'User-Agent': 'CampCheck-project-sync',
      Accept: 'application/vnd.github+json',
    },
    body: JSON.stringify({ query, variables }),
  })
  const json = await res.json()
  if (!res.ok || json.errors?.length) {
    const msg = json.errors?.map((e) => e.message).join('; ') || (await res.text().catch(() => ''))
    throw new Error(`GraphQL ${res.status}: ${msg || JSON.stringify(json).slice(0, 300)}`)
  }
  return json.data
}

async function ghRest(path, init = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'CampCheck-project-sync',
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`REST ${path} → ${res.status}: ${text.slice(0, 200)}`)
  }
  if (res.status === 204) return null
  return res.json()
}

function isOrg() {
  return OWNER_TYPE === 'organization' || OWNER_TYPE === 'org'
}

/** Gemeinsamer Teil für Item-Abfragen: Status + Issue inkl. Milestone/State. */
const ITEM_FIELDS = `
  id
  project { number }
  fieldValueByName(name: "${STATUS_FIELD_NAME}") {
    ... on ProjectV2ItemFieldSingleSelectValue { name }
  }
  content {
    __typename
    ... on Issue {
      number
      state
      milestone { title }
      repository { nameWithOwner }
    }
  }
`

/**
 * Project-ID, Status-Feld-ID und Option-IDs (Name → ID).
 * @returns {Promise<{ id: string, statusFieldId: string, options: Map<string, string> }>}
 */
async function getProject() {
  const root = isOrg() ? 'organization' : 'user'
  const data = await ghGraphql(
    `
    query($login: String!, $number: Int!) {
      ${root}(login: $login) {
        projectV2(number: $number) {
          id
          field(name: "${STATUS_FIELD_NAME}") {
            ... on ProjectV2SingleSelectField {
              id
              options { id name }
            }
          }
        }
      }
    }
  `,
    { login: OWNER, number: PROJECT_NUMBER }
  )
  const project = data[root]?.projectV2
  if (!project?.id) {
    throw new Error(`Project #${PROJECT_NUMBER} für ${OWNER_TYPE} ${OWNER} nicht gefunden`)
  }
  if (!project.field?.id) {
    throw new Error(`Feld "${STATUS_FIELD_NAME}" im Project nicht gefunden`)
  }
  const options = new Map((project.field.options || []).map((o) => [o.name, o.id]))
  return { id: project.id, statusFieldId: project.field.id, options }
}

/**
 * @param {string} itemId
 */
async function getItem(itemId) {
  const data = await ghGraphql(
    `
    query($id: ID!) {
      node(id: $id) {
        ... on ProjectV2Item { ${ITEM_FIELDS} }
      }
    }
  `,
    { id: itemId }
  )
  return data.node ?? null
}

/**
 * Project-Item(s) eines Issues in diesem Project.
 * @param {number} issueNumber
 */
async function getItemsForIssue(issueNumber) {
  const [owner, name] = REPO_FULL.split('/')
  const data = await ghGraphql(
    `
    query($owner: String!, $name: String!, $number: Int!) {
      repository(owner: $owner, name: $name) {
        issue(number: $number) {
          projectItems(first: 20) {
            nodes { ${ITEM_FIELDS} }
          }
        }
      }
    }
  `,
    { owner, name, number: issueNumber }
  )
  const nodes = data.repository?.issue?.projectItems?.nodes || []
  return nodes.filter((n) => n.project?.number === PROJECT_NUMBER)
}

/**
 * @param {string} projectId
 */
async function* iterateProjectItems(projectId) {
  let cursor = null
  for (;;) {
    const data = await ghGraphql(
      `
      query($id: ID!, $cursor: String) {
        node(id: $id) {
          ... on ProjectV2 {
            items(first: 50, after: $cursor) {
              pageInfo { hasNextPage endCursor }
              nodes { ${ITEM_FIELDS} }
            }
          }
        }
      }
    `,
      { id: projectId, cursor }
    )
    const items = data.node?.items
    if (!items) break
    for (const n of items.nodes || []) {
      yield n
    }
    if (!items.pageInfo?.hasNextPage) break
    cursor = items.pageInfo.endCursor
  }
}

/**
 * Gewünschter Status aus Milestone ableiten (nur Backlog ↔ Todo, nur offene Issues).
 * @param {string | null} status
 * @param {{ state: string, milestone: { title: string } | null }} issue
 * @returns {string | null} neuer Status oder null = unverändert
 */
function derivedStatus(status, issue) {
  if (issue.state !== 'OPEN') return null
  const hasMilestone = !!issue.milestone
  if (hasMilestone && (!status || status === STATUS_BACKLOG)) return STATUS_TODO
  if (!hasMilestone && status === STATUS_TODO) return STATUS_BACKLOG
  return null
}

/**
 * @param {{ id: string, statusFieldId: string, options: Map<string, string> }} project
 * @param {string} itemId
 * @param {string} statusName
 */
async function setItemStatus(project, itemId, statusName) {
  const optionId = project.options.get(statusName)
  if (!optionId) throw new Error(`Status-Option "${statusName}" im Project nicht gefunden`)
  if (DRY_RUN) return
  await ghGraphql(
    `
    mutation($project: ID!, $item: ID!, $field: ID!, $option: String!) {
      updateProjectV2ItemFieldValue(input: {
        projectId: $project, itemId: $item, fieldId: $field,
        value: { singleSelectOptionId: $option }
      }) { projectV2Item { id } }
    }
  `,
    { project: project.id, item: itemId, field: project.statusFieldId, option: optionId }
  )
}

/**
 * @param {string} repoFull
 * @param {number} issueNumber
 * @param {string | null} statusName
 */
async function syncIssueLabels(repoFull, issueNumber, statusName) {
  const statusKey = statusName || STATUS_BACKLOG
  const desired = STATUS_TO_LABELS[statusKey]
  if (desired === undefined) {
    console.log(`Skip #${issueNumber}: unbekannter Status "${statusName}"`)
    return
  }

  const [owner, repo] = repoFull.split('/')
  const issue = await ghRest(`/repos/${owner}/${repo}/issues/${issueNumber}`)
  const current = (issue.labels || []).map((l) => (typeof l === 'string' ? l : l.name))
  const kept = current.filter((n) => !ALL_MIRROR_LABELS.includes(n))
  const next = [...new Set([...kept, ...desired])].sort()
  const curSorted = [...current].sort()
  if (next.join('\0') === curSorted.join('\0')) {
    console.log(`OK #${issueNumber} (${statusKey}: unverändert)`)
    return
  }

  if (!DRY_RUN) {
    await ghRest(`/repos/${owner}/${repo}/issues/${issueNumber}/labels`, {
      method: 'PUT',
      body: JSON.stringify({ labels: next }),
    })
  }
  console.log(
    `${DRY_RUN ? '[dry] ' : ''}Labels #${issueNumber}: ${statusKey} → [${desired.join(', ') || 'keine Spiegel-Labels'}]`
  )
}

/**
 * Ein Project-Item: Status ggf. aus Milestone ableiten, dann Labels spiegeln.
 * @param {{ id: string, statusFieldId: string, options: Map<string, string> }} project
 * @param {any} node ProjectV2Item mit ITEM_FIELDS
 */
async function syncItem(project, node) {
  const content = node?.content
  if (!content || content.__typename !== 'Issue') return false
  const repoFull = content.repository?.nameWithOwner
  if (!repoFull || !content.number) return false
  if (repoFull.toLowerCase() !== REPO_FULL.toLowerCase()) {
    console.log(`Skip #${content.number} (${repoFull}) – anderes Repo`)
    return false
  }

  let status = node.fieldValueByName?.name ?? null
  const next = derivedStatus(status, content)
  if (next) {
    await setItemStatus(project, node.id, next)
    console.log(
      `${DRY_RUN ? '[dry] ' : ''}Status #${content.number}: ${status || '—'} → ${next}` +
        ` (Milestone: ${content.milestone?.title ?? 'keiner'})`
    )
    status = next
  }

  await syncIssueLabels(repoFull, content.number, status)
  return true
}

async function backfill(project) {
  let count = 0
  for await (const node of iterateProjectItems(project.id)) {
    if (await syncItem(project, node)) count += 1
  }
  console.log(`Backfill fertig: ${count} Issues geprüft`)
}

async function main() {
  console.log(
    `Mode=${MODE} owner=${OWNER} project=#${PROJECT_NUMBER} repo=${REPO_FULL}${DRY_RUN ? ' (dry run)' : ''}`
  )
  const project = await getProject()

  if (MODE === 'item') {
    if (!ITEM_NODE_ID) throw new Error('MODE=item erfordert ITEM_NODE_ID')
    const node = await getItem(ITEM_NODE_ID)
    if (!(await syncItem(project, node))) console.log(`Item ${ITEM_NODE_ID}: kein Issue – skip`)
    return
  }

  if (MODE === 'issue') {
    if (!ISSUE_NUMBER) throw new Error('MODE=issue erfordert ISSUE_NUMBER')
    const nodes = await getItemsForIssue(ISSUE_NUMBER)
    if (nodes.length === 0) {
      console.log(`#${ISSUE_NUMBER} ist (noch) nicht im Project – skip`)
      return
    }
    for (const node of nodes) await syncItem(project, node)
    return
  }

  await backfill(project)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
