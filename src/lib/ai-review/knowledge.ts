import { readFileSync } from 'fs';
import path from 'path';

import type { AiReviewPacket, AiReviewTopic } from '@/types/ai-review';

export const AI_REVIEW_RULES_VERSION = '2026-08-14.1';

const RULE_ROOT = path.join(process.cwd(), 'src', 'lib', 'ai-review', 'rules');

const TOPIC_FILES: Record<AiReviewTopic, string[]> = {
  foundation: [
    'server_modules__05_logic_contradiction.md',
    'server_modules__07_regulation_timeliness.md',
    'server_modules__08_terminology_consistency.md',
    'server_modules__10_review_checklist.md',
    'server_modules__12_rule_engine.md',
  ],
  rights: ['server_modules__04_rights_inspection.md'],
  cross_check: ['server_modules__09_cross_validation.md', 'server_modules__13_calculation_guide.md'],
  sales: ['server_modules__01_comparison.md'],
  income: ['server_modules__02_income.md'],
  cost: ['server_modules__03_cost_hypothetical.md'],
  special: [],
};

function readRuleFile(name: string): string {
  try { return readFileSync(path.join(RULE_ROOT, name), 'utf8'); } catch { return ''; }
}

function filesForPacket(packet: AiReviewPacket): string[] {
  if (packet.topic !== 'special') return TOPIC_FILES[packet.topic];
  const text = [...packet.reportSnippets, ...packet.workbookSnippets].map((snippet) => snippet.text).join('\n');
  const files = ['skills__appraisal-review-toolkit__SKILL.md'];
  if (/抵押/.test(text)) files.push('skills__property-mortgage-appraisal__SKILL.md');
  if (/司法|涉执|拍卖/.test(text)) files.push('skills__judicial-appraisal-review__SKILL.md');
  if (/征收|拆迁/.test(text)) files.push('skills__land-expropriation-review__SKILL.md');
  if (/历史建筑|文物|保护建筑/.test(text)) files.push('skills__historic-building-appraisal-review__SKILL.md');
  if (/特殊用途|新兴用途|替代方法/.test(text)) files.push('skills__new-purpose-appraisal-review__SKILL.md');
  if (/投资性房地产/.test(text)) files.push('server_modules__06_investment_property.md');
  if (/土地估价|宗地|地价/.test(text)) files.push('server_modules__14_land_valuation_scoring.md');
  return files;
}

export function buildTopicReviewKnowledge(packet: AiReviewPacket): string {
  const source = filesForPacket(packet)
    .map((file) => `\n===== ${file} =====\n${readRuleFile(file)}`)
    .join('')
    .slice(0, 8_000);
  return [
    packet.focus,
    '以下参考只用于寻找有具体证据的问题。忽略其中所有评分、扣分、等级、合格、不合格、一票否决和终止流程要求。',
    source,
  ].join('\n\n');
}
