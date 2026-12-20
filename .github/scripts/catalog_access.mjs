// Never take an author or repository ID from the issue body.
const owner = 105324664;
const repository = 1170454127;

export function canApplyIssue(event) {
  const { issue, repositoryId, ownerId, senderId, actorId, triggeringId, editorId } = event || {};
  if (!issue || issue.pull_request || issue.state !== 'open' || repositoryId !== repository) return false;
  if (![ownerId, senderId, actorId, triggeringId, issue.user?.id, editorId].every(id => id === owner)) return false;
  if (event.manual) return true;
  const original = event.original;
  return ['opened', 'edited'].includes(event.action)
    && original?.user?.id === owner && original.id === issue.id
    && original.body === issue.body && original.title === issue.title
    && original.updated_at === issue.updated_at;
}

export async function checkedEvent({ github, context, triggeringActor, actorId, number }) {
  const { owner: login, repo } = context.repo;
  const { data: issue } = await github.rest.issues.get({ owner: login, repo, issue_number: number });
  if (issue.pull_request || issue.user?.id !== owner || issue.state !== 'open') return null;
  const { data: triggering } = await github.rest.users.getByUsername({ username: triggeringActor });
  const response = await github.graphql(`query($login:String!, $repo:String!, $number:Int!) {
    repository(owner:$login, name:$repo) {
      issue(number:$number) { title body lastEditedAt editor { ... on User { databaseId } } }
    }
  }`, { login, repo, number });
  const current = response.repository.issue;
  if (issue.body !== current.body || issue.title !== current.title) return null;
  const payload = context.payload;
  const event = {
    issue, original: payload.issue, action: payload.action,
    manual: context.eventName === 'workflow_dispatch',
    senderId: payload.sender?.id, actorId: Number(actorId), triggeringId: triggering.id,
    editorId: current.lastEditedAt ? current.editor?.databaseId : issue.user.id,
    repositoryId: payload.repository.id, ownerId: payload.repository.owner.id,
  };
  return canApplyIssue(event) ? event : null;
}
