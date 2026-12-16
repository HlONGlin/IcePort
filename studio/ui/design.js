const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );
const paths = {
  layers: "M3 7l9-5 9 5-9 5z M3 12l9 5 9-5M3 17l9 5 9-5",
  folder:
    "M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M3 10h18",
  globe:
    "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20",
  db: "M3 6c0-5 18-5 18 0s-18 5-18 0v12c0 5 18 5 18 0V6M3 12c0 5 18 5 18 0",
  bot: "M5 7h14q2 0 2 2v9q0 2-2 2H5q-2 0-2-2V9q0-2 2-2M12 7V3H9M8 12v2m8-2v2M1 12v3m22-3v3",
  log: "M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2",
  settings:
    "M10 2h4l.7 2.4 2.1 1.2 2.6-.5 2 3.5L20 10.5v3l1.4 1.9-2 3.5-2.6-.5-2.1 1.2L14 22h-4l-.7-2.4-2.1-1.2-2.6.5-2-3.5L4 13.5v-3L2.6 8.6l2-3.5 2.6.5L9.3 4.4z M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  panel: "M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2M9 4v16",
  device:
    "M4 3.5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2v-10q0-2 2-2 M12 18v3m-5 0h10",
  lock: "M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2M7 10V7a5 5 0 0 1 10 0v3M12 14v3",
  unlock:
    "M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2M7 10V7a5 5 0 0 1 10 0M12 14v3",
  users:
    "M16 21v-2q0-5-7-5t-7 5v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4q5 3 0 6m1 5q4 1 4 6",
  right: "M9 6l6 6-6 6",
  left: "M15 6l-6 6 6 6",
  down: "M6 9l6 6 6-6",
  up: "M6 15l6-6 6 6",
  plus: "M12 4v16M4 12h16",
  close: "M6 6l12 12M6 18L18 6",
  check: "M4 12l5 5L20 6",
  upload: "M12 15V3M7 8l5-5 5 5M4 14v5q0 2 2 2h12q2 0 2-2v-5",
  search: "M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0M16 16l5 5",
  refresh:
    "M20 10a8.5 8.5 0 0 0-15-4l-2 3m0-6v6h6M4 14a8.5 8.5 0 0 0 15 4l2-3m0 6v-6h-6",
  list: "M8 5h13M8 12h13M8 19h13M3 5h.7m-.7 7h.7M3 19h.7",
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
  play: "M6 4q0-1 1-.5l13 8q1 .5 0 1l-13 8q-1 .5-1-.5z",
  stop: "M5 5h14v14H5z",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  circle: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M9 12h6",
  cloud: "M7 19a5 5 0 1 1 0-10 7 7 0 0 1 13 2 4 4 0 0 1-2 8z",
  activity: "M2 12h5l3-9 4 18 3-9h5",
  flask: "M9 3h6M10 3v6L4 19q-1 2 2 2h12q3 0 2-2L14 9V3M8 13h8",
  bag: "M4 7h16l1 13H3zM8 10V6a4 4 0 1 1 8 0v4",
  code: "M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16",
  box: "M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10M8 5l9 5",
  pen: "M4 16L17 3l4 4L8 20l-5 1zM14 6l4 4",
  image: "M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M16 8h.01",
  chart: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  sort: "M8 4v16m-4-4 4 4 4-4M16 20V4m-4 4 4-4 4 4",
  copy: "M9 9h12v12H9zM5 15H3V3h12v2",
  shield: "M12 2L3 6v5q0 7 9 11 9-4 9-11V6zM8 12l3 3 5-6",
};
const icon = (n) =>
  `<svg aria-hidden="true" class="i" viewBox="0 0 24 24"><path d="${paths[n]}" ${n === "more" ? 'style="stroke-width:3.6"' : ""}/></svg>`;
const logo = `<svg viewBox="0 0 42 44" aria-hidden="true"><path fill="#3984ff" d="M2 12 21 1l19 11-19 11z"/><path fill="#9af2ff" d="M2 12 21 1l8 5-19 11z"/><path fill="#5ecbff" d="m2 12 8 5v20l-8-5z"/><path fill="#3479ff" d="M14 19v20l7 4V23z"/><path fill="#2253ed" d="M21 23v20l19-11V12z"/><path fill="#65cfff" d="M25 25v10l10-6V19z"/></svg>`;
const art = `<svg viewBox="0 0 680 156" preserveAspectRatio="none" aria-hidden="true">
<defs>
<linearGradient id="sky" x2=".15" y2="1"><stop stop-color="#b5d5ff"/><stop offset=".73" stop-color="#f7fbff"/></linearGradient>
<linearGradient id="ice" x2=".8" y2="1"><stop stop-color="#fcffff"/><stop offset=".45" stop-color="#c8e4ff"/><stop offset="1" stop-color="#92beff"/></linearGradient>
<linearGradient id="face" x2=".5" y2="1"><stop stop-color="#7eaaf4"/><stop offset="1" stop-color="#386be5"/></linearGradient>
<linearGradient id="mist" x2="0" y2="1"><stop stop-color="#e1edff" stop-opacity="0"/><stop offset="1" stop-color="#e1eeff" stop-opacity=".56"/></linearGradient>
<pattern id="mesh" width="31" height="31" patternUnits="userSpaceOnUse"><path d="M31 0H0V31" fill="none" stroke="#fff" stroke-opacity=".45"/></pattern>
<g id="point"><circle r="13" fill="#3077ff" opacity=".14"/><circle r="8" fill="#347af5" stroke="white" stroke-width="2"/><circle r="3" fill="white"/></g>
</defs>
<path fill="url(#sky)" d="M0 0h680v156H0z"/><path fill="url(#mesh)" d="M0 0h680v156H0z"/>
<path fill="#fff" opacity=".57" d="M190 69l170-12-44 8 137-3-77 9zm327-20 163-16v7z"/>
<path fill="#c2ddff" d="M0 104l105-23 59 9 64-25 46 11 33-14 89 28 158-23 35 9 55-29 36 12v97H0z"/>
<path fill="#a5cafd" d="M88 143l134-54 54 25 99-42 51 21 96-47 40 27 32-6 68 35 18 1v53H0z"/>
<path fill="url(#ice)" d="M87 156l87-40 40-5 78-52 38 13 46-13 28 3 61-40 32 25 20 6 72 61 91 42z"/>
<path fill="#f8fdff" d="M182 131l78-49 32-23-18 21-16 6-8 12-9-3zm119-23 75-49 28 3 61-40-35 40-10 1-18 17 1-11-28 10-6-4zm64 12 70-54-25 35-14-5z"/>
<path fill="#89b6f7" d="M292 59l33 14 36 30-40-11-9-12-13-2-16 27 7-32-16 7zM465 22l-18 41-19 17 6-14-39 34 41-43z"/>
<path fill="url(#face)" d="M465 22l32 25 20 6 72 61-61-15-24 16-48-40 13 3-10-22z"/>
<path fill="#c9e5ff" d="M465 22l32 25 20 6 19 17-27-14-4 6-17-16-1 8z"/>
<path fill="#477ae5" d="M465 22l13 35-9-16 6 42-16-27zM491 54l37 45-15-7zM376 59l-4 14-22 12 31-8 23-15z"/>
<path fill="#77a5f8" d="M465 22l-6 34-34 42 17-29zM450 84l-52 53 88-22zM303 90l-40 46 29-9z"/>
<path fill="#f5fbff" d="M450 69l-19 48 30-34 15 19-17-30-2-16z"/>
<path fill="#6799f2" d="M27 156l169-40 61 18 49-34 30-7 20 15 17-7 47 25 41-43 24 16 28-8 55 21 62-38 50 5v77z"/>
<path fill="#3b75ee" d="M282 156l54-63 7 24 30-16 45 26 43-44-7 38 59-30 60 21 50-42 57 21v65z"/>
<path fill="#bcdcff" d="M123 156l80-30 45 13 58-39 30-7-35 27-14-1-37 37zm201 0 49-55-15 33 20-8 29 10 54-53-17 40-28 33z"/>
<path fill="url(#mist)" d="M0 100h680v56H0z"/>
<path fill="#669af5" d="M355 156l165-48 43 11 58-47 59 12v72z"/>
<path fill="#326de7" d="M460 156l44-23 37-9 60-44 31-5 48-28v109z"/>
<path fill="#92c0ff" d="M506 156l27-30 68-46 31-5 48-28-25 24-21 9-15 19-14-3z"/>
<path fill="#215ce1" d="M540 156l75-38 20-18 45-16v72z"/>
<g fill="none" stroke="#fff" stroke-width=".9" opacity=".75"><path d="M457 156l60-27 54-5 62-37 47-15m-160 84 74-31 40 1 46-26m-110 56 69-12 41-15M380 156l79-52 55 5 57 15m23 1 7-45 33 46 5 18 41-44M306 100l30-7 22 41 50 2 51-32 6-82 49 87 3 20 16-3"/></g>
<path d="M80 130Q178 24 293 60Q377 -14 466 25Q563 3 623 75Q666 25 722 28" fill="none" stroke="#fff" stroke-width="1.5" stroke-dasharray="4 4"/>
<use href="#point" x="293" y="60"/><use href="#point" x="466" y="25"/><use href="#point" x="623" y="75"/>
</svg>`;
const colors = [
  "#286af5",
  "#8357e3",
  "#059780",
  "#e28224",
  "#427bd0",
  "#da5c87",
  "#65768a",
  "#5465de",
];
const glyphs = [
  "bag",
  "code",
  "image",
  "chart",
  "globe",
  "box",
  "pen",
  "layers",
];
const btn = (cmd, text = "", sym = "", cls = "btn", id = "", tip = "") =>
  `<button type="button" class="${cls}" data-do="${cmd}" data-id="${esc(id)}" ${tip ? `title="${esc(tip)}" aria-label="${esc(tip)}"` : ""}>${sym ? icon(sym) : ""}${esc(text)}</button>`;
const options = (arr, value) =>
  arr
    .map((x) => {
      const [k, label] = Array.isArray(x) ? x : [x, x];
      return `<option value="${esc(k)}" ${String(k) === String(value) ? "selected" : ""}>${esc(label)}</option>`;
    })
    .join("");
const select = (name, items, value, label) =>
  `<select name="${name}" aria-label="${label}">${options(items, value)}</select>`;
const field = (text, body, full = "") =>
  `<label class="field ${full}">${esc(text)}${body}</label>`;
const input = (name, value = "", placeholder = "") =>
  `<input required name="${name}" value="${esc(value)}" placeholder="${esc(placeholder)}" maxlength="36">`;
const heading = (name, extra = "") =>
  `<div class="row spread title"><h1>${name}</h1><div class="row">${extra}</div></div>`;
const line = (left, right) =>
  `<div class="row spread listline"><div class="grow">${left}</div>${right}</div>`;
const panel = (title, body) =>
  `<section class="panel padded"><h2 style="margin-bottom:15px">${title}</h2>${body}</section>`;
const empty = (text) => `<div class="empty">${icon("layers")}${text}</div>`;
function notify(text) {
  const t = $("#toast");
  clearTimeout(timer);
  t.textContent = text;
  t.hidden = false;
  timer = setTimeout(() => (t.hidden = true), 3300);
}
function tile(p) {
  const i = p.created % 8;
  const c = colors[i];
  return `<span class="tile" style="background:${c}18;color:${c}">${icon(glyphs[i])}</span>`;
}
let timer;
export {
  $,
  $$,
  art,
  btn,
  empty,
  esc,
  field,
  heading,
  icon,
  input,
  line,
  logo,
  notify,
  panel,
  select,
  tile,
};
