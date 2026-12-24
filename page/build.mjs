// Builds page/index.html from the two documents and page/template.html, and the other pages from fresh practice runs.
// Usage: node page/build.mjs (run npm install in coordinator/ first)
// Knows only the Markdown these documents use, and stops on anything it can't show.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const here=new URL('.',import.meta.url),read=(f)=>readFileSync(new URL(f,here),'utf8');
const esc=(t)=>t.replace(/[&<>"]/g,(c)=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const LOCAL={'TEAM-PROCESS.md':'#process','AGENT-TEAM.md':'#agents','page/how-it-works.html':'how-it-works.html','page/records.html':'records.html','page/evals.html':'evals.html'};
const link=(_,text,to)=>{
  const href=LOCAL[to]??(to.startsWith('https://')?to:null);
  if (!href) throw Error('No place on the page for the link '+to);
  return `<a href="${href}">${text}</a>`;
};
const inline=(t)=>esc(t).replace(/\*\*\[(decided|agreed, being built|in use|proposed)\]\*\*/g,(_,s)=>`<span class="tag ${s.split(',')[0].replace(' ','')}">${s}</span>`)
  .replace(/`([^`]+)`/g,'<code>$1</code>').replace(/\*\*(.+?)\*\*/g,'<b>$1</b>').replace(/\*([^*]+)\*/g,'<i>$1</i>').replace(/\[([^\]]+)\]\(([^)]+)\)/g,link);
const cells=(l)=>l.trim().replace(/^\||\|$/g,'').split('|').map((c)=>inline(c.trim()));

function table(lines) {
  const [head,,...rows]=lines.map(cells);
  return `<table class="stack"><thead><tr>${head.map((c)=>`<th>${c}</th>`).join('')}</tr></thead><tbody>${rows.map((r)=>`<tr>${r.map((c)=>`<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
function list(lines) {
  const items=[];
  for (const l of lines) {
    if (/^(-|\d+\.) /.test(l)) items.push(l.replace(/^(-|\d+\.) /,''));
    else items[items.length-1]+=' '+l.trim();
  }
  const tag=lines[0].startsWith('-')?'ul':'ol';
  return `<${tag}>${items.map((i)=>`<li>${inline(i)}</li>`).join('')}</${tag}>`;
}
function block(text) {
  const lines=text.split('\n');
  if (lines[0].startsWith('|')) return table(lines);
  if (/^(-|\d+\.) /.test(lines[0])) return list(lines);
  if (/^(#|>|```)/.test(lines[0])) throw Error('Not handled: '+lines[0]);
  return `<p>${lines.map(inline).join('<br>')}</p>`;
}
function page(file,id) {
  const [top,...parts]=read('../'+file).split(/\n## /);
  const [title,...intro]=top.trim().split(/\n\n+/);
  const name=(h)=>id+'-'+h.toLowerCase().replace(/\[.*?\]|\*/g,'').replace(/^\d+\. /,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  const sections=parts.map((p)=>{const [h,...body]=p.split('\n');return {h:h.trim(),body:body.join('\n').trim()};});
  // A heading may carry its status in plain brackets: "3. From idea … [decided]".
  const head=(h)=>inline(h.replace(/ \[(decided|agreed, being built|in use|proposed)\]$/,' **[$1]**'));
  const nav=sections.map((s)=>`<a href="#${name(s.h)}">${esc(s.h.replace(/ \[.*\]$/,''))}</a>`).join('');
  return `<h2>${inline(title.replace(/^# /,''))}</h2><div class="intro">${intro.map(block).join('')}</div><nav class="scroll" aria-label="Sections of ${id}">${nav}</nav>`
    +sections.map((s)=>`<section id="${name(s.h)}"><h3>${head(s.h)}</h3><div>${s.body.split(/\n\s*\n/).map(block).join('')}</div></section>`).join('');
}
const html=read('template.html').replace('<!--PROCESS-->',()=>page('TEAM-PROCESS.md','process')).replace('<!--AGENTS-->',()=>page('AGENT-TEAM.md','agents'));
writeFileSync(new URL('index.html',here),html);
console.log('page/index.html',html.length,'bytes');

// These pages show what the program really did, so they can't drift away from the code.
const node=(file,...args)=>execFileSync(process.execPath,[fileURLToPath(new URL('../coordinator/src/'+file,here)),...args],{encoding:'utf8'});
const put=(v)=>JSON.stringify(v).replace(/</g,'\\u003c');
function fill(name,...values) {
  let html=read(name+'.template.html');
  for (const [mark,value] of values) {
    if (!html.includes(mark)) throw Error(`${name}: no place for ${mark}`);
    html=html.replace(mark,()=>put(value));
  }
  writeFileSync(new URL(name+'.html',here),html);
  console.log(`page/${name}.html`,html.length,'bytes');
}
fill('how-it-works',['/*RUN*/[]',JSON.parse(node('demo.ts','--json'))],['/*LIMITS*/{}',JSON.parse(read('../coordinator/team.example.json')).limits]);
fill('records',['/*ANSWERS*/{}',JSON.parse(node('practice-answers.ts','--json'))]);
const yes=fileURLToPath(new URL('../coordinator/evals/judge-yes.mjs',here));
const both=(...args)=>['record-keeper','reporter'].map((a)=>JSON.parse(node('evals.ts','--agent',a,'--json',...args)));
fill('evals',['/*EVALS*/[]',both()],['/*JUDGE*/[]',both('--check-judge')],['/*YES*/[]',both('--check-judge','--judge',yes)]);
node('practice-morning.ts',fileURLToPath(new URL('morning.html',here)));
