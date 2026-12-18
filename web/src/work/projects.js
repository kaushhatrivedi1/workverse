// Inside Jira each team is one of the client's projects with its own people, so a plan is staffed, and a leaver's work
// handed over, within the project. The local demo is one company whose teams help each other out.
import { inForge } from '../api.js';

/** The company with only this project's people to choose from. Everyone, if the project would be left with nobody. */
export function staffedBy(c, team, except) {
  const own = c.people.filter(p => p.team === team);
  return inForge && own.some(p => p.active && p.id !== except) ? { ...c, people: own } : c;
}
