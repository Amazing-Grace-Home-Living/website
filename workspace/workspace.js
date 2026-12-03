import { transformJson } from './json-workbench.js';
import { analyzeText } from './text-stats.js';

const $ = (id) => document.getElementById(id);
const KEY = 'voj-study-notes-v1';
const LIMIT = 100000;
const note = $('notes-input');
let timer = null, dirty = false, conflict = false, storageAvailable = true;
let latestOther = '';

function refreshButtons() {
  $('notes-download').disabled = !note.value;
  $('notes-analyze').disabled = !note.value;
  $('notes-clear').disabled = !note.value;
  $('text-copy').disabled = !$('text-input').value;
  $('text-clear').disabled = !$('text-input').value;
  $('json-copy').disabled = !$('json-output').value;
  $('json-download').disabled = !$('json-output').value;
  $('json-clear').disabled = !$('json-input').value && !$('json-output').value;
}
function saveNotes() {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  if (!dirty || conflict) return;
  try {
    localStorage.setItem(KEY, note.value);
    dirty = false; storageAvailable = true;
    $('notes-status').textContent = 'Saved on this site in this browser.';
  } catch {
    storageAvailable = false;
    $('notes-status').textContent = 'Couldn’t save locally. Download a copy before leaving.';
  }
}
function editNotes(value) {
  note.value = value; dirty = true; refreshButtons();
  if (conflict) { $('notes-status').textContent = 'Resolve the other-tab change before saving.'; return; }
  $('notes-status').textContent = storageAvailable ? 'Saving notes…' : 'Couldn’t save locally. Download a copy before leaving.';
  if (timer !== null) clearTimeout(timer);
  timer = setTimeout(saveNotes, 300);
}
try { note.value = (localStorage.getItem(KEY) ?? '').slice(0, LIMIT); $('notes-status').textContent = 'Saved on this site in this browser.'; }
catch { storageAvailable = false; $('notes-status').textContent = 'Local storage is unavailable. Download notes before leaving.'; }
note.disabled = false;
note.addEventListener('input', () => editNotes(note.value));
note.addEventListener('blur', saveNotes);
window.addEventListener('pagehide', saveNotes);
window.addEventListener('beforeunload', event => { if (dirty) { event.preventDefault(); event.returnValue = ''; } });
document.addEventListener('visibilitychange', () => { if (document.hidden) saveNotes(); });
window.addEventListener('storage', event => {
  if (event.storageArea !== localStorage || (event.key !== KEY && event.key !== null)) return;
  const incoming = event.key === null ? '' : (event.newValue ?? '').slice(0, LIMIT);
  if (dirty || conflict) {
    if (timer !== null) clearTimeout(timer);
    timer = null; conflict = true; latestOther = incoming;
    $('notes-conflict').hidden = false;
    $('notes-status').textContent = 'Notes changed in another tab; choose a version before saving.';
  } else {
    note.value = incoming; $('notes-status').textContent = 'Notes updated from another tab.'; refreshButtons();
  }
});
$('notes-other').addEventListener('click', () => { note.value = latestOther; dirty = false; conflict = false; $('notes-conflict').hidden = true; $('notes-status').textContent = 'Using the other tab’s notes.'; refreshButtons(); });
$('notes-mine').addEventListener('click', () => { conflict = false; $('notes-conflict').hidden = true; dirty = true; saveNotes(); });
$('notes-clear').addEventListener('click', () => { if (confirm('Clear these notes from this browser? Download a backup first if needed.')) { editNotes(''); saveNotes(); } });
function download(data, name, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement('a'); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
$('notes-download').addEventListener('click', () => download(note.value, 'my-notes.txt', 'text/plain;charset=utf-8'));
async function importFile(event, apply, status) {
  const picker = event.currentTarget, file = picker.files?.[0];
  if (!file) return;
  try {
    if (file.size > LIMIT * 4) throw new Error('File is too large. Choose a file under 100,000 characters.');
    const text = await file.text();
    if (text.length > LIMIT) throw new Error('File exceeds 100,000 characters.');
    apply(text);
  } catch (e) { status.textContent = e instanceof Error ? e.message : 'Could not read this file.'; }
  finally { picker.value = ''; }
}
$('notes-file').addEventListener('change', e => importFile(e, text => {
  if (note.value && !confirm('Replace your current notes with this file? Download a backup first if needed.')) return;
  editNotes(text); saveNotes();
}, $('notes-status')));

const textInput = $('text-input');
function updateStats() {
  const s = analyzeText(textInput.value);
  $('words').textContent = s.wordCount.toLocaleString();
  $('characters').textContent = s.characterCount.toLocaleString();
  $('sentences').textContent = s.sentenceCount.toLocaleString();
  $('reading').textContent = `${s.readingMinutes} min`;
  refreshButtons();
}
textInput.addEventListener('input', () => { updateStats(); $('text-status').textContent = ''; });
$('notes-analyze').addEventListener('click', () => {
  if (textInput.value && textInput.value !== note.value && !confirm('Replace the text currently in the analyzer with your notes?')) return;
  textInput.value = note.value; updateStats(); $('analysis').scrollIntoView(); textInput.focus();
  $('text-status').textContent = 'Notes copied into the analyzer.';
});
$('text-clear').addEventListener('click', () => { textInput.value = ''; updateStats(); $('text-status').textContent = 'Text cleared.'; });
async function copyText(value, element, status) {
  try { await navigator.clipboard.writeText(value); status.textContent = 'Copied to clipboard.'; }
  catch { element.focus(); element.select(); status.textContent = 'Text selected. Use your browser’s Copy command.'; }
}
$('text-copy').addEventListener('click', () => copyText(textInput.value, textInput, $('text-status')));

const jsonInput = $('json-input'), jsonOutput = $('json-output'), jsonStatus = $('json-status');
function editJson(value) { jsonInput.value = value; jsonOutput.value = ''; jsonInput.removeAttribute('aria-invalid'); jsonStatus.textContent = ''; $('json-count').textContent = `${value.length.toLocaleString()} / 100,000 characters`; refreshButtons(); }
jsonInput.addEventListener('input', () => editJson(jsonInput.value));
function runJson(mode) {
  try { jsonOutput.value = transformJson(jsonInput.value, mode); jsonInput.removeAttribute('aria-invalid'); jsonStatus.textContent = mode === 'pretty' ? 'Valid JSON. Formatted.' : 'Valid JSON. Minified.'; }
  catch (e) { jsonOutput.value = ''; jsonInput.setAttribute('aria-invalid','true'); jsonStatus.textContent = e instanceof Error ? e.message : 'Could not read JSON.'; }
  refreshButtons();
}
$('json-format').addEventListener('click', () => runJson('pretty'));
$('json-minify').addEventListener('click', () => runJson('minify'));
$('json-example').addEventListener('click', () => { if (jsonInput.value && !confirm('Replace the current JSON with an example?')) return; editJson('{"device":{"name":"Lab laptop","id":9007199254740993},"tags":["sample","demo"]}'); });
$('json-clear').addEventListener('click', () => editJson(''));
$('json-file').addEventListener('change', e => importFile(e, text => { if (jsonInput.value && !confirm('Replace the current JSON with this file?')) return; editJson(text); jsonStatus.textContent = 'File loaded. Format or minify to validate.'; }, jsonStatus));
$('json-copy').addEventListener('click', () => copyText(jsonOutput.value, jsonOutput, jsonStatus));
$('json-download').addEventListener('click', () => download(jsonOutput.value, 'formatted.json', 'application/json'));
updateStats(); refreshButtons();
