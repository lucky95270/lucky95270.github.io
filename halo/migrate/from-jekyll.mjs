#!/usr/bin/env node
// 把 Jekyll 的 _posts 与 _data/projects.json 导出为 Halo 可用的 Markdown
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const out = path.join(root, 'halo/migrate/out');
fs.mkdirSync(path.join(out, 'posts'), { recursive: true });

function parseFrontMatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { fields: {}, body: text };
  const fields = {};
  m[1].split(/\r?\n/).forEach((line) => {
    const mm = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (mm) fields[mm[1]] = mm[2].replace(/^["']|["']$/g, '');
  });
  return { fields, body: text.slice(m[0].length) };
}

const postsDir = path.join(root, '_posts');
const posts = fs.readdirSync(postsDir).filter((f) => f.endsWith('.md'));
for (const file of posts) {
  const raw = fs.readFileSync(path.join(postsDir, file), 'utf8');
  const { fields, body } = parseFrontMatter(raw);
  const md = [
    '---',
    `title: ${fields.title || file}`,
    `date: ${fields.date || ''}`,
    `categories: ${fields.categories || ''}`,
    `tags: ${fields.tags || ''}`,
    '---',
    '',
    body.trim(),
    ''
  ].join('\n');
  fs.writeFileSync(path.join(out, 'posts', file), md);
}

const projectsPath = path.join(root, '_data/projects.json');
if (fs.existsSync(projectsPath)) {
  const projects = JSON.parse(fs.readFileSync(projectsPath, 'utf8'));
  fs.writeFileSync(path.join(out, 'projects.json'), JSON.stringify(projects, null, 2));
}

console.log('exported to', out);
