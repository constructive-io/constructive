import { escapeXml } from './tools';

export type TrackedActiveSkill = {
  name: string;
  location?: string;
  description?: string;
};

export const ACTIVE_SKILLS_CONTEXT_TYPE = 'constructive.active-skills';

export function formatActiveSkillsForCompaction(skills: readonly TrackedActiveSkill[]): string {
  if (!skills.length) return '';
  return [
    'These skills were active before compaction. Follow them if still relevant, or re-read their SKILL.md:',
    '<active_skills>',
    ...skills.map(({ name, location, description }) => {
      const where = location ? ` location="${escapeXml(location)}"` : '';
      const about = description ? ` — ${escapeXml(description)}` : '';
      return `  <skill name="${escapeXml(name)}"${where}>Active in this session${about}</skill>`;
    }),
    '</active_skills>'
  ].join('\n');
}

export function createActiveSkillsTracker(
  describe?: (name: string) => Omit<TrackedActiveSkill, 'name'> | undefined
) {
  const active = new Map<string, TrackedActiveSkill>();
  let preserved: TrackedActiveSkill[] = [];
  const list = () => [...active.values()].sort((a, b) => a.name.localeCompare(b.name));
  const noteActivated = ({ name, location, description }: TrackedActiveSkill) => {
    if (!name) return;
    const previous = active.get(name);
    const meta = describe?.(name);
    active.set(name, {
      name, location: location || previous?.location || meta?.location,
      description: description ?? previous?.description ?? meta?.description
    });
  };
  return {
    list,
    noteActivated,
    getActiveNames: (): ReadonlySet<string> => new Set(active.keys()),
    clear: () => active.clear(),
    notePrompt(text: string) {
      const block = /<skill\s+name="([^"]+)"\s+location="([^"]*)">\r?\n[\s\S]*?\r?\n<\/skill>(?:\r?\n\r?\n)?/y;
      for (let match = block.exec(text); match; match = block.exec(text)) {
        noteActivated({ name: match[1], location: match[2] });
      }
    },
    noteToolResult(toolName: string, args: Record<string, unknown> = {}, succeeded = true) {
      if (!succeeded) return;
      const tool = toolName.toLowerCase();
      if ((tool === 'activate_skill' || tool.endsWith('__activate_skill')) && typeof args.name === 'string') {
        noteActivated({ name: args.name.trim() });
      } else if (tool === 'read' || tool === 'read_file') {
        const file = typeof args.path === 'string' ? args.path : args.file_path;
        const location = typeof file === 'string' ? file.trim() : '';
        const match = /(?:^|[/\\])([a-z0-9][a-z0-9._-]*)[/\\]SKILL\.md$/i.exec(location);
        if (match) noteActivated({ name: match[1], location });
      }
    },
    compact() {
      if (active.size) preserved = list();
      active.clear();
    },
    takeCompactionContext() {
      const text = formatActiveSkillsForCompaction(preserved);
      preserved = [];
      return text;
    }
  };
}
