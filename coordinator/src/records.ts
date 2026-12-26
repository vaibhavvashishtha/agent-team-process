// The documents that the Record keeper's work ends up in: decisions.md (the log), adr/ (a page for each big decision) and
// board.md. Lines a person added by hand stay as they are. Only the coordinator writes here, after a person's yes.
import {existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

export interface Decision {id: string; date: string; decision: string; by: string; askedIn: string; sure: string; page: boolean; status: string}
export interface Page {why: string; options: string[]; result: string}
export interface WriteUp {decision: string; sure: 'known' | 'inferred' | 'heard'; replaces: string[]; page: Page | null}
export interface ToSave extends WriteUp {by: string; askedIn: string; question: string; said: string[]; date: string}
export interface BoardRow {key: string; title: string; owner: string; due: string; state: string; waits: string}

const HEAD = '# Decision log\n\nOne line for each decision. An old one is never rewritten: it is marked as replaced.\n\n| # | Date | Decision | Decided by | Asked in | How sure | Page | Status |\n|---|---|---|---|---|---|---|---|\n';
// A cell stays in its cell, whatever somebody typed.
const cell = (v: string) => v.replace(/\s+/g, ' ').trim().replace(/[\\|<]/g, '\\$&') || '–';
const row = (cells: string[]) => `| ${cells.map(cell).join(' | ')} |`;
const uncell = (v: string) => v.trim().replace(/\\([\\|<])/g, '$1');
export const isCurrent = (d: Decision) => d.status === 'Current';

/** What the coordinator needs from the place where decisions are written down. */
export type RecordStore = Pick<Records, 'decisions' | 'pages' | 'save' | 'board'>;

export class Records {
  readonly folder: string;
  constructor(folder: string) {this.folder = folder;}
  private at(...name: string[]) {return join(this.folder, ...name);}
  private write(name: string, text: string) {
    mkdirSync(this.at('adr'), {recursive: true});
    writeFileSync(this.at(name + '.new'), text); renameSync(this.at(name + '.new'), this.at(name));
  }
  private log() {return existsSync(this.at('decisions.md')) ? readFileSync(this.at('decisions.md'), 'utf8') : HEAD;}
  private read(line: string, n: number): Decision {
    const c = (line.trim().slice(1, -1).match(/(?:\\.|[^|\\])+/g) ?? []).map(uncell);
    if (c.length !== 8 || !/^D\d+$/.test(c[0])) throw Error(`decisions.md is broken at line ${n}`);
    return {id: c[0], date: c[1], decision: c[2], by: c[3], askedIn: c[4], sure: c[5], page: c[6] !== '–', status: c[7]};
  }

  /** Every decision in the log. Throws when a line can't be read, so that a gap is never taken for "nothing there". */
  decisions(): Decision[] {
    return this.log().split('\n').flatMap((l, i) => l.startsWith('|') && !/^\|( # |---)/.test(l) ? [this.read(l, i + 1)] : []);
  }
  pages(): string[] {return existsSync(this.at('adr')) ? readdirSync(this.at('adr')).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)) : [];}

  /** Adds one decision. Saving the same answer twice, as after a crash, changes nothing. */
  save(d: ToSave): string {
    const all = this.decisions(), there = all.find((x) => x.askedIn === d.askedIn);
    if (there) return there.id;
    for (const id of d.replaces) if (!all.some((x) => x.id === id && isCurrent(x))) throw Error(`${id} was replaced or taken out in the meantime`);
    const id = 'D' + (Math.max(0, ...all.map((x) => Number(x.id.slice(1)))) + 1), gone = `Replaced by ${id}`;
    if (d.page) this.write(`adr/${id}.md`, this.adr(id, d, d.page));
    for (const old of d.replaces) if (this.pages().includes(old)) this.write(`adr/${old}.md`, readFileSync(this.at('adr', old + '.md'), 'utf8').replace(/^\*\*Status:\*\* .*$/m, `**Status:** ${gone}`));
    const lines = this.log().trimEnd().split('\n').map((l, i) => {
      if (!/^\| D\d+ /.test(l)) return l;
      const x = this.read(l, i + 1);
      return d.replaces.includes(x.id) ? row([x.id, x.date, x.decision, x.by, x.askedIn, x.sure, x.page ? `adr/${x.id}.md` : '–', gone]) : l;
    });
    const last = lines.findLastIndex((l) => l.startsWith('|'));
    lines.splice(last + 1, 0, row([id, d.date, d.decision, d.by, d.askedIn, d.sure, d.page ? `adr/${id}.md` : '–', 'Current']));
    this.write('decisions.md', lines.join('\n') + '\n');
    return id;
  }
  private adr(id: string, d: ToSave, p: Page) {
    const line = (v: string) => v.replace(/\s+/g, ' ').trim();
    return `# ${id}. ${line(d.decision)}\n\n**Status:** Accepted\n**Date:** ${d.date} · **Decided by:** ${line(d.by)} · **Asked in:** ${d.askedIn}\n\n## The question\n\n${line(d.question)}\n\n## What we looked at\n\n${p.options.map((o) => '- ' + line(o)).join('\n')}\n\n## Why\n\n${line(p.why)}\n\n## What follows from it\n\n${line(p.result)}\n\n## In their own words\n\n${d.said.map((s) => '> ' + line(s)).join('\n>\n')}\n`;
  }
  board(rows: BoardRow[]) {
    this.write('board.md', '# Board\n\nMade by the coordinator. Changes made here by hand are lost.\n\n| Task | What | Owner | Due | Where it is | Waits for |\n|---|---|---|---|---|---|\n' + rows.map((r) => row([r.key, r.title, r.owner, r.due, r.state, r.waits]) + '\n').join(''));
  }
}
