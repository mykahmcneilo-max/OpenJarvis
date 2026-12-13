// The AI crew as game character classes (art: docs/rudy/concepts/model-bots-lineup.jpg, user-approved anime
// outfits, 2026-12-06). Every model you can chat with gets a portrait, a class and two stat bars.
import type { Catalog, Score } from './api';

export type Agent = {
  id: string; name: string; cls: string; bot: string; where: 'pc' | 'claude' | 'cloud' | 'auto';
  blurb: string; gb?: number; score?: Score; // score: measured by the nightly scoreboard, never made up
};

const BASE = import.meta.env.BASE_URL;
export const portrait = (bot: string) => `${BASE}bots/${bot}.webp`;

export function botFor(model?: string | null): string {
  const m = (model || '').toLowerCase();
  if (!m || m === 'auto') return 'qwen';
  if (m.includes('claude')) return 'claude';
  if (m.includes('coder') || m.includes('codex')) return 'codex';
  if (m.includes('gemma')) return 'gemma';
  if (m.includes('gemini')) return 'gemini';
  if (m.includes('deepseek')) return 'deepseek';
  if (m.includes('kimi') || m.includes('moonshot')) return 'kimi';
  if (m.includes('gpt') || m.includes('chatgpt')) return 'chatgpt';
  if (m.includes('qwen')) return 'qwen';
  return 'grok';
}

const CLASS: Record<string, string> = {
  qwen: 'Mecha Pilot', codex: 'Code Hacker', claude: 'Scholar Mage', gemma: 'Crystal Knight', gemini: 'Star Mage',
  deepseek: 'Deep-Sea Explorer', kimi: 'Moon Ninja', chatgpt: 'Class President', grok: 'Rock Star',
};
const pretty = (id: string) => id.replace(/^(moonshotai|deepseek-ai|zai-org)/, '').replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export function agentsFrom(catalog: Catalog | null): Agent[] {
  const out: Agent[] = [{
    id: 'auto', name: 'RUDY', cls: 'Squad Leader', bot: 'qwen', where: 'auto',
    blurb: 'Picks the right crew member for every message, on your PC first.',
  }];
  if (catalog?.claude) out.push({ id: 'claude', name: 'Claude', cls: 'Scholar Mage', bot: 'claude', where: 'claude',
    blurb: 'The strongest answers. Uses your Claude plan.' });
  for (const m of catalog?.local ?? []) {
    if (/rudy-|vl:/.test(m.name)) continue;
    const bot = botFor(m.name);
    out.push({ id: `local:${m.name}`, name: m.name, cls: CLASS[bot], bot, where: 'pc', gb: m.gb, score: catalog?.scores?.[m.name],
      blurb: m.gb > 16 ? 'Huge: uses your GPU and RAM together. Slow to start.' : 'Runs on your graphics card. Free and private.' });
  }
  out.push({ id: 'cloud', name: 'Best free cloud', cls: 'Rock Star', bot: 'grok', where: 'cloud',
    blurb: 'Tries big free online models until one answers. Nothing private is sent.' });
  for (const id of (catalog?.cloud ?? []).slice(0, 8)) {
    const bot = botFor(id);
    out.push({ id: `cloud:${id}`, name: pretty(id), cls: CLASS[bot], bot, where: 'cloud', blurb: 'Big free online model.' });
  }
  return out;
}

export const WHERE_TAG: Record<Agent['where'], string> = { auto: '✨ Auto', pc: '🖥️ Your PC', claude: '🟠 Claude plan', cloud: '☁️ Free cloud' };
