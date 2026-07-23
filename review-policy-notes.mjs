import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..', '..');
const rules = JSON.parse(fs.readFileSync(path.join(here, 'filter_rules.json'), 'utf8'));
const policyDir = path.join(root, '01_收件箱', '内容', '公众号监测', '政策');

const matching = (text, terms = []) => {
  const lower = text.toLowerCase();
  return terms.filter(term => term && lower.includes(term.toLowerCase()));
};

const titleOf = markdown => {
  const match = markdown.match(/^title: "([^"]*)"/m);
  return match ? match[1] : '未命名文章';
};

const files = fs.existsSync(policyDir) ? fs.readdirSync(policyDir).filter(file => file.endsWith('.md')) : [];
const keep = [];
const noise = [];

for (const file of files) {
  const markdown = fs.readFileSync(path.join(policyDir, file), 'utf8');
  const title = titleOf(markdown);
  const policyTitle = matching(title, rules.policy_terms);
  const strongTitle = matching(title, rules.strong_policy_terms);
  const business = matching(markdown, rules.business_terms);
  const park = matching(markdown, rules.park_terms);
  const excluded = matching(title, rules.exclude_terms);
  const hasPolicySignal = strongTitle.length > 0 || policyTitle.some(term => !['项目', '公告', '通知'].includes(term));
  const hasRelationSignal = business.length > 0 || park.length > 0;
  const item = {
    title,
    file,
    hits: [...new Set([...strongTitle, ...policyTitle])],
    excluded,
  };
  if (hasPolicySignal && hasRelationSignal && excluded.length === 0) keep.push(item);
  else noise.push(item);
}

console.log(JSON.stringify({
  total: files.length,
  keep: keep.length,
  likely_noise: noise.length,
  keep_sample: keep.slice(0, 20),
  noise_sample: noise.slice(0, 30),
}, null, 2));
