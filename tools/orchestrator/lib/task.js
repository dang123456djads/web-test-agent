'use strict';
// Task files: tasks/T-<id>.md = YAML-subset front matter + Markdown body.
// The front matter is checked against ../task.schema.json by a small
// validator for the subset of JSON Schema that file uses (no dependencies).

const fs = require('fs');
const path = require('path');

const SCHEMA = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'task.schema.json'), 'utf-8'));

/** Scalar: quoted string, number, true/false, [] or plain string */
function scalar(raw) {
  const v = raw.trim();
  if (v === '[]') return [];
  if (/^"(.*)"$/.test(v)) return JSON.parse(v);
  if (/^'(.*)'$/.test(v)) return v.slice(1, -1).replace(/''/g, "'");
  if (/^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  if (v === 'true' || v === 'false') return v === 'true';
  return v;
}

/**
 * Front matter between the first two "---" lines. Supported YAML subset:
 *   key: value            (string / number / boolean / [])
 *   key:                  followed by "  - item" lines (list of scalars)
 *   key: >                followed by indented lines (folded into one string)
 */
function parseTaskFile(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines[0].trim() !== '---') throw new Error('Task file must start with a "---" front-matter block');
  const end = lines.indexOf('---', 1);
  if (end < 0) throw new Error('Front matter is not closed by "---"');
  const data = {};
  let listKey = null;
  let foldKey = null;
  for (let i = 1; i < end; i++) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item && listKey) {
      data[listKey].push(scalar(item[1]));
      continue;
    }
    if (foldKey && /^\s+\S/.test(line)) {
      data[foldKey] = data[foldKey] ? `${data[foldKey]} ${line.trim()}` : line.trim();
      continue;
    }
    const kv = /^([A-Za-z_][A-Za-z0-9_]*):(.*)$/.exec(line);
    if (!kv) throw new Error(`Cannot parse front-matter line ${i + 1}: ${line}`);
    listKey = null;
    foldKey = null;
    const [, key, rest] = kv;
    if (Object.prototype.hasOwnProperty.call(data, key)) throw new Error(`Duplicate key "${key}"`);
    if (rest.trim() === '') {
      data[key] = [];
      listKey = key;
    } else if (rest.trim() === '>' || rest.trim() === '|') {
      data[key] = '';
      foldKey = key;
    } else data[key] = scalar(rest);
  }
  return { meta: data, body: lines.slice(end + 1).join('\n').trim() };
}

/** Errors of `value` against the task schema (empty = valid) */
function validateTask(value, schema = SCHEMA) {
  const errors = [];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return ['task must be an object'];
  for (const k of schema.required) if (!(k in value)) errors.push(`missing required field "${k}"`);
  for (const k of Object.keys(value)) if (!schema.properties[k]) errors.push(`unknown field "${k}"`);
  for (const [k, rule] of Object.entries(schema.properties)) {
    if (!(k in value)) continue;
    const v = value[k];
    if (rule.type === 'string') {
      if (typeof v !== 'string') errors.push(`"${k}" must be a string`);
      else {
        if (rule.minLength && v.length < rule.minLength) errors.push(`"${k}" is shorter than ${rule.minLength}`);
        if (rule.maxLength && v.length > rule.maxLength) errors.push(`"${k}" is longer than ${rule.maxLength}`);
        if (rule.pattern && !new RegExp(rule.pattern).test(v)) errors.push(`"${k}" does not match ${rule.pattern}`);
      }
    } else if (rule.type === 'array') {
      if (!Array.isArray(v)) errors.push(`"${k}" must be a list`);
      else {
        if (rule.minItems && v.length < rule.minItems) errors.push(`"${k}" needs at least ${rule.minItems} item(s)`);
        v.forEach((x, i) => {
          if (typeof x !== 'string' || !x.trim()) errors.push(`"${k}"[${i}] must be a non-empty string`);
        });
      }
    } else if (rule.type === 'number' || rule.type === 'integer') {
      if (typeof v !== 'number' || Number.isNaN(v)) errors.push(`"${k}" must be a number`);
      else {
        if (rule.type === 'integer' && !Number.isInteger(v)) errors.push(`"${k}" must be an integer`);
        if (rule.minimum !== undefined && v < rule.minimum) errors.push(`"${k}" must be >= ${rule.minimum}`);
        if (rule.exclusiveMinimum !== undefined && v <= rule.exclusiveMinimum) errors.push(`"${k}" must be > ${rule.exclusiveMinimum}`);
        if (rule.maximum !== undefined && v > rule.maximum) errors.push(`"${k}" must be <= ${rule.maximum}`);
      }
    }
  }
  // Paths must stay inside the repository
  for (const k of ['context_files', 'allowed_paths', 'forbidden_paths']) {
    for (const p of Array.isArray(value[k]) ? value[k] : []) {
      if (typeof p === 'string' && (p.startsWith('/') || /^[A-Za-z]:/.test(p) || p.split('/').includes('..') || p.includes('\\'))) {
        errors.push(`"${k}" entry "${p}" must be repo-relative with forward slashes and no ".."`);
      }
    }
  }
  return errors;
}

/** Read, parse and validate a task file; throws with every problem listed */
function loadTask(file) {
  const { meta, body } = parseTaskFile(fs.readFileSync(file, 'utf-8'));
  const errors = validateTask(meta);
  const expectedName = `${meta.id}.md`;
  if (meta.id && !path.basename(file).startsWith(meta.id)) errors.push(`file name ${path.basename(file)} must start with the id ${meta.id} (e.g. ${expectedName})`);
  if (errors.length) throw new Error(`Invalid task ${file}:\n - ${errors.join('\n - ')}`);
  return { ...meta, setup: meta.setup ?? [], body, file };
}

/** Glob -> RegExp: "**" any depth, "*" within a segment, "?" one char; repo-relative forward-slash paths */
function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      i++;
      if (glob[i + 1] === '/') {
        i++;
        re += '(?:.*/)?';
      } else re += '.*';
    } else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

const matchesAny = (p, globs) => globs.some((g) => globToRegExp(g).test(p));

module.exports = { parseTaskFile, validateTask, loadTask, globToRegExp, matchesAny, SCHEMA };
