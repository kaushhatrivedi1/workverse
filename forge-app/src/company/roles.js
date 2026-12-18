// PLACEHOLDER: planned, not used anywhere yet, so it protects nothing. What each kind of person should see in Workverse.
//
// Today every page runs as the person viewing it, so Jira and Confluence decide which projects they can open, and only
// a Jira admin can load the demo. Inside a project everyone sees the same. This table is the next step.
//
// To build it, take the role from Jira, never from a Confluence page, which people can edit:
//   admin      Jira's "Administer Jira" permission (already checked: isAdmin in atlassian.js)
//   lead       Jira's "Administer projects" permission in that project
//   developer  anyone else who can open the project
// Then check `may` in resolver.js before answering, because hiding a button in the web app doesn't protect the data.
// It needs a paid Jira plan: on the Free plan everyone is an admin of every project.

export const ROLES = {
  admin: { projects: 'all', can: ['tickets', 'drift', 'people', 'leave', 'approvePlan', 'changeTeam', 'loadDemo', 'settings'] },
  lead: { projects: 'own', can: ['tickets', 'drift', 'people', 'leave', 'approvePlan', 'changeTeam'] },
  developer: { projects: 'own', can: ['tickets', 'drift'] },
};

export const may = (role, what) => ROLES[role]?.can.includes(what) ?? false;
